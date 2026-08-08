package cc.txwd.tianxiawudi.nativecore.vpn;

import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.VpnService;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.system.ErrnoException;
import android.system.Os;

import cc.txwd.tianxiawudi.nativecore.model.ProxyProfile;
import java.io.FileDescriptor;
import java.net.InetAddress;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Experimental arm64 Xray TUN backend.
 *
 * <p>This class is compiled and callable only through the explicit debug POC gate. Release builds
 * remain fail-closed until real-device IP, DNS, accounting, lifecycle, and limit tests pass.</p>
 */
final class XrayTunnelBackend implements TunnelBackend {
    private static final String TUN_FD_ENV = "XRAY_TUN_FD";
    private static final long CORE_STATE_POLL_MILLIS = 2_000;
    private static final AtomicBoolean PROCESS_CORE_CLAIMED = new AtomicBoolean();

    private final Object nativeLifecycleLock = new Object();
    private final AtomicBoolean stopRequested = new AtomicBoolean();
    private final AtomicBoolean coreStarted = new AtomicBoolean();
    private final AtomicBoolean dnsConfigured = new AtomicBoolean();
    private final AtomicBoolean coreClaimed = new AtomicBoolean();

    private volatile VpnService vpnService;
    private volatile ProxyProfile profile;
    private volatile Network underlyingNetwork;
    private volatile String underlyingInterfaceName = "";
    private volatile String bootstrapDnsEndpoint = "";
    private volatile FileDescriptor stdinBackup;
    private final AtomicBoolean callbacksRegistered = new AtomicBoolean();

    static boolean isRuntimeSupported() {
        return Arrays.asList(Build.SUPPORTED_ABIS).contains("arm64-v8a");
    }

    @Override
    public String getBackendId() {
        return "xray-libxray-arm64-poc";
    }

    @Override
    public boolean isAvailable() {
        return isRuntimeSupported();
    }

    @Override
    public String getUnavailableReason() {
        return "当前 libXray 实验产物只包含 arm64-v8a";
    }

    @Override
    public TunnelParameters prepare(VpnService service, ProxyProfile selectedProfile)
            throws TunnelConfigurationException {
        if (!isRuntimeSupported()) {
            throw new TunnelConfigurationException(
                    "XRAY_ABI_UNSUPPORTED",
                    getUnavailableReason()
            );
        }
        validateProfile(selectedProfile);
        if (!PROCESS_CORE_CLAIMED.compareAndSet(false, true)) {
            throw new TunnelConfigurationException(
                    "XRAY_ALREADY_CLAIMED",
                    "当前进程已有代理核心正在运行"
            );
        }
        coreClaimed.set(true);
        try {
            ConnectivityManager connectivityManager =
                    service.getSystemService(ConnectivityManager.class);
            underlyingNetwork = findPhysicalNetwork(connectivityManager);
            LinkProperties underlyingProperties = connectivityManager == null
                    || underlyingNetwork == null
                    ? null
                    : connectivityManager.getLinkProperties(underlyingNetwork);
            underlyingInterfaceName = underlyingProperties == null
                    || underlyingProperties.getInterfaceName() == null
                    ? ""
                    : underlyingProperties.getInterfaceName();
            bootstrapDnsEndpoint = findBootstrapDnsEndpoint(
                    connectivityManager,
                    underlyingNetwork
            );
            vpnService = service;
            profile = selectedProfile;
            stopRequested.set(false);

            List<TunnelParameters.IpPrefix> addresses = new ArrayList<>();
            addresses.add(new TunnelParameters.IpPrefix("10.111.0.2", 30));
            addresses.add(new TunnelParameters.IpPrefix("fd42:7469:616e::2", 126));

            List<TunnelParameters.IpPrefix> routes = new ArrayList<>();
            routes.add(new TunnelParameters.IpPrefix("0.0.0.0", 0));
            routes.add(new TunnelParameters.IpPrefix("::", 0));

            return new TunnelParameters(
                    "天下无敌 · Xray 实验核心",
                    XrayConfigBuilder.TUN_MTU,
                    addresses,
                    routes,
                    Arrays.asList("1.1.1.1", "2606:4700:4700::1111")
            );
        } catch (RuntimeException | LinkageError error) {
            releaseCoreClaim();
            throw new TunnelConfigurationException(
                    "XRAY_PREPARE_FAILED",
                    "无法准备 arm64 代理核心",
                    error
            );
        }
    }

    @Override
    public void run(
            ParcelFileDescriptor tunnelInterface,
            TunnelTrafficSink trafficSink,
            Listener listener
    ) throws TunnelConfigurationException {
        VpnService service = vpnService;
        ProxyProfile selectedProfile = profile;
        if (service == null || selectedProfile == null) {
            throw new TunnelConfigurationException(
                    "XRAY_NOT_PREPARED",
                    "代理核心尚未完成准备"
            );
        }
        int tunFd = tunnelInterface.getFd();
        if (tunFd < 3 || !tunnelInterface.getFileDescriptor().valid()) {
            throw new TunnelConfigurationException(
                    "XRAY_TUN_FD_INVALID",
                    "系统返回了无效的 VPN 接口"
            );
        }

        try {
            startNativeCore(service, selectedProfile, tunnelInterface, trafficSink);
            if (stopRequested.get()) {
                return;
            }
            String verifiedExitAddress = XrayExitVerifier.verify();
            if (stopRequested.get()) {
                return;
            }
            listener.onConnected(verifiedExitAddress);

            while (!stopRequested.get()) {
                try {
                    Thread.sleep(CORE_STATE_POLL_MILLIS);
                } catch (InterruptedException error) {
                    Thread.currentThread().interrupt();
                    if (stopRequested.get()) {
                        return;
                    }
                    throw new TunnelConfigurationException(
                            "XRAY_WORKER_INTERRUPTED",
                            "代理核心监控线程意外中断",
                            error
                    );
                }
                if (stopRequested.get()) {
                    return;
                }

                if (!XrayCoreRuntime.isRunning()) {
                    throw new TunnelConfigurationException(
                            "XRAY_STOPPED_UNEXPECTEDLY",
                            "代理核心意外停止"
                    );
                }
            }
        } finally {
            cleanupNativeState();
        }
    }

    @Override
    public void stop() {
        stopRequested.set(true);
        cleanupNativeState();
    }

    private void startNativeCore(
            VpnService service,
            ProxyProfile selectedProfile,
            ParcelFileDescriptor tunnelInterface,
            TunnelTrafficSink trafficSink
    ) throws TunnelConfigurationException {
        synchronized (nativeLifecycleLock) {
            if (stopRequested.get()) {
                throw new TunnelConfigurationException(
                        "XRAY_START_CANCELLED",
                        "代理连接已取消"
                );
            }

            try {
                int tunFd = tunnelInterface.getFd();
                ConnectivityManager connectivityManager =
                        service.getSystemService(ConnectivityManager.class);
                Network physicalNetwork = underlyingNetwork;
                if (connectivityManager == null || physicalNetwork == null) {
                    throw new TunnelConfigurationException(
                            "XRAY_UNDERLYING_NETWORK_MISSING",
                            "当前没有可用的物理网络"
                    );
                }
                if (!connectivityManager.bindProcessToNetwork(physicalNetwork)) {
                    throw new TunnelConfigurationException(
                            "XRAY_UNDERLYING_NETWORK_BIND_FAILED",
                            "无法把代理核心绑定到物理网络"
                    );
                }
                service.setUnderlyingNetworks(new Network[]{physicalNetwork});
                // Go snapshots the process environment when libgojni is initialized. The Android
                // TUN descriptor therefore has to be exported before the first gomobile call;
                // setting it after Seq/LibXray initialization makes Xray silently fall back to fd
                // 0 and leaves every packet outside the core.
                Os.setenv(TUN_FD_ENV, String.valueOf(tunFd), true);
                // The pinned libXray runtime snapshots Go's environment before Android can export
                // XRAY_TUN_FD, so Xray's Android TUN adapter currently falls back to descriptor 0.
                // Mirror the established TUN descriptor onto fd 0 for this process while the core
                // is alive. Keep and restore stdin so stopping the VPN leaves the app process in a
                // clean state. The original ParcelFileDescriptor remains owned by the service.
                stdinBackup = Os.dup(FileDescriptor.in);
                Os.dup2(tunnelInterface.getFileDescriptor(), 0);
                String configJson = XrayConfigBuilder.build(
                        selectedProfile,
                        underlyingInterfaceName
                );
                try {
                    XrayCoreRuntime.start(
                            service,
                            bootstrapDnsEndpoint,
                            configJson,
                            trafficSink
                    );
                    callbacksRegistered.set(true);
                    dnsConfigured.set(true);
                } finally {
                    // The string is never written or logged. Dropping this reference is the best
                    // available cleanup for immutable Java strings containing the password.
                    configJson = null;
                }
                coreStarted.set(true);
                if (!XrayCoreRuntime.isRunning()) {
                    throw new TunnelConfigurationException(
                            "XRAY_NOT_RUNNING",
                            "代理核心启动后未进入运行状态"
                    );
                }
            } catch (TunnelConfigurationException error) {
                throw error;
            } catch (ErrnoException | RuntimeException | LinkageError error) {
                throw new TunnelConfigurationException(
                        "XRAY_NATIVE_START_FAILED",
                        "代理核心原生初始化失败",
                        error
                );
            } catch (Exception error) {
                throw new TunnelConfigurationException(
                        "XRAY_DNS_SETUP_FAILED",
                        "代理核心 DNS 保护初始化失败",
                        error
                );
            }
        }
    }

    private void cleanupNativeState() {
        synchronized (nativeLifecycleLock) {
            boolean hadCore = coreStarted.getAndSet(false);
            boolean hadDns = dnsConfigured.getAndSet(false);
            boolean hadCallbacks = callbacksRegistered.getAndSet(false);
            boolean hadClaim = coreClaimed.get();
            if (hadCore || hadDns || hadCallbacks) {
                XrayCoreRuntime.stopAndReset(hadCore, hadDns, hadCallbacks);
            }
            if (hadClaim) {
                FileDescriptor backup = stdinBackup;
                stdinBackup = null;
                if (backup != null && backup.valid()) {
                    try {
                        Os.dup2(backup, 0);
                        Os.close(backup);
                    } catch (ErrnoException ignored) {
                        // The process has no interactive stdin; core shutdown remains fail-closed.
                    }
                }
                try {
                    Os.unsetenv(TUN_FD_ENV);
                } catch (ErrnoException ignored) {
                    // A stale fd value is harmless after the core is stopped and TUN is closed.
                }
            }
            VpnService service = vpnService;
            ConnectivityManager connectivityManager = service == null
                    ? null
                    : service.getSystemService(ConnectivityManager.class);
            if (connectivityManager != null) {
                connectivityManager.bindProcessToNetwork(null);
            }
            if (service != null) {
                service.setUnderlyingNetworks(null);
            }
            vpnService = null;
            profile = null;
            underlyingNetwork = null;
            underlyingInterfaceName = "";
            bootstrapDnsEndpoint = "";
            releaseCoreClaim();
        }
    }

    private void releaseCoreClaim() {
        if (coreClaimed.getAndSet(false)) {
            PROCESS_CORE_CLAIMED.set(false);
        }
    }

    private static void validateProfile(ProxyProfile selectedProfile)
            throws TunnelConfigurationException {
        if (
                selectedProfile.getProtocol() != ProxyProfile.Protocol.SOCKS5
                        && selectedProfile.getProtocol()
                        != ProxyProfile.Protocol.HTTP_CONNECT
                        && selectedProfile.getProtocol()
                        != ProxyProfile.Protocol.VLESS
        ) {
            throw new TunnelConfigurationException(
                    "UNSUPPORTED_XRAY_UPSTREAM",
                    "当前原生实验核心只支持 SOCKS5、HTTP CONNECT 与 VLESS + Reality"
            );
        }
        if (selectedProfile.getProtocol() == ProxyProfile.Protocol.VLESS
                && selectedProfile.getConnectionConfig().isEmpty()) {
            throw new TunnelConfigurationException(
                    "VLESS_CONNECTION_CONFIG_MISSING",
                    "VLESS 节点缺少加密连接资料"
            );
        }
        if (
                selectedProfile.getUsername().isEmpty()
                        && !selectedProfile.getPassword().isEmpty()
        ) {
            throw new TunnelConfigurationException(
                    "INVALID_PROXY_CREDENTIALS",
                    "代理密码存在，但用户名为空"
            );
        }
    }

    private static String findBootstrapDnsEndpoint(
            ConnectivityManager manager,
            Network activeNetwork
    ) {
        if (manager != null) {
            LinkProperties properties = activeNetwork == null
                    ? null
                    : manager.getLinkProperties(activeNetwork);
            if (properties != null) {
                for (InetAddress address : properties.getDnsServers()) {
                    String host = address.getHostAddress();
                    if (host == null || host.isEmpty()) {
                        continue;
                    }
                    if (host.contains(":")) {
                        return "[" + host + "]:53";
                    }
                    return host + ":53";
                }
            }
        }
        return "1.1.1.1:53";
    }

    private static Network findPhysicalNetwork(ConnectivityManager manager) {
        if (manager == null) return null;
        Network active = manager.getActiveNetwork();
        if (isUsablePhysicalNetwork(manager, active)) return active;
        for (Network candidate : manager.getAllNetworks()) {
            if (isUsablePhysicalNetwork(manager, candidate)) return candidate;
        }
        return null;
    }

    private static boolean isUsablePhysicalNetwork(
            ConnectivityManager manager,
            Network network
    ) {
        if (network == null) return false;
        NetworkCapabilities capabilities = manager.getNetworkCapabilities(network);
        return capabilities != null
                && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN);
    }
}

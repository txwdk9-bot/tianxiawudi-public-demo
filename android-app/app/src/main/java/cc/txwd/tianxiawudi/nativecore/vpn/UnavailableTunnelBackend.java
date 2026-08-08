package cc.txwd.tianxiawudi.nativecore.vpn;

import android.net.VpnService;
import android.os.ParcelFileDescriptor;

import cc.txwd.tianxiawudi.nativecore.model.ProxyProfile;

/**
 * Explicit phase-one backend. It fails closed and never establishes a fake VPN interface.
 */
final class UnavailableTunnelBackend implements TunnelBackend {
    private static final String DEFAULT_REASON =
            "真实代理核心仍在实验验收；当前版本不会建立未经验证的 VPN";

    private final String reason;

    UnavailableTunnelBackend() {
        this(DEFAULT_REASON);
    }

    UnavailableTunnelBackend(String reason) {
        this.reason = reason == null || reason.trim().isEmpty()
                ? DEFAULT_REASON
                : reason.trim();
    }

    @Override
    public String getBackendId() {
        return "unavailable";
    }

    @Override
    public boolean isAvailable() {
        return false;
    }

    @Override
    public String getUnavailableReason() {
        return reason;
    }

    @Override
    public TunnelParameters prepare(VpnService vpnService, ProxyProfile profile)
            throws TunnelConfigurationException {
        throw new TunnelConfigurationException("CORE_UNAVAILABLE", reason);
    }

    @Override
    public void run(
            ParcelFileDescriptor tunnelInterface,
            TunnelTrafficSink trafficSink,
            Listener listener
    ) throws TunnelConfigurationException {
        throw new TunnelConfigurationException("CORE_UNAVAILABLE", reason);
    }

    @Override
    public void stop() {
        // No resources are opened by the unavailable backend.
    }
}

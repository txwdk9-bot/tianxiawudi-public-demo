package cc.txwd.tianxiawudi.nativecore.vpn;

import android.net.VpnService;
import android.os.Build;

import go.Seq;
import libXray.DialerController;
import libXray.LibXray;

/**
 * Lazy gomobile boundary.
 *
 * <p>This class must not be loaded until {@code XRAY_TUN_FD} has been exported. Go snapshots the
 * process environment during {@link Seq} initialization, so keeping every gomobile reference in
 * this isolated class prevents Android's verifier from loading libgojni while the VPN interface is
 * still being prepared.</p>
 */
final class XrayCoreRuntime {
    private static DialerController activeController;
    private static AndroidProcessFinder activeProcessFinder;

    private XrayCoreRuntime() {
    }

    static void start(
            VpnService service,
            String bootstrapDnsEndpoint,
            String configJson,
            TunnelTrafficSink trafficSink
    ) throws Exception {
        boolean callbacksRegistered = false;
        boolean dnsConfigured = false;
        boolean coreStarted = false;
        try {
            Seq.setContext(service.getApplicationContext());
            XrayInvokeClient.assertLoadable();

            DialerController controller = fd -> {
                if (fd < 0 || fd > Integer.MAX_VALUE) {
                    return false;
                }
                return service.protect((int) fd);
            };
            AndroidProcessFinder processFinder =
                    new AndroidProcessFinder(
                            service,
                            (applicationLabel, protocol, destinationAddress, destinationPort) -> {
                                if (trafficSink instanceof SessionTrafficRecorder) {
                                    ((SessionTrafficRecorder) trafficSink).recordObservedFlow(
                                            applicationLabel,
                                            protocol,
                                            destinationAddress,
                                            destinationPort
                                    );
                                }
                            }
                    );

            activeController = controller;
            activeProcessFinder = processFinder;
            LibXray.registerDialerController(controller);
            LibXray.registerListenerController(controller);
            LibXray.registerProcessFinder(processFinder, Build.VERSION.SDK_INT);
            callbacksRegistered = true;
            LibXray.setDNS(controller, bootstrapDnsEndpoint);
            dnsConfigured = true;
            XrayInvokeClient.startFromMemory(configJson);
            coreStarted = true;
        } catch (Exception | LinkageError error) {
            stopAndReset(coreStarted, dnsConfigured, callbacksRegistered);
            throw error;
        }
    }

    static boolean isRunning() throws TunnelConfigurationException {
        return XrayInvokeClient.isRunning();
    }

    static void stopAndReset(boolean stopCore, boolean resetDns, boolean resetCallbacks) {
        if (stopCore) {
            XrayInvokeClient.stopIgnoringFailure();
        }
        if (resetDns) {
            try {
                LibXray.resetDNS();
            } catch (RuntimeException | LinkageError ignored) {
                // Closing the TUN descriptor in the service still fails closed.
            }
        }
        if (resetCallbacks) {
            try {
                LibXray.registerProcessFinder(null, Build.VERSION.SDK_INT);
                DialerController denyAllController = fd -> false;
                LibXray.registerDialerController(denyAllController);
                LibXray.registerListenerController(denyAllController);
            } catch (RuntimeException | LinkageError ignored) {
                // No active core remains that could create an unprotected socket.
            }
        }
        activeProcessFinder = null;
        activeController = null;
    }
}

package cc.txwd.tianxiawudi.nativecore.vpn;

import android.net.VpnService;
import android.os.ParcelFileDescriptor;

import cc.txwd.tianxiawudi.nativecore.model.ProxyProfile;

/**
 * License-neutral boundary for a reviewed packet tunnel implementation.
 *
 * <p>An implementation must protect every upstream socket from the VPN loop, negotiate the
 * upstream before returning parameters, forward packets in both directions, report bytes at the
 * forwarding boundary, and stop promptly. Merely opening a SOCKS socket does not satisfy this
 * contract.</p>
 */
public interface TunnelBackend {
    interface Listener {
        void onConnected(String verifiedExitAddress);

        void onFatalError(String code, String safeMessage);
    }

    String getBackendId();

    boolean isAvailable();

    String getUnavailableReason();

    /**
     * Whether byte deltas are obtained from a reviewed in-process forwarding boundary.
     *
     * <p>The Xray POC deliberately returns false: enabling its HTTP metrics application would
     * also expose unauthenticated pprof endpoints to every Android app through shared loopback.</p>
     */
    default boolean supportsExactTrafficAccounting() {
        return false;
    }

    /**
     * A hard byte limit is enforceable only when exact accounting is available.
     */
    default boolean supportsTrafficLimits() {
        return supportsExactTrafficAccounting();
    }

    TunnelParameters prepare(
            VpnService vpnService,
            ProxyProfile profile
    ) throws TunnelConfigurationException;

    /**
     * Runs packet forwarding until stop is requested or an unrecoverable error occurs.
     */
    void run(
            ParcelFileDescriptor tunnelInterface,
            TunnelTrafficSink trafficSink,
            Listener listener
    ) throws TunnelConfigurationException;

    void stop();
}

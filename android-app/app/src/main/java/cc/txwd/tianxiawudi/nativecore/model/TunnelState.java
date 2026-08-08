package cc.txwd.tianxiawudi.nativecore.model;

/**
 * User-visible lifecycle states for the native tunnel.
 *
 * <p>CONNECTED is only legal after a backend has successfully established an upstream and is
 * actively forwarding the TUN interface. The current phase-one build intentionally never
 * reports CONNECTED because no reviewed packet tunnel backend has been selected yet.</p>
 */
public enum TunnelState {
    IDLE,
    PREPARING,
    STARTING,
    WAITING_FOR_CORE,
    CONNECTING,
    CONNECTED,
    PAUSED_LIMIT,
    STOPPING,
    ERROR,
    REVOKED
}

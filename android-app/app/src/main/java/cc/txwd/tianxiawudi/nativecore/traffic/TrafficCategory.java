package cc.txwd.tianxiawudi.nativecore.traffic;

public enum TrafficCategory {
    USER_TRAFFIC,
    /**
     * Bytes observed on the VPN core's protected upstream sockets.
     *
     * <p>This is deliberately distinct from {@link #USER_TRAFFIC}: it includes encryption and
     * proxy framing, and is therefore useful for a live exit meter but not interchangeable with
     * a provider's billing meter.</p>
     */
    TUNNEL_RELAY,
    IP_PROBE,
    SPEED_TEST,
    TUNNEL_OVERHEAD,
    UNKNOWN
}

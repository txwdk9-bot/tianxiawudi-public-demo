package cc.txwd.tianxiawudi.nativecore.traffic;

/**
 * A privacy-local summary of outbound connections observed by the active VPN service.
 *
 * <p>The count is a connection observation count, not a byte total. Keeping that distinction in
 * the model prevents the UI from presenting an application or destination as an exact billing
 * attribution when the tunnel backend only exposes connection ownership.</p>
 */
public final class FlowSummary {
    private final String applicationLabel;
    private final String protocol;
    private final String destinationAddress;
    private final int destinationPort;
    private final long observations;
    private final long lastObservedAt;

    public FlowSummary(
            String applicationLabel,
            String protocol,
            String destinationAddress,
            int destinationPort,
            long observations,
            long lastObservedAt
    ) {
        this.applicationLabel = applicationLabel == null ? "未知应用" : applicationLabel;
        this.protocol = protocol == null ? "" : protocol;
        this.destinationAddress = destinationAddress == null ? "" : destinationAddress;
        this.destinationPort = Math.max(0, destinationPort);
        this.observations = Math.max(0, observations);
        this.lastObservedAt = Math.max(0, lastObservedAt);
    }

    public String getApplicationLabel() {
        return applicationLabel;
    }

    public String getProtocol() {
        return protocol;
    }

    public String getDestinationAddress() {
        return destinationAddress;
    }

    public int getDestinationPort() {
        return destinationPort;
    }

    public long getObservations() {
        return observations;
    }

    public long getLastObservedAt() {
        return lastObservedAt;
    }
}

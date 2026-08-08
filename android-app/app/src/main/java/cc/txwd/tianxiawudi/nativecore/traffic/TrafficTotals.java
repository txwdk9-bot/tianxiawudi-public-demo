package cc.txwd.tianxiawudi.nativecore.traffic;

public final class TrafficTotals {
    public static final TrafficTotals ZERO = new TrafficTotals(0, 0);

    private final long transmittedBytes;
    private final long receivedBytes;

    public TrafficTotals(long transmittedBytes, long receivedBytes) {
        this.transmittedBytes = Math.max(0, transmittedBytes);
        this.receivedBytes = Math.max(0, receivedBytes);
    }

    public long getTransmittedBytes() {
        return transmittedBytes;
    }

    public long getReceivedBytes() {
        return receivedBytes;
    }

    public long getTotalBytes() {
        return transmittedBytes + receivedBytes;
    }
}

package cc.txwd.tianxiawudi.nativecore.vpn;

import cc.txwd.tianxiawudi.nativecore.traffic.AttributionQuality;
import cc.txwd.tianxiawudi.nativecore.traffic.TrafficCategory;

public interface TunnelTrafficSink {
    void record(
            String packageName,
            TrafficCategory category,
            AttributionQuality attributionQuality,
            long transmittedBytes,
            long receivedBytes
    );
}

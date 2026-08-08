package cc.txwd.tianxiawudi.nativecore.vpn;

import cc.txwd.tianxiawudi.nativecore.model.ProxyProfile;
import cc.txwd.tianxiawudi.nativecore.traffic.AttributionQuality;
import cc.txwd.tianxiawudi.nativecore.traffic.TrafficCategory;
import cc.txwd.tianxiawudi.nativecore.traffic.TrafficLedger;
import cc.txwd.tianxiawudi.nativecore.traffic.TrafficTotals;

import java.util.Calendar;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

final class SessionTrafficRecorder implements TunnelTrafficSink {
    interface LimitListener {
        void onLimitReached(String limitCode, long usedBytes, long limitBytes);
    }

    private final TrafficLedger ledger;
    private final long sessionId;
    private final ProxyProfile profile;
    private final LimitListener limitListener;
    private final AtomicLong transmittedBytes = new AtomicLong();
    private final AtomicLong receivedBytes = new AtomicLong();
    private final AtomicBoolean limitReported = new AtomicBoolean();
    private final long dailyBaseline;
    private final long planBaseline;

    SessionTrafficRecorder(
            TrafficLedger ledger,
            long sessionId,
            ProxyProfile profile,
            LimitListener limitListener
    ) {
        this.ledger = ledger;
        this.sessionId = sessionId;
        this.profile = profile;
        this.limitListener = limitListener;

        long now = System.currentTimeMillis();
        Calendar startOfDay = Calendar.getInstance();
        startOfDay.setTimeInMillis(now);
        startOfDay.set(Calendar.HOUR_OF_DAY, 0);
        startOfDay.set(Calendar.MINUTE, 0);
        startOfDay.set(Calendar.SECOND, 0);
        startOfDay.set(Calendar.MILLISECOND, 0);
        dailyBaseline = ledger
                .totalsForProfileBetween(
                        profile.getId(),
                        startOfDay.getTimeInMillis(),
                        now + 1
                )
                .getTotalBytes();
        planBaseline = ledger.totalsForProfile(profile.getId()).getTotalBytes();
    }

    @Override
    public void record(
            String packageName,
            TrafficCategory category,
            AttributionQuality attributionQuality,
            long transmittedDelta,
            long receivedDelta
    ) {
        if (transmittedDelta < 0 || receivedDelta < 0) {
            throw new IllegalArgumentException("Traffic byte deltas must not be negative");
        }
        if (transmittedDelta == 0 && receivedDelta == 0) {
            return;
        }
        long timestamp = System.currentTimeMillis();
        ledger.record(
                sessionId,
                timestamp,
                packageName,
                category,
                attributionQuality,
                transmittedDelta,
                receivedDelta
        );
        long tx = transmittedBytes.addAndGet(transmittedDelta);
        long rx = receivedBytes.addAndGet(receivedDelta);
        evaluateLimits(tx + rx);
    }

    TrafficTotals snapshot() {
        return new TrafficTotals(transmittedBytes.get(), receivedBytes.get());
    }

    /**
     * Records the protected VPN core's outer relay bytes. This stream deliberately does not
     * trigger a hard quota stop: protocol framing and unrelated app-owned protected sockets make
     * it a useful live exit meter, not a safe provider billing authority.
     */
    void recordRelayEstimate(long transmittedDelta, long receivedDelta) {
        recordWithoutLimit(
                "vpn-relay",
                TrafficCategory.TUNNEL_RELAY,
                AttributionQuality.UNKNOWN,
                transmittedDelta,
                receivedDelta
        );
    }

    void recordObservedFlow(
            String applicationLabel,
            String protocol,
            String destinationAddress,
            int destinationPort
    ) {
        ledger.recordFlow(
                sessionId,
                System.currentTimeMillis(),
                applicationLabel,
                protocol,
                destinationAddress,
                destinationPort
        );
    }

    private void recordWithoutLimit(
            String packageName,
            TrafficCategory category,
            AttributionQuality attributionQuality,
            long transmittedDelta,
            long receivedDelta
    ) {
        if (transmittedDelta < 0 || receivedDelta < 0) {
            throw new IllegalArgumentException("Traffic byte deltas must not be negative");
        }
        if (transmittedDelta == 0 && receivedDelta == 0) {
            return;
        }
        ledger.record(
                sessionId,
                System.currentTimeMillis(),
                packageName,
                category,
                attributionQuality,
                transmittedDelta,
                receivedDelta
        );
        transmittedBytes.addAndGet(transmittedDelta);
        receivedBytes.addAndGet(receivedDelta);
    }

    private void evaluateLimits(long sessionTotal) {
        if (limitReported.get()) {
            return;
        }
        if (crossed(profile.getSessionByteLimit(), sessionTotal)) {
            report("SESSION_LIMIT", sessionTotal, profile.getSessionByteLimit());
            return;
        }
        long dailyTotal = dailyBaseline + sessionTotal;
        if (crossed(profile.getDailyByteLimit(), dailyTotal)) {
            report("DAILY_LIMIT", dailyTotal, profile.getDailyByteLimit());
            return;
        }
        long planTotal = planBaseline + sessionTotal;
        if (crossed(profile.getPlanByteLimit(), planTotal)) {
            report("PLAN_LIMIT", planTotal, profile.getPlanByteLimit());
        }
    }

    private static boolean crossed(long limit, long total) {
        return limit > 0 && total >= limit;
    }

    private void report(String code, long used, long limit) {
        if (limitReported.compareAndSet(false, true)) {
            limitListener.onLimitReached(code, used, limit);
        }
    }
}

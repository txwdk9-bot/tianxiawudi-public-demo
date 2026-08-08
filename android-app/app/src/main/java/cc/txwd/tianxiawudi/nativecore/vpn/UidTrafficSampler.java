package cc.txwd.tianxiawudi.nativecore.vpn;

import android.net.TrafficStats;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Samples the VPN process's protected upstream sockets without opening a local metrics port.
 *
 * <p>These are kernel UID counters, so they are a live outer-tunnel measurement. They include
 * protocol/encryption framing and potentially a very small amount of the app's own protected
 * traffic; callers must never label them as provider-billed or per-app exact bytes.</p>
 */
final class UidTrafficSampler {
    interface Counter {
        long transmittedBytes();

        long receivedBytes();
    }

    interface Listener {
        void onDelta(long transmittedBytes, long receivedBytes);

        void onUnavailable();
    }

    private static final long POLL_INTERVAL_MILLIS = 1_000L;
    private final Counter counter;
    private final Listener listener;
    private final AtomicBoolean running = new AtomicBoolean();

    private ScheduledExecutorService executor;
    private long previousTx;
    private long previousRx;

    static UidTrafficSampler forUid(int uid, Listener listener) {
        return new UidTrafficSampler(
                new Counter() {
                    @Override
                    public long transmittedBytes() {
                        return TrafficStats.getUidTxBytes(uid);
                    }

                    @Override
                    public long receivedBytes() {
                        return TrafficStats.getUidRxBytes(uid);
                    }
                },
                listener
        );
    }

    UidTrafficSampler(Counter counter, Listener listener) {
        this.counter = counter;
        this.listener = listener;
    }

    synchronized boolean start() {
        if (!running.compareAndSet(false, true)) {
            return true;
        }
        long initialTx = counter.transmittedBytes();
        long initialRx = counter.receivedBytes();
        if (!usable(initialTx) || !usable(initialRx)) {
            running.set(false);
            listener.onUnavailable();
            return false;
        }
        previousTx = initialTx;
        previousRx = initialRx;
        executor = Executors.newSingleThreadScheduledExecutor();
        executor.scheduleAtFixedRate(
                this::poll,
                POLL_INTERVAL_MILLIS,
                POLL_INTERVAL_MILLIS,
                TimeUnit.MILLISECONDS
        );
        return true;
    }

    synchronized void stop() {
        running.set(false);
        if (executor != null) {
            executor.shutdownNow();
            executor = null;
        }
    }

    void pollForTest() {
        poll();
    }

    private synchronized void poll() {
        if (!running.get()) {
            return;
        }
        long currentTx = counter.transmittedBytes();
        long currentRx = counter.receivedBytes();
        if (!usable(currentTx) || !usable(currentRx)) {
            stop();
            listener.onUnavailable();
            return;
        }

        // Kernel counters can reset after an interface/system restart. Resetting a baseline must
        // never manufacture a negative or giant delta in the user-visible traffic ledger.
        long txDelta = currentTx >= previousTx ? currentTx - previousTx : 0;
        long rxDelta = currentRx >= previousRx ? currentRx - previousRx : 0;
        previousTx = currentTx;
        previousRx = currentRx;
        if (txDelta > 0 || rxDelta > 0) {
            listener.onDelta(txDelta, rxDelta);
        }
    }

    private static boolean usable(long value) {
        return value != TrafficStats.UNSUPPORTED && value >= 0;
    }
}

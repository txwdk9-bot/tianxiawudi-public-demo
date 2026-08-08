package cc.txwd.tianxiawudi.nativecore.vpn;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

public final class UidTrafficSamplerTest {
    @Test
    public void recordsPositiveDeltasAndTreatsCounterResetAsNewBaseline() {
        AtomicLong tx = new AtomicLong(100);
        AtomicLong rx = new AtomicLong(200);
        List<String> deltas = new ArrayList<>();
        UidTrafficSampler sampler = new UidTrafficSampler(
                new UidTrafficSampler.Counter() {
                    @Override
                    public long transmittedBytes() {
                        return tx.get();
                    }

                    @Override
                    public long receivedBytes() {
                        return rx.get();
                    }
                },
                new UidTrafficSampler.Listener() {
                    @Override
                    public void onDelta(long transmittedBytes, long receivedBytes) {
                        deltas.add(transmittedBytes + "/" + receivedBytes);
                    }

                    @Override
                    public void onUnavailable() {
                        throw new AssertionError("counter should be available");
                    }
                }
        );
        try {
            assertTrue(sampler.start());
            tx.set(160);
            rx.set(260);
            sampler.pollForTest();
            tx.set(10);
            rx.set(20);
            sampler.pollForTest();
            tx.set(15);
            rx.set(25);
            sampler.pollForTest();
        } finally {
            sampler.stop();
        }
        assertEquals(java.util.Arrays.asList("60/60", "5/5"), deltas);
    }

    @Test
    public void refusesUnsupportedCountersWithoutStartingAWorker() {
        AtomicLong unavailableCalls = new AtomicLong();
        UidTrafficSampler sampler = new UidTrafficSampler(
                new UidTrafficSampler.Counter() {
                    @Override
                    public long transmittedBytes() {
                        return -1;
                    }

                    @Override
                    public long receivedBytes() {
                        return -1;
                    }
                },
                new UidTrafficSampler.Listener() {
                    @Override
                    public void onDelta(long transmittedBytes, long receivedBytes) {
                        throw new AssertionError("must not report a delta");
                    }

                    @Override
                    public void onUnavailable() {
                        unavailableCalls.incrementAndGet();
                    }
                }
        );
        assertFalse(sampler.start());
        sampler.stop();
        assertEquals(1, unavailableCalls.get());
    }
}

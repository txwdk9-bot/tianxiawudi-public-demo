package cc.txwd.tianxiawudi.nativecore.model;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * Persists non-secret tunnel status so the WebView shell and a future native UI can recover after
 * process death. Proxy credentials are never written here.
 */
public final class TunnelStatusStore {
    private static final String PREFERENCES = "tianxia_tunnel_status";

    private final SharedPreferences preferences;

    public TunnelStatusStore(Context context) {
        preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE);
    }

    public synchronized TunnelSnapshot read() {
        TunnelState state;
        try {
            state = TunnelState.valueOf(
                    preferences.getString("state", TunnelState.IDLE.name())
            );
        } catch (IllegalArgumentException ignored) {
            state = TunnelState.ERROR;
        }
        return new TunnelSnapshot(
                state,
                preferences.getString("profile_id", ""),
                preferences.getString("message", ""),
                preferences.getString("error_code", ""),
                preferences.getLong("updated_at", 0),
                preferences.getLong("tx_bytes", 0),
                preferences.getLong("rx_bytes", 0)
        );
    }

    public synchronized TunnelSnapshot transition(
            TunnelState state,
            String profileId,
            String message,
            String errorCode,
            long transmittedBytes,
            long receivedBytes
    ) {
        long updatedAt = System.currentTimeMillis();
        preferences.edit()
                .putString("state", state.name())
                .putString("profile_id", safe(profileId))
                .putString("message", safe(message))
                .putString("error_code", safe(errorCode))
                .putLong("updated_at", updatedAt)
                .putLong("tx_bytes", Math.max(0, transmittedBytes))
                .putLong("rx_bytes", Math.max(0, receivedBytes))
                .apply();
        return new TunnelSnapshot(
                state,
                profileId,
                message,
                errorCode,
                updatedAt,
                transmittedBytes,
                receivedBytes
        );
    }

    private static String safe(String value) {
        return value == null ? "" : value;
    }
}

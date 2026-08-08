package cc.txwd.tianxiawudi.nativecore.model;

import org.json.JSONException;
import org.json.JSONObject;

public final class TunnelSnapshot {
    private final TunnelState state;
    private final String profileId;
    private final String message;
    private final String errorCode;
    private final long updatedAt;
    private final long transmittedBytes;
    private final long receivedBytes;

    public TunnelSnapshot(
            TunnelState state,
            String profileId,
            String message,
            String errorCode,
            long updatedAt,
            long transmittedBytes,
            long receivedBytes
    ) {
        this.state = state;
        this.profileId = profileId == null ? "" : profileId;
        this.message = message == null ? "" : message;
        this.errorCode = errorCode == null ? "" : errorCode;
        this.updatedAt = updatedAt;
        this.transmittedBytes = Math.max(0, transmittedBytes);
        this.receivedBytes = Math.max(0, receivedBytes);
    }

    public TunnelState getState() {
        return state;
    }

    public long getTransmittedBytes() {
        return transmittedBytes;
    }

    public long getReceivedBytes() {
        return receivedBytes;
    }

    public JSONObject toJson() throws JSONException {
        return new JSONObject()
                .put("state", state.name())
                .put("profileId", profileId)
                .put("message", message)
                .put("errorCode", errorCode)
                .put("updatedAt", updatedAt)
                .put("transmittedBytes", transmittedBytes)
                .put("receivedBytes", receivedBytes);
    }
}

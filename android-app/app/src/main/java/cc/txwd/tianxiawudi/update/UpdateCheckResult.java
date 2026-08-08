package cc.txwd.tianxiawudi.update;

/** Result of checking the official update endpoint. */
public final class UpdateCheckResult {
    public enum Status {
        UPDATE_AVAILABLE,
        UP_TO_DATE,
        NO_PUBLISHED_RELEASE
    }

    private final Status status;
    private final long currentVersionCode;
    private final boolean required;
    private final String message;
    private final UpdateManifest manifest;

    private UpdateCheckResult(
            Status status,
            long currentVersionCode,
            boolean required,
            String message,
            UpdateManifest manifest
    ) {
        this.status = status;
        this.currentVersionCode = currentVersionCode;
        this.required = required;
        this.message = message;
        this.manifest = manifest;
    }

    static UpdateCheckResult available(long currentVersionCode, UpdateManifest manifest) {
        return new UpdateCheckResult(
                Status.UPDATE_AVAILABLE,
                currentVersionCode,
                currentVersionCode < manifest.getMinimumVersionCode(),
                "发现新版本 " + manifest.getVersionName(),
                manifest
        );
    }

    static UpdateCheckResult upToDate(long currentVersionCode) {
        return new UpdateCheckResult(
                Status.UP_TO_DATE,
                currentVersionCode,
                false,
                "当前已是最新版本",
                null
        );
    }

    static UpdateCheckResult noRelease(long currentVersionCode, String message) {
        return new UpdateCheckResult(
                Status.NO_PUBLISHED_RELEASE,
                currentVersionCode,
                false,
                message == null || message.trim().isEmpty()
                        ? "暂无已发布的原生更新"
                        : message,
                null
        );
    }

    public Status getStatus() {
        return status;
    }

    public long getCurrentVersionCode() {
        return currentVersionCode;
    }

    public boolean isRequired() {
        return required;
    }

    public String getMessage() {
        return message;
    }

    public UpdateManifest getManifest() {
        return manifest;
    }
}

package cc.txwd.tianxiawudi.update;

/** A typed, user-presentable failure from the native update pipeline. */
public final class UpdateException extends Exception {
    public enum Code {
        NETWORK,
        INVALID_MANIFEST,
        NO_STORAGE,
        DOWNLOAD_TOO_LARGE,
        DOWNLOAD_TIMEOUT,
        DOWNLOAD_MISMATCH,
        CHECKSUM_MISMATCH,
        PACKAGE_MISMATCH,
        VERSION_MISMATCH,
        SIGNATURE_MISMATCH,
        INSTALL_PERMISSION_REQUIRED,
        INSTALLER_NOT_FOUND,
        CANCELLED,
        IO
    }

    private final Code code;

    public UpdateException(Code code, String message) {
        super(message);
        this.code = code;
    }

    public UpdateException(Code code, String message, Throwable cause) {
        super(message, cause);
        this.code = code;
    }

    public Code getCode() {
        return code;
    }
}

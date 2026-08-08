package cc.txwd.tianxiawudi.update;

import java.io.File;

/** An APK that passed byte count, SHA-256, package, version and signer verification. */
public final class VerifiedApk {
    private final File file;
    private final UpdateManifest manifest;

    VerifiedApk(File file, UpdateManifest manifest) {
        this.file = file;
        this.manifest = manifest;
    }

    File getFile() {
        return file;
    }

    public UpdateManifest getManifest() {
        return manifest;
    }
}

package cc.txwd.tianxiawudi.update;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.net.URI;

public final class UpdatePolicyTest {
    private static final String VALID_SHA =
            "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    @Test
    public void onlyStrictlyNewerVersionIsAnUpdate() {
        assertTrue(UpdatePolicy.isNewerVersion(6, 5));
        assertFalse(UpdatePolicy.isNewerVersion(5, 5));
        assertFalse(UpdatePolicy.isNewerVersion(4, 5));
    }

    @Test
    public void manifestLimitsAcceptExpectedValues() {
        UpdatePolicy.validateManifestFields(6, "1.3.0", 5, 42_000_000);
        assertEquals(
                VALID_SHA,
                UpdatePolicy.validateAndNormalizeSha256(
                        VALID_SHA.toUpperCase()
                )
        );
    }

    @Test
    public void manifestLimitsRejectOversizedApk() {
        assertThrows(
                IllegalArgumentException.class,
                () -> UpdatePolicy.validateManifestFields(
                        6,
                        "1.3.0",
                        5,
                        UpdatePolicy.MAX_APK_BYTES + 1
                )
        );
    }

    @Test
    public void relativeApkRouteResolvesToProductionOrigin() {
        URI uri = UpdatePolicy.resolveTrustedApkUri(
                "/api/android-apk/6",
                6
        );
        assertEquals(
                "https://demo.example.invalid/api/android-apk/6",
                uri.toString()
        );
    }

    @Test
    public void crossOriginAndWrongVersionRoutesAreRejected() {
        assertThrows(
                IllegalArgumentException.class,
                () -> UpdatePolicy.resolveTrustedApkUri(
                        "https://example.com/api/android-apk/6",
                        6
                )
        );
        assertThrows(
                IllegalArgumentException.class,
                () -> UpdatePolicy.resolveTrustedApkUri(
                        "/api/android-apk/7",
                        6
                )
        );
        assertThrows(
                IllegalArgumentException.class,
                () -> UpdatePolicy.resolveTrustedApkUri(
                        "http://demo.example.invalid/api/android-apk/6",
                        6
                )
        );
    }

    @Test
    public void digestComparisonIsCaseInsensitiveButFormatStrict() {
        assertTrue(UpdatePolicy.sha256Matches(
                VALID_SHA,
                VALID_SHA.toUpperCase()
        ));
        assertFalse(UpdatePolicy.sha256Matches(VALID_SHA, "not-a-digest"));
    }
}

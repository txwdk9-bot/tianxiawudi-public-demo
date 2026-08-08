package cc.txwd.tianxiawudi.update;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Android-free validation rules for the update protocol.
 *
 * <p>Keeping these rules free of framework types makes the security boundary independently
 * unit-testable on the JVM.
 */
public final class UpdatePolicy {
    public static final int MAX_MANIFEST_BYTES = 32 * 1024;
    public static final long MAX_APK_BYTES = 500L * 1024L * 1024L;
    public static final String UPDATE_HOST = "demo.example.invalid";
    public static final URI MANIFEST_URI =
            URI.create("https://" + UPDATE_HOST + "/api/android-update");

    private static final Pattern SHA_256 = Pattern.compile("^[a-f0-9]{64}$");
    private static final Pattern VERSION_NAME =
            Pattern.compile("^\\d+\\.\\d+\\.\\d+(?:[-+][a-z0-9.-]+)?$",
                    Pattern.CASE_INSENSITIVE);

    private UpdatePolicy() {
    }

    public static boolean isNewerVersion(long candidateVersionCode, long currentVersionCode) {
        return candidateVersionCode > currentVersionCode;
    }

    public static String validateAndNormalizeSha256(String value) {
        if (value == null) {
            throw new IllegalArgumentException("缺少 SHA-256");
        }
        String normalized = value.toLowerCase(Locale.ROOT);
        if (!SHA_256.matcher(normalized).matches()) {
            throw new IllegalArgumentException("SHA-256 格式不正确");
        }
        return normalized;
    }

    public static void validateManifestFields(
            long versionCode,
            String versionName,
            long minimumVersionCode,
            long sizeBytes
    ) {
        if (versionCode < 1 || versionCode > 999_999_999L) {
            throw new IllegalArgumentException("版本号不正确");
        }
        if (versionName == null
                || versionName.length() > 40
                || !VERSION_NAME.matcher(versionName).matches()) {
            throw new IllegalArgumentException("版本名称不正确");
        }
        if (minimumVersionCode < 1 || minimumVersionCode > versionCode) {
            throw new IllegalArgumentException("最低版本号不正确");
        }
        if (sizeBytes < 1 || sizeBytes > MAX_APK_BYTES) {
            throw new IllegalArgumentException("安装包大小不正确");
        }
    }

    /**
     * Resolves the advertised APK URL but only accepts the exact production origin and versioned
     * download route. User info, fragments, query strings and non-default ports are rejected.
     */
    public static URI resolveTrustedApkUri(String advertisedUrl, long versionCode) {
        if (advertisedUrl == null || advertisedUrl.trim().isEmpty()) {
            throw new IllegalArgumentException("缺少安装包地址");
        }
        final URI candidate;
        try {
            candidate = MANIFEST_URI.resolve(new URI(advertisedUrl));
        } catch (URISyntaxException error) {
            throw new IllegalArgumentException("安装包地址不正确", error);
        }
        if (!"https".equalsIgnoreCase(candidate.getScheme())
                || candidate.getHost() == null
                || !UPDATE_HOST.equalsIgnoreCase(candidate.getHost())
                || (candidate.getPort() != -1 && candidate.getPort() != 443)
                || candidate.getRawUserInfo() != null
                || candidate.getRawQuery() != null
                || candidate.getRawFragment() != null) {
            throw new IllegalArgumentException("安装包必须来自正式域名");
        }
        String expectedPath = "/api/android-apk/" + versionCode;
        if (!expectedPath.equals(candidate.getRawPath())) {
            throw new IllegalArgumentException("安装包版本路径不匹配");
        }
        return candidate;
    }

    public static boolean sha256Matches(String expected, String actual) {
        if (expected == null || actual == null) {
            return false;
        }
        try {
            return validateAndNormalizeSha256(expected)
                    .equals(validateAndNormalizeSha256(actual));
        } catch (IllegalArgumentException ignored) {
            return false;
        }
    }
}

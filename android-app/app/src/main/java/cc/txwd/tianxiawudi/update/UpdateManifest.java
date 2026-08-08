package cc.txwd.tianxiawudi.update;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.net.URI;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Immutable, fully validated update metadata returned by the production API. */
public final class UpdateManifest {
    private final long versionCode;
    private final String versionName;
    private final long minimumVersionCode;
    private final String sha256;
    private final long sizeBytes;
    private final String publishedAt;
    private final List<String> releaseNotes;
    private final URI apkUri;

    private UpdateManifest(
            long versionCode,
            String versionName,
            long minimumVersionCode,
            String sha256,
            long sizeBytes,
            String publishedAt,
            List<String> releaseNotes,
            URI apkUri
    ) {
        this.versionCode = versionCode;
        this.versionName = versionName;
        this.minimumVersionCode = minimumVersionCode;
        this.sha256 = sha256;
        this.sizeBytes = sizeBytes;
        this.publishedAt = publishedAt;
        this.releaseNotes = Collections.unmodifiableList(new ArrayList<>(releaseNotes));
        this.apkUri = apkUri;
    }

    static UpdateManifest fromJson(JSONObject json) throws UpdateException {
        try {
            long versionCode = strictLong(json, "versionCode");
            String versionName = strictString(json, "versionName");
            long minimumVersionCode = strictLong(json, "minimumVersionCode");
            long sizeBytes = strictLong(json, "sizeBytes");
            String sha256 =
                    UpdatePolicy.validateAndNormalizeSha256(
                            strictString(json, "sha256")
                    );
            UpdatePolicy.validateManifestFields(
                    versionCode,
                    versionName,
                    minimumVersionCode,
                    sizeBytes
            );
            URI apkUri =
                    UpdatePolicy.resolveTrustedApkUri(
                            strictString(json, "apkUrl"),
                            versionCode
                    );

            Object rawPublishedAt = json.opt("publishedAt");
            if (rawPublishedAt != null && !(rawPublishedAt instanceof String)) {
                throw new IllegalArgumentException("发布时间格式不正确");
            }
            String publishedAt =
                    rawPublishedAt instanceof String ? (String) rawPublishedAt : "";
            if (publishedAt.length() > 80) {
                throw new IllegalArgumentException("发布时间过长");
            }
            List<String> releaseNotes = new ArrayList<>();
            Object rawNotes = json.opt("releaseNotes");
            if (rawNotes != null && !(rawNotes instanceof JSONArray)) {
                throw new IllegalArgumentException("更新说明格式不正确");
            }
            JSONArray notes = rawNotes instanceof JSONArray ? (JSONArray) rawNotes : null;
            if (notes != null) {
                int count = Math.min(notes.length(), 12);
                for (int index = 0; index < count; index += 1) {
                    Object raw = notes.opt(index);
                    if (!(raw instanceof String)) {
                        continue;
                    }
                    String note = ((String) raw).trim();
                    if (!note.isEmpty()) {
                        releaseNotes.add(
                                note.length() > 180 ? note.substring(0, 180) : note
                        );
                    }
                }
            }
            return new UpdateManifest(
                    versionCode,
                    versionName,
                    minimumVersionCode,
                    sha256,
                    sizeBytes,
                    publishedAt,
                    releaseNotes,
                    apkUri
            );
        } catch (JSONException | IllegalArgumentException error) {
            throw new UpdateException(
                    UpdateException.Code.INVALID_MANIFEST,
                    "更新清单校验失败",
                    error
            );
        }
    }

    private static long strictLong(JSONObject json, String key) throws JSONException {
        Object value = json.get(key);
        if (!(value instanceof Integer) && !(value instanceof Long)) {
            throw new JSONException(key + " must be an integer");
        }
        return ((Number) value).longValue();
    }

    private static String strictString(JSONObject json, String key) throws JSONException {
        Object value = json.get(key);
        if (!(value instanceof String)) {
            throw new JSONException(key + " must be a string");
        }
        return (String) value;
    }

    public long getVersionCode() {
        return versionCode;
    }

    public String getVersionName() {
        return versionName;
    }

    public long getMinimumVersionCode() {
        return minimumVersionCode;
    }

    public String getSha256() {
        return sha256;
    }

    public long getSizeBytes() {
        return sizeBytes;
    }

    public String getPublishedAt() {
        return publishedAt;
    }

    public List<String> getReleaseNotes() {
        return releaseNotes;
    }

    URI getApkUri() {
        return apkUri;
    }
}

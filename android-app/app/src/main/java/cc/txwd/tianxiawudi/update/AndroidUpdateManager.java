package cc.txwd.tianxiawudi.update;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.StatFs;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.net.ssl.HttpsURLConnection;

/**
 * Secure native updater for releases published by the official production domain.
 *
 * <p>This class never silently installs an APK. It only downloads and verifies a private-cache
 * file, then explicitly launches Android's package installer with a one-file read grant.
 */
public final class AndroidUpdateManager implements AutoCloseable {
    public interface Callback<T> {
        void onSuccess(T value);

        void onError(UpdateException error);
    }

    public interface ProgressListener {
        void onProgress(long downloadedBytes, long totalBytes);
    }

    /** Cooperative cancellation handle for a check or download operation. */
    public static final class Task {
        private final AtomicBoolean cancelled = new AtomicBoolean(false);

        public void cancel() {
            cancelled.set(true);
        }

        public boolean isCancelled() {
            return cancelled.get();
        }
    }

    private static final int CONNECT_TIMEOUT_MS = 15_000;
    private static final int READ_TIMEOUT_MS = 30_000;
    private static final long MANIFEST_TIMEOUT_NANOS = TimeUnit.MINUTES.toNanos(1);
    private static final long DOWNLOAD_TIMEOUT_NANOS = TimeUnit.MINUTES.toNanos(30);
    private static final long PROGRESS_INTERVAL_NANOS = TimeUnit.MILLISECONDS.toNanos(250);
    private static final int MAX_REDIRECTS = 3;
    private static final String UPDATE_DIRECTORY = "updates";
    private static final Pattern UPDATE_FILE =
            Pattern.compile("^update-([1-9]\\d{0,8})\\.apk(?:\\.part)?$");
    private static final Object FILE_LOCK = new Object();

    private final Context appContext;
    private final Handler mainHandler;
    private final ExecutorService executor;
    private final AtomicBoolean closed = new AtomicBoolean(false);

    public AndroidUpdateManager(Context context) {
        appContext = context.getApplicationContext();
        mainHandler = new Handler(Looper.getMainLooper());
        ThreadFactory factory = runnable -> {
            Thread thread = new Thread(runnable, "tianxia-native-updater");
            thread.setDaemon(true);
            return thread;
        };
        executor = Executors.newSingleThreadExecutor(factory);
    }

    public Task checkForUpdate(Callback<UpdateCheckResult> callback) {
        Task task = new Task();
        if (!submitOrReject(task, callback, () -> {
            ensureNotCancelled(task);
            long currentVersionCode = getInstalledVersionCode();
            JSONObject json = fetchManifestJson(task);
            Object available = json.opt("available");
            if (!(available instanceof Boolean)) {
                throw new UpdateException(
                        UpdateException.Code.INVALID_MANIFEST,
                        "更新清单缺少可用状态"
                );
            }
            if (!((Boolean) available)) {
                String message = limitedString(json.opt("message"), 180);
                dispatchSuccess(
                        task,
                        callback,
                        UpdateCheckResult.noRelease(currentVersionCode, message)
                );
                return;
            }
            UpdateManifest manifest = UpdateManifest.fromJson(json);
            if (!UpdatePolicy.isNewerVersion(
                    manifest.getVersionCode(),
                    currentVersionCode
            )) {
                dispatchSuccess(
                        task,
                        callback,
                        UpdateCheckResult.upToDate(currentVersionCode)
                );
                return;
            }
            dispatchSuccess(
                    task,
                    callback,
                    UpdateCheckResult.available(currentVersionCode, manifest)
            );
        })) {
            return task;
        }
        return task;
    }

    /**
     * Downloads and verifies an APK. The returned value is not installed until
     * {@link #requestSystemInstall(VerifiedApk)} is called.
     */
    public Task downloadUpdate(
            UpdateManifest manifest,
            ProgressListener progressListener,
            Callback<VerifiedApk> callback
    ) {
        Task task = new Task();
        if (manifest == null) {
            dispatchError(
                    task,
                    callback,
                    new UpdateException(
                            UpdateException.Code.INVALID_MANIFEST,
                            "缺少更新清单"
                    )
            );
            return task;
        }
        submitOrReject(task, callback, () -> {
            File partFile = null;
            File finalFile = null;
            boolean verified = false;
            try {
                ensureNotCancelled(task);
                long currentVersion = getInstalledVersionCode();
                if (!UpdatePolicy.isNewerVersion(
                        manifest.getVersionCode(),
                        currentVersion
                )) {
                    throw new UpdateException(
                            UpdateException.Code.VERSION_MISMATCH,
                            "目标版本不高于当前版本"
                    );
                }

                synchronized (FILE_LOCK) {
                    File updateDirectory = getOrCreateUpdateDirectory();
                    cleanupOldFilesLocked(updateDirectory, currentVersion);
                    partFile = new File(
                            updateDirectory,
                            "update-" + manifest.getVersionCode() + ".apk.part"
                    );
                    finalFile = new File(
                            updateDirectory,
                            "update-" + manifest.getVersionCode() + ".apk"
                    );
                    deleteIfPresent(partFile);
                    deleteIfPresent(finalFile);
                    verifyPrivateUpdatePath(partFile);
                    verifyPrivateUpdatePath(finalFile);
                }

                ensureStorageAvailable(manifest.getSizeBytes());
                downloadAndHash(
                        manifest,
                        partFile,
                        task,
                        progressListener
                );
                ensureNotCancelled(task);
                synchronized (FILE_LOCK) {
                    if (!partFile.renameTo(finalFile)) {
                        throw new UpdateException(
                                UpdateException.Code.IO,
                                "无法保存已校验的安装包"
                        );
                    }
                }
                ApkSignatureVerifier.verify(
                        appContext,
                        finalFile,
                        manifest.getVersionCode()
                );
                verified = true;
                dispatchSuccess(task, callback, new VerifiedApk(finalFile, manifest));
            } finally {
                if (!verified) {
                    synchronized (FILE_LOCK) {
                        deleteIfPresent(partFile);
                        deleteIfPresent(finalFile);
                    }
                }
            }
        });
        return task;
    }

    /**
     * Opens Android's visible package installer for a previously verified APK.
     *
     * @throws UpdateException when unknown-source permission is missing or no installer exists.
     */
    public void requestSystemInstall(VerifiedApk verifiedApk) throws UpdateException {
        if (verifiedApk == null || verifiedApk.getFile() == null) {
            throw new UpdateException(
                    UpdateException.Code.PACKAGE_MISMATCH,
                    "缺少已校验的安装包"
            );
        }
        File file = verifiedApk.getFile();
        verifyPrivateUpdatePath(file);
        if (!file.isFile()
                || file.length() != verifiedApk.getManifest().getSizeBytes()) {
            throw new UpdateException(
                    UpdateException.Code.DOWNLOAD_MISMATCH,
                    "安装包已不存在或大小发生变化"
            );
        }
        if (!canRequestPackageInstalls()) {
            throw new UpdateException(
                    UpdateException.Code.INSTALL_PERMISSION_REQUIRED,
                    "请先允许此应用安装未知来源应用"
            );
        }

        Uri contentUri;
        try {
            contentUri = FileProvider.getUriForFile(
                    appContext,
                    appContext.getPackageName() + ".fileprovider",
                    file
            );
        } catch (IllegalArgumentException error) {
            throw new UpdateException(
                    UpdateException.Code.IO,
                    "无法安全共享安装包",
                    error
            );
        }
        Intent installer = new Intent(Intent.ACTION_VIEW);
        installer.setDataAndType(
                contentUri,
                "application/vnd.android.package-archive"
        );
        installer.setClipData(ClipData.newRawUri("android-update", contentUri));
        installer.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        installer.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            appContext.startActivity(installer);
        } catch (ActivityNotFoundException | SecurityException error) {
            throw new UpdateException(
                    UpdateException.Code.INSTALLER_NOT_FOUND,
                    "系统安装器不可用",
                    error
            );
        }
    }

    public boolean canRequestPackageInstalls() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                || appContext.getPackageManager().canRequestPackageInstalls();
    }

    /** Returns the system settings page; callers should open it only after a user action. */
    public Intent createInstallPermissionIntent() {
        Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + appContext.getPackageName())
        );
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return intent;
    }

    /** Removes completed old versions and abandoned partial downloads inside the private cache. */
    public Task cleanupOldUpdateFiles(Callback<Boolean> callback) {
        Task task = new Task();
        submitOrReject(task, callback, () -> {
            ensureNotCancelled(task);
            synchronized (FILE_LOCK) {
                File directory = getOrCreateUpdateDirectory();
                cleanupOldFilesLocked(directory, getInstalledVersionCode());
            }
            dispatchSuccess(task, callback, true);
        });
        return task;
    }

    @Override
    public void close() {
        if (closed.compareAndSet(false, true)) {
            executor.shutdownNow();
        }
    }

    private JSONObject fetchManifestJson(Task task) throws UpdateException {
        HttpsURLConnection connection = null;
        try {
            connection = openTrustedGet(
                    UpdatePolicy.MANIFEST_URI,
                    UpdatePolicy.MANIFEST_URI.getRawPath(),
                    "application/json"
            );
            ensureNotCancelled(task);
            String contentType = connection.getContentType();
            if (contentType == null
                    || !contentType.toLowerCase(Locale.ROOT)
                    .startsWith("application/json")) {
                throw new UpdateException(
                        UpdateException.Code.INVALID_MANIFEST,
                        "更新接口未返回 JSON"
                );
            }
            long contentLength = connection.getContentLengthLong();
            if (contentLength > UpdatePolicy.MAX_MANIFEST_BYTES) {
                throw new UpdateException(
                        UpdateException.Code.INVALID_MANIFEST,
                        "更新清单过大"
                );
            }
            byte[] bytes;
            try (InputStream input = connection.getInputStream()) {
                bytes = readLimited(
                        input,
                        UpdatePolicy.MAX_MANIFEST_BYTES,
                        task
                );
            }
            try {
                return new JSONObject(new String(bytes, StandardCharsets.UTF_8));
            } catch (JSONException error) {
                throw new UpdateException(
                        UpdateException.Code.INVALID_MANIFEST,
                        "更新清单不是有效 JSON",
                        error
                );
            }
        } catch (UpdateException error) {
            throw error;
        } catch (IOException error) {
            throw new UpdateException(
                    UpdateException.Code.NETWORK,
                    "无法连接更新服务",
                    error
            );
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    private void downloadAndHash(
            UpdateManifest manifest,
            File partFile,
            Task task,
            ProgressListener progressListener
    ) throws UpdateException {
        HttpsURLConnection connection = null;
        try {
            connection = openTrustedGet(
                    manifest.getApkUri(),
                    manifest.getApkUri().getRawPath(),
                    "application/vnd.android.package-archive"
            );
            String contentType = connection.getContentType();
            if (contentType != null
                    && !contentType.toLowerCase(Locale.ROOT)
                    .startsWith("application/vnd.android.package-archive")) {
                throw new UpdateException(
                        UpdateException.Code.DOWNLOAD_MISMATCH,
                        "下载内容不是安卓安装包"
                );
            }
            String contentEncoding = connection.getContentEncoding();
            if (contentEncoding != null
                    && !"identity".equalsIgnoreCase(contentEncoding)) {
                throw new UpdateException(
                        UpdateException.Code.DOWNLOAD_MISMATCH,
                        "安装包响应不允许压缩传输"
                );
            }
            long responseLength = connection.getContentLengthLong();
            if (responseLength > UpdatePolicy.MAX_APK_BYTES) {
                throw new UpdateException(
                        UpdateException.Code.DOWNLOAD_TOO_LARGE,
                        "安装包超过 500MB 安全上限"
                );
            }
            if (responseLength >= 0 && responseLength != manifest.getSizeBytes()) {
                throw new UpdateException(
                        UpdateException.Code.DOWNLOAD_MISMATCH,
                        "安装包响应大小与更新清单不一致"
                );
            }

            MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
            long startedAt = System.nanoTime();
            long lastProgressAt = startedAt;
            long downloaded = 0;
            byte[] buffer = new byte[64 * 1024];
            try (InputStream input = connection.getInputStream();
                 FileOutputStream output = new FileOutputStream(partFile, false)) {
                while (true) {
                    ensureNotCancelled(task);
                    if (System.nanoTime() - startedAt > DOWNLOAD_TIMEOUT_NANOS) {
                        throw new UpdateException(
                                UpdateException.Code.DOWNLOAD_TIMEOUT,
                                "安装包下载超过 30 分钟"
                        );
                    }
                    int read = input.read(buffer);
                    if (read < 0) {
                        break;
                    }
                    downloaded += read;
                    if (downloaded > manifest.getSizeBytes()
                            || downloaded > UpdatePolicy.MAX_APK_BYTES) {
                        throw new UpdateException(
                                UpdateException.Code.DOWNLOAD_TOO_LARGE,
                                "安装包实际大小超过清单或安全上限"
                        );
                    }
                    output.write(buffer, 0, read);
                    sha256.update(buffer, 0, read);
                    long now = System.nanoTime();
                    if (progressListener != null
                            && (now - lastProgressAt >= PROGRESS_INTERVAL_NANOS
                            || downloaded == manifest.getSizeBytes())) {
                        dispatchProgress(
                                task,
                                progressListener,
                                downloaded,
                                manifest.getSizeBytes()
                        );
                        lastProgressAt = now;
                    }
                }
                output.flush();
                output.getFD().sync();
            }
            if (downloaded != manifest.getSizeBytes()) {
                throw new UpdateException(
                        UpdateException.Code.DOWNLOAD_MISMATCH,
                        "安装包下载不完整"
                );
            }
            String actualSha256 = toHex(sha256.digest());
            if (!UpdatePolicy.sha256Matches(
                    manifest.getSha256(),
                    actualSha256
            )) {
                throw new UpdateException(
                        UpdateException.Code.CHECKSUM_MISMATCH,
                        "安装包 SHA-256 校验失败"
                );
            }
        } catch (UpdateException error) {
            throw error;
        } catch (NoSuchAlgorithmException impossible) {
            throw new UpdateException(
                    UpdateException.Code.CHECKSUM_MISMATCH,
                    "设备不支持 SHA-256",
                    impossible
            );
        } catch (IOException error) {
            throw new UpdateException(
                    UpdateException.Code.NETWORK,
                    "安装包下载失败",
                    error
            );
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    private HttpsURLConnection openTrustedGet(
            URI initialUri,
            String expectedPath,
            String accept
    ) throws IOException, UpdateException {
        URI current = initialUri;
        for (int redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
            requireTrustedUri(current, expectedPath);
            URL url = current.toURL();
            if (!(url.openConnection() instanceof HttpsURLConnection connection)) {
                throw new UpdateException(
                        UpdateException.Code.NETWORK,
                        "更新服务必须使用 HTTPS"
                );
            }
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(CONNECT_TIMEOUT_MS);
            connection.setReadTimeout(READ_TIMEOUT_MS);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("Accept", accept);
            connection.setRequestProperty("Cache-Control", "no-cache");
            connection.setRequestProperty("User-Agent", "TianXiaWuDi-Android-Updater");
            int status = connection.getResponseCode();
            if (status == HttpURLConnection.HTTP_OK) {
                return connection;
            }
            if (isRedirect(status) && redirect < MAX_REDIRECTS) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                if (location == null || location.trim().isEmpty()) {
                    throw new UpdateException(
                            UpdateException.Code.NETWORK,
                            "更新服务重定向无效"
                    );
                }
                current = current.resolve(location);
                continue;
            }
            connection.disconnect();
            throw new UpdateException(
                    UpdateException.Code.NETWORK,
                    "更新服务返回状态 " + status
            );
        }
        throw new UpdateException(
                UpdateException.Code.NETWORK,
                "更新服务重定向次数过多"
        );
    }

    private static void requireTrustedUri(URI uri, String expectedPath)
            throws UpdateException {
        if (uri == null
                || !"https".equalsIgnoreCase(uri.getScheme())
                || uri.getHost() == null
                || !UpdatePolicy.UPDATE_HOST.equalsIgnoreCase(uri.getHost())
                || (uri.getPort() != -1 && uri.getPort() != 443)
                || uri.getRawUserInfo() != null
                || uri.getRawQuery() != null
                || uri.getRawFragment() != null
                || !expectedPath.equals(uri.getRawPath())) {
            throw new UpdateException(
                    UpdateException.Code.NETWORK,
                    "更新请求被限制为正式域名"
            );
        }
    }

    private static boolean isRedirect(int status) {
        return status == HttpURLConnection.HTTP_MOVED_PERM
                || status == HttpURLConnection.HTTP_MOVED_TEMP
                || status == HttpURLConnection.HTTP_SEE_OTHER
                || status == 307
                || status == 308;
    }

    private byte[] readLimited(InputStream input, int maximum, Task task)
            throws IOException, UpdateException {
        ByteArrayOutputStream output = new ByteArrayOutputStream(
                Math.min(maximum, 8 * 1024)
        );
        byte[] buffer = new byte[4 * 1024];
        int total = 0;
        long startedAt = System.nanoTime();
        while (true) {
            ensureNotCancelled(task);
            if (System.nanoTime() - startedAt > MANIFEST_TIMEOUT_NANOS) {
                throw new UpdateException(
                        UpdateException.Code.NETWORK,
                        "更新清单读取超时"
                );
            }
            int read = input.read(buffer);
            if (read < 0) {
                break;
            }
            total += read;
            if (total > maximum) {
                throw new UpdateException(
                        UpdateException.Code.INVALID_MANIFEST,
                        "更新清单超过 32KB 安全上限"
                );
            }
            output.write(buffer, 0, read);
        }
        return output.toByteArray();
    }

    private void ensureStorageAvailable(long requiredBytes) throws UpdateException {
        StatFs statFs = new StatFs(appContext.getCacheDir().getAbsolutePath());
        long reserve = 16L * 1024L * 1024L;
        if (statFs.getAvailableBytes() < requiredBytes + reserve) {
            throw new UpdateException(
                    UpdateException.Code.NO_STORAGE,
                    "存储空间不足，无法安全下载更新"
            );
        }
    }

    private File getOrCreateUpdateDirectory() throws UpdateException {
        File directory = new File(appContext.getCacheDir(), UPDATE_DIRECTORY);
        if ((!directory.isDirectory() && !directory.mkdirs())
                || !directory.isDirectory()) {
            throw new UpdateException(
                    UpdateException.Code.IO,
                    "无法创建更新缓存目录"
            );
        }
        verifyPrivateUpdatePath(directory);
        return directory;
    }

    private void verifyPrivateUpdatePath(File file) throws UpdateException {
        if (file == null) {
            return;
        }
        try {
            String root = new File(appContext.getCacheDir(), UPDATE_DIRECTORY)
                    .getCanonicalPath();
            String candidate = file.getCanonicalPath();
            if (!candidate.equals(root)
                    && !candidate.startsWith(root + File.separator)) {
                throw new UpdateException(
                        UpdateException.Code.IO,
                        "更新文件不在应用私有目录"
                );
            }
        } catch (IOException error) {
            throw new UpdateException(
                    UpdateException.Code.IO,
                    "无法校验更新文件路径",
                    error
            );
        }
    }

    private void cleanupOldFilesLocked(File directory, long installedVersionCode) {
        File[] files = directory.listFiles();
        if (files == null) {
            return;
        }
        long now = System.currentTimeMillis();
        long partialCutoff = now - TimeUnit.HOURS.toMillis(1);
        long completedCutoff = now - TimeUnit.HOURS.toMillis(48);
        for (File file : files) {
            Matcher matcher = UPDATE_FILE.matcher(file.getName());
            if (!matcher.matches() || !file.isFile()) {
                continue;
            }
            long fileVersion;
            try {
                fileVersion = Long.parseLong(matcher.group(1));
            } catch (NumberFormatException ignored) {
                continue;
            }
            boolean partial = file.getName().endsWith(".part");
            boolean obsolete = fileVersion <= installedVersionCode;
            boolean stale = file.lastModified() < (
                    partial ? partialCutoff : completedCutoff
            );
            if (obsolete || stale) {
                deleteIfPresent(file);
            }
        }
    }

    private long getInstalledVersionCode() throws UpdateException {
        try {
            PackageInfo info = appContext.getPackageManager().getPackageInfo(
                    appContext.getPackageName(),
                    0
            );
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            //noinspection deprecation
            return info.versionCode;
        } catch (PackageManager.NameNotFoundException error) {
            throw new UpdateException(
                    UpdateException.Code.PACKAGE_MISMATCH,
                    "无法读取当前版本号",
                    error
            );
        }
    }

    private <T> boolean submitOrReject(
            Task task,
            Callback<T> callback,
            ThrowingRunnable runnable
    ) {
        if (closed.get()) {
            dispatchError(
                    task,
                    callback,
                    new UpdateException(
                            UpdateException.Code.CANCELLED,
                            "更新管理器已关闭"
                    )
            );
            return false;
        }
        executor.execute(() -> {
            try {
                runnable.run();
            } catch (UpdateException error) {
                dispatchError(task, callback, error);
            } catch (RuntimeException error) {
                dispatchError(
                        task,
                        callback,
                        new UpdateException(
                                UpdateException.Code.IO,
                                "更新流程发生异常",
                                error
                        )
                );
            }
        });
        return true;
    }

    private static void ensureNotCancelled(Task task) throws UpdateException {
        if (task.isCancelled() || Thread.currentThread().isInterrupted()) {
            throw new UpdateException(
                    UpdateException.Code.CANCELLED,
                    "更新操作已取消"
            );
        }
    }

    private <T> void dispatchSuccess(Task task, Callback<T> callback, T value) {
        if (callback == null || task.isCancelled()) {
            return;
        }
        mainHandler.post(() -> {
            if (!task.isCancelled() && !closed.get()) {
                callback.onSuccess(value);
            }
        });
    }

    private <T> void dispatchError(
            Task task,
            Callback<T> callback,
            UpdateException error
    ) {
        if (callback == null) {
            return;
        }
        mainHandler.post(() -> {
            if (!closed.get()) {
                callback.onError(error);
            }
        });
    }

    private void dispatchProgress(
            Task task,
            ProgressListener listener,
            long downloaded,
            long total
    ) {
        mainHandler.post(() -> {
            if (!task.isCancelled() && !closed.get()) {
                listener.onProgress(downloaded, total);
            }
        });
    }

    private static String limitedString(Object value, int maximum) {
        if (!(value instanceof String)) {
            return "";
        }
        String text = ((String) value).trim();
        return text.length() <= maximum ? text : text.substring(0, maximum);
    }

    private static String toHex(byte[] bytes) {
        char[] output = new char[bytes.length * 2];
        char[] alphabet = "0123456789abcdef".toCharArray();
        for (int index = 0; index < bytes.length; index += 1) {
            int value = bytes[index] & 0xff;
            output[index * 2] = alphabet[value >>> 4];
            output[index * 2 + 1] = alphabet[value & 0x0f];
        }
        return new String(output);
    }

    private static void deleteIfPresent(File file) {
        if (file != null && file.exists()) {
            // Cache cleanup is best effort. A failed delete is caught later when a file is opened.
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    private interface ThrowingRunnable {
        void run() throws UpdateException;
    }
}

package cc.txwd.tianxiawudi.update;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import cc.txwd.tianxiawudi.BuildConfig;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;
import java.util.Locale;

/**
 * Activity-facing facade for {@link AndroidUpdateManager}.
 *
 * <p>MainActivity or a secure native bridge can call {@link #checkAndPrompt()} without handling
 * update protocol details. Every install still requires the app's confirmation dialog and
 * Android's visible package installer.
 */
public final class AppUpdateManager implements AutoCloseable {
    public interface StatusListener {
        void onStatusChanged(JSONObject status);
    }

    private final Activity activity;
    private final AndroidUpdateManager updater;
    private final Object statusLock = new Object();

    private AndroidUpdateManager.Task activeTask;
    private AlertDialog activeDialog;
    private volatile StatusListener statusListener;
    private volatile VerifiedApk pendingApk;
    private volatile UpdateManifest availableManifest;
    private String phase = "idle";
    private String message = "尚未检查更新";
    private long downloadedBytes;
    private long totalBytes;
    private volatile boolean closed;

    public AppUpdateManager(Activity activity) {
        this.activity = activity;
        this.updater = new AndroidUpdateManager(activity);
    }

    /** Static and runtime features suitable for exposing through the trusted WebMessage bridge. */
    public JSONObject capabilities() {
        JSONObject result = new JSONObject();
        put(result, "available", true);
        put(result, "endpoint", UpdatePolicy.MANIFEST_URI.toString());
        put(result, "currentVersionCode", BuildConfig.VERSION_CODE);
        put(result, "currentVersionName", BuildConfig.VERSION_NAME);
        put(result, "maxManifestBytes", UpdatePolicy.MAX_MANIFEST_BYTES);
        put(result, "maxApkBytes", UpdatePolicy.MAX_APK_BYTES);
        put(result, "sameOriginOnly", true);
        put(result, "sha256Verification", true);
        put(result, "packageAndVersionVerification", true);
        put(result, "signingCertificateVerification", true);
        put(result, "silentInstall", false);
        put(result, "systemInstallerRequired", true);
        put(result, "installPermissionGranted", updater.canRequestPackageInstalls());
        return result;
    }

    /** Current updater state. Safe to call synchronously from a trusted bridge. */
    public JSONObject status() {
        JSONObject result = new JSONObject();
        synchronized (statusLock) {
            put(result, "phase", phase);
            put(result, "message", message);
            put(result, "downloadedBytes", downloadedBytes);
            put(result, "totalBytes", totalBytes);
            int progress = totalBytes <= 0
                    ? 0
                    : (int) Math.min(100, (downloadedBytes * 100L) / totalBytes);
            put(result, "progressPercent", progress);
            UpdateManifest manifest = pendingApk != null
                    ? pendingApk.getManifest()
                    : availableManifest;
            if (manifest != null) {
                put(result, "versionCode", manifest.getVersionCode());
                put(result, "versionName", manifest.getVersionName());
                put(result, "sizeBytes", manifest.getSizeBytes());
                put(result, "required",
                        BuildConfig.VERSION_CODE < manifest.getMinimumVersionCode());
            }
        }
        put(result, "installPermissionGranted", updater.canRequestPackageInstalls());
        return result;
    }

    public void setStatusListener(StatusListener listener) {
        statusListener = listener;
        notifyStatusChanged();
    }

    /**
     * Checks the official endpoint and owns the user-confirmation/download/installer flow.
     *
     * <p>If an APK was already verified, this resumes at permission or installer confirmation
     * rather than downloading it again.
     */
    public void checkAndPrompt() {
        activity.runOnUiThread(() -> {
            if (!isUsable()) {
                return;
            }
            if (activeTask != null) {
                Toast.makeText(activity, "更新任务正在进行", Toast.LENGTH_SHORT).show();
                return;
            }
            if (pendingApk != null) {
                promptForInstall(pendingApk);
                return;
            }
            setState("checking", "正在检查更新", 0, 0);
            activeTask = updater.checkForUpdate(
                    new AndroidUpdateManager.Callback<>() {
                        @Override
                        public void onSuccess(UpdateCheckResult result) {
                            activeTask = null;
                            if (result.getStatus()
                                    != UpdateCheckResult.Status.UPDATE_AVAILABLE) {
                                String nextPhase = result.getStatus()
                                        == UpdateCheckResult.Status.UP_TO_DATE
                                        ? "up_to_date"
                                        : "no_release";
                                setState(nextPhase, result.getMessage(), 0, 0);
                                Toast.makeText(
                                        activity,
                                        result.getMessage(),
                                        Toast.LENGTH_SHORT
                                ).show();
                                return;
                            }
                            availableManifest = result.getManifest();
                            setState(
                                    "update_available",
                                    result.getMessage(),
                                    0,
                                    availableManifest.getSizeBytes()
                            );
                            showReleasePrompt(result);
                        }

                        @Override
                        public void onError(UpdateException error) {
                            activeTask = null;
                            if (error.getCode() == UpdateException.Code.CANCELLED) {
                                setState("cancelled", "更新检查已取消", 0, 0);
                                return;
                            }
                            showError(error);
                        }
                    }
            );
        });
    }

    /**
     * Call from Activity.onResume(). It only offers to continue when the user previously opened
     * unknown-source settings for an already verified APK.
     */
    public void onHostResume() {
        activity.runOnUiThread(() -> {
            if (!isUsable() || pendingApk == null) {
                return;
            }
            String currentPhase;
            synchronized (statusLock) {
                currentPhase = phase;
            }
            if ("awaiting_install_permission".equals(currentPhase)
                    && updater.canRequestPackageInstalls()) {
                promptForInstall(pendingApk);
            }
        });
    }

    public void cancelActiveOperation() {
        activity.runOnUiThread(() -> {
            if (activeTask != null) {
                activeTask.cancel();
                activeTask = null;
            }
            dismissDialog();
            setState("cancelled", "更新操作已取消", 0, 0);
        });
    }

    @Override
    public void close() {
        activity.runOnUiThread(() -> {
            closed = true;
            if (activeTask != null) {
                activeTask.cancel();
                activeTask = null;
            }
            dismissDialog();
            updater.close();
            statusListener = null;
        });
    }

    private void showReleasePrompt(UpdateCheckResult result) {
        UpdateManifest manifest = result.getManifest();
        StringBuilder body = new StringBuilder();
        body.append("版本 ")
                .append(manifest.getVersionName())
                .append(" · ")
                .append(formatMegabytes(manifest.getSizeBytes()));
        if (result.isRequired()) {
            body.append("\n\n当前版本低于继续使用所需版本。");
        }
        List<String> notes = manifest.getReleaseNotes();
        if (!notes.isEmpty()) {
            body.append("\n\n更新内容");
            for (String note : notes) {
                body.append("\n• ").append(note);
            }
        }
        dismissDialog();
        activeDialog = new AlertDialog.Builder(activity)
                .setTitle("发现新版本")
                .setMessage(body.toString())
                .setNegativeButton("稍后", (dialog, which) ->
                        setState(
                                "update_available",
                                "已暂缓安装 " + manifest.getVersionName(),
                                0,
                                manifest.getSizeBytes()
                        ))
                .setPositiveButton("下载并安装", (dialog, which) ->
                        startDownload(manifest))
                .create();
        activeDialog.setOnDismissListener(dialog -> activeDialog = null);
        activeDialog.show();
    }

    private void startDownload(UpdateManifest manifest) {
        if (!isUsable() || activeTask != null) {
            return;
        }
        ProgressBar progressBar = new ProgressBar(
                activity,
                null,
                android.R.attr.progressBarStyleHorizontal
        );
        progressBar.setMax(100);
        TextView progressText = new TextView(activity);
        progressText.setText("准备下载…");
        progressText.setGravity(Gravity.CENTER_HORIZONTAL);
        progressText.setPadding(0, dp(12), 0, 0);

        LinearLayout content = new LinearLayout(activity);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(24), dp(8), dp(24), 0);
        content.addView(
                progressBar,
                new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        dp(8)
                )
        );
        content.addView(
                progressText,
                new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.WRAP_CONTENT
                )
        );

        dismissDialog();
        activeDialog = new AlertDialog.Builder(activity)
                .setTitle("正在安全下载")
                .setView(content)
                .setNegativeButton("取消", (dialog, which) -> {
                    if (activeTask != null) {
                        activeTask.cancel();
                        activeTask = null;
                    }
                    setState("cancelled", "下载已取消", 0, 0);
                })
                .create();
        activeDialog.setCanceledOnTouchOutside(false);
        activeDialog.setOnDismissListener(dialog -> activeDialog = null);
        activeDialog.show();

        setState("downloading", "正在下载安装包", 0, manifest.getSizeBytes());
        activeTask = updater.downloadUpdate(
                manifest,
                (downloaded, total) -> {
                    int percent = total <= 0
                            ? 0
                            : (int) Math.min(100, (downloaded * 100L) / total);
                    progressBar.setProgress(percent);
                    progressText.setText(
                            percent + "% · " + formatMegabytes(downloaded)
                                    + " / " + formatMegabytes(total)
                    );
                    setState("downloading", "正在下载安装包", downloaded, total);
                },
                new AndroidUpdateManager.Callback<>() {
                    @Override
                    public void onSuccess(VerifiedApk verifiedApk) {
                        activeTask = null;
                        pendingApk = verifiedApk;
                        dismissDialog();
                        setState(
                                "verified",
                                "安装包已通过完整性与签名校验",
                                manifest.getSizeBytes(),
                                manifest.getSizeBytes()
                        );
                        promptForInstall(verifiedApk);
                    }

                    @Override
                    public void onError(UpdateException error) {
                        activeTask = null;
                        dismissDialog();
                        if (error.getCode() == UpdateException.Code.CANCELLED) {
                            setState("cancelled", "下载已取消", 0, 0);
                            return;
                        }
                        showError(error);
                    }
                }
        );
    }

    private void promptForInstall(VerifiedApk verifiedApk) {
        dismissDialog();
        if (!updater.canRequestPackageInstalls()) {
            setState(
                    "awaiting_install_permission",
                    "等待用户授予安装权限",
                    verifiedApk.getManifest().getSizeBytes(),
                    verifiedApk.getManifest().getSizeBytes()
            );
            activeDialog = new AlertDialog.Builder(activity)
                    .setTitle("允许安装更新")
                    .setMessage(
                            "安装包已校验完成。安卓需要你在系统设置中允许“天下无敌”"
                                    + "安装未知来源应用；返回后仍会由系统安装器再次确认。"
                    )
                    .setNegativeButton("取消", null)
                    .setPositiveButton("去设置", (dialog, which) -> {
                        Intent intent = updater.createInstallPermissionIntent();
                        activity.startActivity(intent);
                    })
                    .create();
            activeDialog.setOnDismissListener(dialog -> activeDialog = null);
            activeDialog.show();
            return;
        }
        activeDialog = new AlertDialog.Builder(activity)
                .setTitle("准备安装 " + verifiedApk.getManifest().getVersionName())
                .setMessage("接下来将打开安卓系统安装器。请核对应用名称并由你确认安装。")
                .setNegativeButton("稍后", null)
                .setPositiveButton("打开系统安装器", (dialog, which) -> {
                    try {
                        updater.requestSystemInstall(verifiedApk);
                        setState(
                                "installer_opened",
                                "已打开安卓系统安装器",
                                verifiedApk.getManifest().getSizeBytes(),
                                verifiedApk.getManifest().getSizeBytes()
                        );
                    } catch (UpdateException error) {
                        showError(error);
                    }
                })
                .create();
        activeDialog.setOnDismissListener(dialog -> activeDialog = null);
        activeDialog.show();
    }

    private void showError(UpdateException error) {
        setState("error", error.getMessage(), 0, totalBytes);
        if (!isUsable()) {
            return;
        }
        dismissDialog();
        activeDialog = new AlertDialog.Builder(activity)
                .setTitle("更新未完成")
                .setMessage(error.getMessage())
                .setPositiveButton("知道了", null)
                .create();
        activeDialog.setOnDismissListener(dialog -> activeDialog = null);
        activeDialog.show();
    }

    private void setState(String nextPhase, String nextMessage, long downloaded, long total) {
        synchronized (statusLock) {
            phase = nextPhase;
            message = nextMessage;
            downloadedBytes = downloaded;
            totalBytes = total;
        }
        notifyStatusChanged();
    }

    private void notifyStatusChanged() {
        StatusListener listener = statusListener;
        if (listener == null || closed) {
            return;
        }
        activity.runOnUiThread(() -> {
            if (!closed && statusListener != null) {
                try {
                    statusListener.onStatusChanged(status());
                } catch (RuntimeException ignored) {
                    // A UI/bridge observer must not be able to break the verified update flow.
                }
            }
        });
    }

    private boolean isUsable() {
        return !closed
                && !activity.isFinishing()
                && (android.os.Build.VERSION.SDK_INT < 17 || !activity.isDestroyed());
    }

    private void dismissDialog() {
        AlertDialog dialog = activeDialog;
        activeDialog = null;
        if (dialog != null && dialog.isShowing()) {
            dialog.dismiss();
        }
    }

    private int dp(int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }

    private static String formatMegabytes(long bytes) {
        return String.format(
                Locale.CHINA,
                "%.1fMB",
                Math.max(0, bytes) / 1024d / 1024d
        );
    }

    private static void put(JSONObject object, String key, Object value) {
        try {
            object.put(key, value);
        } catch (JSONException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}

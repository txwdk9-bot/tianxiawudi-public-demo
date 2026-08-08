package cc.txwd.tianxiawudi.nativecore.bridge;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Log;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import cc.txwd.tianxiawudi.BuildConfig;
import cc.txwd.tianxiawudi.nativecore.crypto.SecureConfigException;
import cc.txwd.tianxiawudi.nativecore.crypto.SecureConfigStore;
import cc.txwd.tianxiawudi.nativecore.importer.ImportTextRecognizer;
import cc.txwd.tianxiawudi.nativecore.model.ProxyProfile;
import cc.txwd.tianxiawudi.nativecore.model.TunnelSnapshot;
import cc.txwd.tianxiawudi.nativecore.model.TunnelState;
import cc.txwd.tianxiawudi.nativecore.model.TunnelStatusStore;
import cc.txwd.tianxiawudi.nativecore.traffic.FlowSummary;
import cc.txwd.tianxiawudi.nativecore.traffic.TrafficLedger;
import cc.txwd.tianxiawudi.nativecore.traffic.TrafficTotals;
import cc.txwd.tianxiawudi.nativecore.vpn.TunnelBackend;
import cc.txwd.tianxiawudi.nativecore.vpn.TunnelBackendFactory;
import cc.txwd.tianxiawudi.nativecore.vpn.TianxiaVpnService;
import cc.txwd.tianxiawudi.nativecore.vpn.VlessRealityConfig;
import cc.txwd.tianxiawudi.nativecore.vpn.VpnController;
import cc.txwd.tianxiawudi.update.AppUpdateManager;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Origin-bound command bridge between the authenticated web dashboard and the native VPN core.
 *
 * <p>The bridge uses a transferred {@link WebMessagePort}; it never installs a global JavaScript
 * interface. The port is delivered only to the exact HTTPS application origin after a trusted
 * main-frame navigation finishes. Passwords may enter the bridge only in a short-lived staged
 * profile and are never returned to JavaScript.</p>
 */
public final class NativeProxyBridge implements AutoCloseable {
    private static final String TAG = "TianxiaNativeBridge";
    public interface VpnPermissionRequester {
        void requestVpnPermission(Intent intent);
    }

    public interface ImportImageRequester {
        boolean requestImportImage(boolean directCamera);

        void releaseImportImage(Uri source);
    }

    public interface VpnLifecycleListener {
        void onVpnStartRequested();

        void onVpnStopRequested();
    }

    private static final String STATE_PREFERENCES = "tianxia_native_session";
    private static final String STATE_OWNER = "owner_fingerprint";
    private static final int MAX_MESSAGE_CHARS = 32 * 1024;
    private static final int MAX_STAGED_PROFILES = 4;
    private static final long STAGE_TTL_MILLIS = 5 * 60_000L;
    private static final Pattern SAFE_PROVIDER_ID =
            Pattern.compile("[A-Za-z0-9._-]{1,40}");
    private static final String PROFILE_PASSWORD_FIELD = "password";

    private final Activity activity;
    private final WebView webView;
    private final Uri trustedOrigin;
    private final String trustedHost;
    private final VpnPermissionRequester permissionRequester;
    private final ImportImageRequester importImageRequester;
    private final VpnLifecycleListener vpnLifecycleListener;
    private final SecureConfigStore secureConfigStore;
    private final TunnelStatusStore statusStore;
    private final TrafficLedger trafficLedger;
    private final AppUpdateManager appUpdateManager;
    private final SharedPreferences sessionPreferences;
    private final Map<String, StagedProfile> stagedProfiles = new LinkedHashMap<>();

    private WebMessagePort nativePort;
    // Android WebView versions differ in their support for transferred message ports.  The
    // origin-restricted WebKit listener is a deliberately equivalent fallback, not a broad JS
    // interface: it accepts messages only from the trusted top-level app origin.
    private JavaScriptReplyProxy currentReplyProxy;
    private JavaScriptReplyProxy pendingImportReplyProxy;
    private String currentOwnerFingerprint;
    private String pendingPermissionProfileId = "";
    private String pendingImportImageRequestId = "";

    public NativeProxyBridge(
            Activity activity,
            WebView webView,
            String trustedOrigin,
            VpnPermissionRequester permissionRequester,
            ImportImageRequester importImageRequester,
            VpnLifecycleListener vpnLifecycleListener
    ) {
        this.activity = activity;
        this.webView = webView;
        this.trustedOrigin = Uri.parse(trustedOrigin);
        this.trustedHost = this.trustedOrigin.getHost();
        this.permissionRequester = permissionRequester;
        this.importImageRequester = importImageRequester;
        this.vpnLifecycleListener = vpnLifecycleListener;
        secureConfigStore = new SecureConfigStore(activity);
        statusStore = new TunnelStatusStore(activity);
        trafficLedger = new TrafficLedger(activity);
        appUpdateManager = new AppUpdateManager(activity);
        appUpdateManager.setStatusListener(
                status -> postEvent("update", status)
        );
        sessionPreferences =
                activity.getSharedPreferences(STATE_PREFERENCES, Context.MODE_PRIVATE);
        currentOwnerFingerprint = sessionPreferences.getString(STATE_OWNER, "");
        installOriginRestrictedListener();
    }

    private void installOriginRestrictedListener() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Log.w(TAG, "WebMessageListener unavailable; transferred-port bridge remains active");
            return;
        }
        Set<String> allowedOrigins = new HashSet<>();
        allowedOrigins.add(trustedOrigin.toString());
        WebViewCompat.addWebMessageListener(
                webView,
                "TianxiaNative",
                allowedOrigins,
                new WebViewCompat.WebMessageListener() {
                    @Override
                    public void onPostMessage(
                            WebView view,
                            WebMessageCompat message,
                            Uri sourceOrigin,
                            boolean isMainFrame,
                            JavaScriptReplyProxy replyProxy
                    ) {
                        if (!isMainFrame || sourceOrigin == null
                                || !isTrustedPage(sourceOrigin.toString())) {
                            return;
                        }
                        handleMessage(message == null ? null : message.getData(), replyProxy);
                    }
                }
        );
        Log.d(TAG, "origin-restricted WebMessageListener installed");
    }

    /**
     * Replaces any previous page port. Call only from the trusted WebView's main-frame
     * {@code onPageFinished}.
     */
    public void attachIfTrusted(String pageUrl) {
        if (!isTrustedPage(pageUrl)) {
            Log.d(TAG, "bridge skipped for untrusted page");
            closePort();
            return;
        }
        Log.d(TAG, "bridge attaching to trusted page");
        attachPort();

        // WebView's onPageFinished can happen before a React/Next page registers its message
        // listener.  Re-offer a fresh, origin-bound port once hydration has had time to finish.
        // The retry is restricted to this exact still-visible trusted page, so it cannot hand the
        // native bridge to a later navigation or an untrusted origin.
        final String expectedPageUrl = pageUrl;
        webView.postDelayed(() -> {
            String visiblePageUrl = webView.getUrl();
            if (expectedPageUrl.equals(visiblePageUrl) && isTrustedPage(visiblePageUrl)) {
                attachPort();
            }
        }, 750L);
    }

    private void attachPort() {
        closePort();
        WebMessagePort[] channel = webView.createWebMessageChannel();
        nativePort = channel[0];
        nativePort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override
            public void onMessage(WebMessagePort port, WebMessage message) {
                handleMessage(message == null ? null : message.getData());
            }
        });
        JSONObject handshake = new JSONObject();
        try {
            handshake.put("type", "tianxia-native-port");
            handshake.put("version", 1);
            webView.postWebMessage(
                    new WebMessage(handshake.toString(), new WebMessagePort[]{channel[1]}),
                    trustedOrigin
            );
            Log.d(TAG, "bridge port posted");
        } catch (JSONException | RuntimeException error) {
            Log.w(TAG, "bridge port post failed: " + error.getClass().getSimpleName());
            closePort();
            try {
                channel[1].close();
            } catch (RuntimeException ignored) {
                // The transferred page end may already be closed.
            }
        }
    }

    public void onVpnPermissionResult(boolean granted) {
        String requestedProfile = pendingPermissionProfileId;
        pendingPermissionProfileId = "";
        if (!granted) {
            postEvent("status", safeStatusWithMessage(
                    "VPN_PERMISSION_DENIED",
                    "你取消了系统 VPN 授权"
            ));
            return;
        }
        try {
            requireCurrentActiveProfile(requestedProfile);
            if (!VpnController.startPrepared(activity)) {
                postEvent("status", safeStatusWithMessage(
                        "VPN_PERMISSION_REQUIRED",
                        "系统仍未授予 VPN 权限"
                ));
            } else {
                vpnLifecycleListener.onVpnStartRequested();
                postEvent("status", readStatus());
            }
        } catch (SecureConfigException | IllegalArgumentException | JSONException error) {
            postEvent("status", safeStatusWithMessage(
                    "PROFILE_SESSION_MISMATCH",
                    "当前账号没有可连接的本地代理配置"
            ));
        }
    }

    /**
     * Bootstraps the already encrypted active profile while the hosted dashboard is unreachable.
     * The offline asset never receives credentials or a JavaScript bridge; it can only request
     * this single native action through a host-handled URI.
     */
    public String connectActiveProfileFromOffline() {
        try {
            JSONObject result = connect(null);
            return result.optBoolean("permissionRequested")
                    ? "请允许系统 VPN 权限"
                    : "正在连接已保存节点";
        } catch (SecureConfigException | JSONException | IllegalArgumentException error) {
            String message = safeError(error);
            return message.isEmpty() ? "没有可连接的本机节点" : message;
        }
    }

    /** Imports one locally decoded QR value into the encrypted owner vault, then connects it. */
    public String importAndConnectProfileFromOffline(String rawValue) {
        try {
            JSONObject payload = offlineProfilePayload(rawValue);
            JSONObject staged = stageProfile(payload);
            commitProfile(new JSONObject().put("stageId", staged.getString("stageId")));
            JSONObject result = connect(null);
            return result.optBoolean("permissionRequested")
                    ? "节点已安全保存，请允许系统 VPN 权限"
                    : "节点已安全保存，正在连接";
        } catch (Exception error) {
            String message = safeError(error);
            return message.isEmpty() ? "节点二维码暂时无法导入" : message;
        }
    }

    private JSONObject offlineProfilePayload(String rawValue) throws Exception {
        String value = credential(rawValue, 8_192).trim();
        if (value.isEmpty()) throw new IllegalArgumentException("节点二维码内容为空");
        final URI uri;
        try {
            uri = new URI(value);
        } catch (URISyntaxException error) {
            throw new IllegalArgumentException("节点链接格式不正确");
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.US);
        String protocol;
        String host;
        int port;
        String username = "";
        String password = "";
        String connectionConfig = "";
        if ("vless".equals(scheme)) {
            VlessRealityConfig parsed = VlessRealityConfig.parse(value);
            protocol = "vless";
            host = parsed.host;
            port = parsed.port;
            connectionConfig = value;
        } else if ("socks5".equals(scheme) || "socks5h".equals(scheme)
                || "http".equals(scheme) || "https".equals(scheme)) {
            protocol = scheme.startsWith("socks") ? "socks5h" : "http";
            host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.US);
            port = uri.getPort();
            String userInfo = uri.getRawUserInfo();
            if (userInfo != null) {
                int split = userInfo.indexOf(':');
                username = decodeUri(split < 0 ? userInfo : userInfo.substring(0, split));
                password = decodeUri(split < 0 ? "" : userInfo.substring(split + 1));
            }
        } else {
            throw new IllegalArgumentException("离线导入当前支持 VLESS、SOCKS5 和 HTTP 节点");
        }
        if (host.isEmpty() || port < 1 || port > 65_535) {
            throw new IllegalArgumentException("节点服务器地址或端口不正确");
        }
        String label = decodeUri(uri.getRawFragment());
        if (label.isEmpty()) label = "VPS 节点";
        return new JSONObject()
                .put("providerId", "qr_" + ownerFingerprint(value))
                .put("displayName", safeText(label, 100))
                .put("provider", "二维码导入")
                .put("protocol", protocol)
                .put("host", host)
                .put("port", port)
                .put("username", username)
                .put(PROFILE_PASSWORD_FIELD, password)
                .put("connectionConfig", connectionConfig)
                .put("countryCode", "")
                .put("routingMode", "ALL_APPS");
    }

    private static String decodeUri(String value) {
        return value == null ? "" : URLDecoder.decode(value, StandardCharsets.UTF_8);
    }

    /** Receives a user-selected or freshly captured portal image from the host activity. */
    public void onImportImageResult(Uri source) {
        String requestId = pendingImportImageRequestId;
        pendingImportImageRequestId = "";
        JavaScriptReplyProxy replyProxy = pendingImportReplyProxy;
        pendingImportReplyProxy = null;
        if (requestId.isEmpty()) return;
        if (source == null) {
            rejectWithReply(replyProxy, requestId, "你取消了图片识别");
            return;
        }
        new ImportTextRecognizer(activity).recognize(source, new ImportTextRecognizer.Callback() {
            @Override
            public void onSuccess(String text) {
                try {
                    respondWithReply(replyProxy, requestId, new JSONObject()
                            .put("source", "on_device_ocr")
                            .put("text", text));
                } catch (JSONException error) {
                    rejectWithReply(replyProxy, requestId, "图片文字识别暂时无法完成");
                } finally {
                    importImageRequester.releaseImportImage(source);
                }
            }

            @Override
            public void onFailure() {
                try {
                    rejectWithReply(replyProxy, requestId, "图片中没有识别到可用的节点文字");
                } finally {
                    importImageRequester.releaseImportImage(source);
                }
            }
        });
    }

    public void onHostResume() {
        appUpdateManager.onHostResume();
    }

    private boolean isTrustedPage(String pageUrl) {
        if (pageUrl == null || trustedHost == null) return false;
        Uri uri = Uri.parse(pageUrl);
        int port = uri.getPort();
        boolean httpsProductionOrigin = "https".equalsIgnoreCase(uri.getScheme())
                && trustedHost.equalsIgnoreCase(uri.getHost())
                && (port == -1 || port == 443);
        boolean exactDebugLoopback = BuildConfig.DEBUG
                && "http".equalsIgnoreCase(uri.getScheme())
                && "127.0.0.1".equals(uri.getHost())
                && uri.getPort() == 5173
                && "http".equalsIgnoreCase(trustedOrigin.getScheme())
                && "127.0.0.1".equals(trustedOrigin.getHost())
                && trustedOrigin.getPort() == 5173;
        return httpsProductionOrigin || exactDebugLoopback;
    }

    private void handleMessage(String data) {
        handleMessage(data, null);
    }

    private void handleMessage(String data, JavaScriptReplyProxy replyProxy) {
        if (data == null || data.length() < 2 || data.length() > MAX_MESSAGE_CHARS) {
            return;
        }
        JavaScriptReplyProxy previousReplyProxy = currentReplyProxy;
        currentReplyProxy = replyProxy;
        String id = "";
        try {
            JSONObject request = new JSONObject(data);
            id = safeText(request.optString("id"), 80);
            String command = safeText(request.optString("command"), 48);
            JSONObject payload = request.optJSONObject("payload");
            if (id.isEmpty() || command.isEmpty()) return;

            switch (command) {
                case "capabilities":
                    respond(id, capabilities());
                    break;
                case "session_changed":
                    respond(id, sessionChanged(payload));
                    break;
                case "get_status":
                    respond(id, readStatus());
                    break;
                case "get_traffic":
                    respond(id, readTraffic(payload));
                    break;
                case "stage_profile":
                    respond(id, stageProfile(payload));
                    break;
                case "commit_profile":
                    respond(id, commitProfile(payload));
                    break;
                case "discard_profile":
                    respond(id, discardProfile(payload));
                    break;
                case "activate_profile":
                    respond(id, activateProfile(payload));
                    break;
                case "delete_profile":
                    respond(id, deleteProfile(payload));
                    break;
                case "scan_import_image":
                    requestImportImage(id, payload);
                    break;
                case "apply_residential_parameters":
                    respond(id, applyResidentialParameters(payload));
                    break;
                case "connect":
                    respond(id, connect(payload));
                    break;
                case "disconnect":
                    respond(id, disconnect());
                    break;
                case "check_update":
                    appUpdateManager.checkAndPrompt();
                    respond(id, appUpdateManager.status());
                    break;
                case "get_update_status":
                    respond(id, appUpdateManager.status());
                    break;
                case "cancel_update":
                    appUpdateManager.cancelActiveOperation();
                    respond(id, appUpdateManager.status());
                    break;
                default:
                    reject(id, "不支持的原生操作");
                    break;
            }
        } catch (JSONException | IllegalArgumentException error) {
            if (!id.isEmpty()) reject(id, safeError(error));
        } catch (SecureConfigException error) {
            if (!id.isEmpty()) reject(id, "本机加密配置暂时无法使用");
        } catch (RuntimeException error) {
            if (!id.isEmpty()) reject(id, "原生功能暂时无法完成");
        } finally {
            currentReplyProxy = previousReplyProxy;
        }
    }

    private void requestImportImage(String requestId, JSONObject payload) {
        if (!pendingImportImageRequestId.isEmpty()) {
            reject(requestId, "已有一项图片识别正在进行");
            return;
        }
        pendingImportImageRequestId = requestId;
        pendingImportReplyProxy = currentReplyProxy;
        String source = safeText(payload == null ? "" : payload.optString("source"), 16);
        boolean directCamera = "camera".equalsIgnoreCase(source);
        if (!importImageRequester.requestImportImage(directCamera)) {
            pendingImportImageRequestId = "";
            rejectWithReply(pendingImportReplyProxy, requestId, "当前设备无法打开相机或相册");
            pendingImportReplyProxy = null;
        }
    }

    /**
     * Applies only the documented geo/sid/ttl tokens already present in a
     * residential username. The web page never reads the username or password;
     * the encrypted Android profile is amended in place and takes effect on the
     * next connection.
     */
    private JSONObject applyResidentialParameters(JSONObject payload)
            throws JSONException, SecureConfigException {
        if (payload == null) throw new IllegalArgumentException("住宅控制参数为空");
        String owner = safeText(payload.optString("owner"), 80).toLowerCase(Locale.US);
        if (currentOwnerFingerprint.isEmpty()
                || !currentOwnerFingerprint.equals(ownerFingerprint(owner))) {
            throw new IllegalArgumentException("当前登录账号与本机空间不一致");
        }
        String providerId = safeText(payload.optString("providerId"), 40);
        if (!SAFE_PROVIDER_ID.matcher(providerId).matches()) {
            throw new IllegalArgumentException("住宅节点编号不正确");
        }
        String profileId = profilePrefix(currentOwnerFingerprint) + providerId;
        ProxyProfile profile = secureConfigStore.loadProfile(profileId);
        if (profile == null) throw new IllegalArgumentException("请先导入并保存该住宅节点");
        String username = profile.getUsername();
        if (!hasResidentialTokens(username)) {
            throw new IllegalArgumentException("当前供应商不使用 geo / sid / ttl 参数用户名");
        }

        String countryCode = safeText(payload.optString("countryCode"), 2)
                .toUpperCase(Locale.US);
        if (!countryCode.isEmpty() && !countryCode.matches("[A-Z]{2}")) {
            throw new IllegalArgumentException("国家代码不正确");
        }
        String mode = safeText(payload.optString("mode"), 12).toLowerCase(Locale.US);
        if (!"random".equals(mode) && !"sticky".equals(mode)) {
            throw new IllegalArgumentException("轮换模式不正确");
        }
        int stickyMinutes = payload.optInt("stickyMinutes", 0);
        if (stickyMinutes < 1 || stickyMinutes > 720) {
            throw new IllegalArgumentException("粘性时长应在 1 到 720 分钟之间");
        }

        String nextUsername = username;
        nextUsername = countryCode.isEmpty()
                ? removeResidentialToken(nextUsername, "geo")
                : replaceResidentialToken(nextUsername, "geo", countryCode);
        if ("random".equals(mode)) {
            nextUsername = removeResidentialToken(nextUsername, "sid");
        } else if (!hasResidentialToken(nextUsername, "sid")) {
            String session = UUID.randomUUID().toString().replace("-", "").substring(0, 8);
            nextUsername = addResidentialToken(nextUsername, "sid", session);
        }
        nextUsername = hasResidentialToken(nextUsername, "ttl")
                ? replaceResidentialToken(nextUsername, "ttl", String.valueOf(stickyMinutes))
                : addResidentialToken(nextUsername, "ttl", String.valueOf(stickyMinutes));

        ProxyProfile next = new ProxyProfile(
                profile.getId(),
                profile.getDisplayName(),
                profile.getProvider(),
                profile.getProtocol(),
                profile.getHost(),
                profile.getPort(),
                nextUsername,
                profile.getPassword(),
                profile.getConnectionConfig(),
                countryCode,
                profile.getAppRoutingMode(),
                profile.getAllowedPackages(),
                profile.getSessionByteLimit(),
                profile.getDailyByteLimit(),
                profile.getPlanByteLimit()
        );
        secureConfigStore.saveProfile(next);
        return new JSONObject()
                .put("applied", true)
                .put("countryCode", countryCode)
                .put("mode", mode)
                .put("stickyMinutes", stickyMinutes)
                .put("reconnectRequired", true);
    }

    private static boolean hasResidentialTokens(String username) {
        return hasResidentialToken(username, "geo") || hasResidentialToken(username, "ttl");
    }

    private static boolean hasResidentialToken(String username, String name) {
        return Pattern.compile("(?i)(?:^|[-_])" + Pattern.quote(name) + "[-_][^-_]+")
                .matcher(username)
                .find();
    }

    private static String replaceResidentialToken(String username, String name, String value) {
        Pattern token = Pattern.compile("(?i)(^|[-_])" + Pattern.quote(name) + "[-_][^-_]+") ;
        java.util.regex.Matcher match = token.matcher(username);
        if (!match.find()) return addResidentialToken(username, name, value);
        String separator = match.group(1).isEmpty() ? "" : match.group(1);
        String replacement = separator + name + "-" + value;
        return match.replaceFirst(java.util.regex.Matcher.quoteReplacement(replacement));
    }

    private static String removeResidentialToken(String username, String name) {
        return username.replaceAll(
                "(?i)(^|[-_])" + Pattern.quote(name) + "[-_][^-_]+",
                ""
        );
    }

    private static String addResidentialToken(String username, String name, String value) {
        int ttlAt = username.toLowerCase(Locale.US).indexOf("-ttl-");
        String token = "-" + name + "-" + value;
        return ttlAt >= 0
                ? username.substring(0, ttlAt) + token + username.substring(ttlAt)
                : username + token;
    }

    private JSONObject capabilities() throws JSONException {
        TunnelBackend backend = TunnelBackendFactory.create();
        boolean vpnAvailable;
        boolean exactLocalBytes;
        boolean hardStopAvailable;
        boolean relayMeterAvailable;
        String backendId;
        String reason;
        try {
            vpnAvailable = backend.isAvailable();
            exactLocalBytes = vpnAvailable && backend.supportsExactTrafficAccounting();
            hardStopAvailable = vpnAvailable && backend.supportsTrafficLimits();
            relayMeterAvailable = vpnAvailable;
            backendId = safeText(backend.getBackendId(), 80);
            reason = vpnAvailable ? "" : safeText(backend.getUnavailableReason(), 180);
        } finally {
            backend.stop();
        }
        return new JSONObject()
                .put("native", true)
                .put("bridgeVersion", 1)
                .put("versionCode", BuildConfig.VERSION_CODE)
                .put("versionName", BuildConfig.VERSION_NAME)
                .put("vpnAvailable", vpnAvailable)
                .put("hardStopPolicySync", false)
                .put("backendId", backendId)
                .put("unavailableReason", reason)
                .put("exactLocalBytes", exactLocalBytes)
                .put("localTrafficAvailable", relayMeterAvailable)
                .put("hardStopAvailable", hardStopAvailable)
                .put("trafficMeterMode", exactLocalBytes
                        ? "TUN_PAYLOAD_EXACT"
                        : relayMeterAvailable
                                ? "RELAY_UID_ESTIMATED"
                                : "UNAVAILABLE")
                .put("flowObservationAvailable", relayMeterAvailable)
                .put("historicalTrafficLedgerAvailable", true)
                .put("secureProfileStorage", true)
                .put("updateCheckAvailable", true)
                .put("appRoutingAvailable", true)
                .put("supportsAppOnly", true)
                .put("supportsAllApps", true)
                .put("protocols", new JSONArray().put("http").put("socks5h").put("vless"))
                .put("update", appUpdateManager.capabilities());
    }

    private JSONObject sessionChanged(JSONObject payload) throws JSONException {
        String username = safeText(payload == null ? "" : payload.optString("username"), 80)
                .toLowerCase(Locale.US);
        String nextFingerprint = username.isEmpty() ? "" : ownerFingerprint(username);
        if (!nextFingerprint.equals(currentOwnerFingerprint)) {
            if (!"IDLE".equals(statusStore.read().getState().name())) {
                stopVpn();
            }
            pendingPermissionProfileId = "";
            stagedProfiles.clear();
            currentOwnerFingerprint = nextFingerprint;
            sessionPreferences.edit().putString(STATE_OWNER, nextFingerprint).commit();
        }
        return new JSONObject()
                .put("ownerReady", !currentOwnerFingerprint.isEmpty())
                .put("status", readStatus());
    }

    private JSONObject stageProfile(JSONObject payload)
            throws JSONException, SecureConfigException {
        if (payload == null) throw new IllegalArgumentException("代理配置为空");
        String owner = safeText(payload.optString("owner"), 80).toLowerCase(Locale.US);
        // A logged-in, origin-restricted page may omit the raw account name and use its current
        // Android-bound owner instead. This avoids copying the owner identifier into a diagnostic
        // flow while retaining the same owner boundary for normal imports.
        String ownerFingerprint = owner.isEmpty() ? currentOwnerFingerprint : ownerFingerprint(owner);
        if (currentOwnerFingerprint.isEmpty()
                || !currentOwnerFingerprint.equals(ownerFingerprint)) {
            throw new IllegalArgumentException("当前登录账号与本机空间不一致");
        }
        String providerId = safeText(payload.optString("providerId"), 40);
        if (!SAFE_PROVIDER_ID.matcher(providerId).matches()) {
            throw new IllegalArgumentException("代理项目编号不正确");
        }
        String profileId = profilePrefix(ownerFingerprint) + providerId;
        ProxyProfile existingProfile = secureConfigStore.loadProfile(profileId);
        String protocolValue = safeText(payload.optString("protocol"), 12);
        ProxyProfile.Protocol protocol;
        if ("http".equals(protocolValue)) {
            protocol = ProxyProfile.Protocol.HTTP_CONNECT;
        } else if ("socks5h".equals(protocolValue)) {
            protocol = ProxyProfile.Protocol.SOCKS5;
        } else if ("vless".equals(protocolValue)) {
            protocol = ProxyProfile.Protocol.VLESS;
        } else {
            throw new IllegalArgumentException("当前只支持 HTTP、SOCKS5 或 VLESS + Reality");
        }
        String connectionConfig = protocol == ProxyProfile.Protocol.VLESS
                ? credential(payload.optString("connectionConfig"), 4_096)
                : "";
        if (protocol == ProxyProfile.Protocol.VLESS && connectionConfig.isEmpty()) {
            throw new IllegalArgumentException("VLESS 节点缺少加密连接配置");
        }
        String routingMode;
        if (hasValue(payload, "routingMode")) {
            routingMode = safeText(payload.optString("routingMode"), 16);
        } else if (existingProfile != null
                && existingProfile.getAppRoutingMode() == ProxyProfile.AppRoutingMode.ALL_APPS) {
            routingMode = "ALL_APPS";
        } else {
            routingMode = "APP_ONLY";
        }
        ProxyProfile.AppRoutingMode appRoutingMode;
        java.util.List<String> allowedPackages;
        if ("APP_ONLY".equals(routingMode)) {
            appRoutingMode = ProxyProfile.AppRoutingMode.ALLOW_LIST;
            allowedPackages = Collections.singletonList(activity.getPackageName());
        } else if ("ALL_APPS".equals(routingMode)) {
            appRoutingMode = ProxyProfile.AppRoutingMode.ALL_APPS;
            allowedPackages = Collections.emptyList();
        } else {
            throw new IllegalArgumentException("请选择本 App 或全设备代理");
        }

        ProxyProfile profile = new ProxyProfile(
                profileId,
                safeText(payload.optString("displayName"), 100),
                safeText(payload.optString("provider"), 100),
                protocol,
                safeText(payload.optString("host"), 253).toLowerCase(Locale.US),
                payload.optInt("port", 0),
                credential(payload.optString("username"), 300),
                credential(payload.optString("password"), 500),
                connectionConfig,
                safeText(payload.optString("countryCode"), 2),
                appRoutingMode,
                allowedPackages,
                nonNegativeLong(
                        payload,
                        "sessionByteLimit",
                        existingProfile == null ? 0 : existingProfile.getSessionByteLimit()
                ),
                nonNegativeLong(
                        payload,
                        "dailyByteLimit",
                        existingProfile == null ? 0 : existingProfile.getDailyByteLimit()
                ),
                nonNegativeLong(
                        payload,
                        "planByteLimit",
                        existingProfile == null ? 0 : existingProfile.getPlanByteLimit()
                )
        );

        removeExpiredStages();
        while (stagedProfiles.size() >= MAX_STAGED_PROFILES) {
            Iterator<String> iterator = stagedProfiles.keySet().iterator();
            if (!iterator.hasNext()) break;
            iterator.next();
            iterator.remove();
        }
        String stageId = UUID.randomUUID().toString();
        stagedProfiles.put(
                stageId,
                new StagedProfile(profile, ownerFingerprint, System.currentTimeMillis())
        );
        return new JSONObject()
                .put("stageId", stageId)
                .put("expiresInSeconds", STAGE_TTL_MILLIS / 1000);
    }

    private JSONObject commitProfile(JSONObject payload)
            throws JSONException, SecureConfigException {
        String stageId = safeText(payload == null ? "" : payload.optString("stageId"), 80);
        removeExpiredStages();
        StagedProfile staged = stagedProfiles.remove(stageId);
        if (staged == null
                || currentOwnerFingerprint.isEmpty()
                || !currentOwnerFingerprint.equals(staged.ownerFingerprint)) {
            throw new IllegalArgumentException("临时代理配置已过期，请重新保存");
        }
        TunnelSnapshot snapshot = statusStore.read();
        if (!snapshot.getState().name().equals("IDLE")) {
            stopVpn();
        }
        secureConfigStore.saveProfile(staged.profile);
        secureConfigStore.setActiveProfileId(staged.profile.getId());
        return new JSONObject()
                .put("saved", true)
                .put("profile", safeProfile(staged.profile))
                .put("status", readStatus());
    }

    private JSONObject discardProfile(JSONObject payload) throws JSONException {
        String stageId = safeText(payload == null ? "" : payload.optString("stageId"), 80);
        stagedProfiles.remove(stageId);
        return new JSONObject().put("discarded", true);
    }

    private JSONObject activateProfile(JSONObject payload)
            throws JSONException, SecureConfigException {
        String profileId = safeText(payload == null ? "" : payload.optString("profileId"), 80);
        if (!profileBelongsToCurrentOwner(profileId)) {
            throw new IllegalArgumentException("当前账号不能切换这个本机节点");
        }
        if (!"IDLE".equals(statusStore.read().getState().name())) {
            stopVpn();
        }
        if (secureConfigStore.loadProfile(profileId) == null) {
            throw new IllegalArgumentException("本机节点不存在");
        }
        secureConfigStore.setActiveProfileId(profileId);
        return new JSONObject().put("activated", true).put("status", readStatus());
    }

    private JSONObject deleteProfile(JSONObject payload)
            throws JSONException, SecureConfigException {
        String profileId = safeText(payload == null ? "" : payload.optString("profileId"), 80);
        // The WebView knows only the public resource id. Resolve that id inside
        // the owner-scoped native vault, rather than exposing or reconstructing
        // the encrypted profile id in JavaScript.
        if (SAFE_PROVIDER_ID.matcher(profileId).matches()) {
            profileId = profilePrefix(currentOwnerFingerprint) + profileId;
        }
        if (!profileBelongsToCurrentOwner(profileId)) {
            throw new IllegalArgumentException("当前账号不能删除这个本机节点");
        }
        if (!"IDLE".equals(statusStore.read().getState().name())) {
            throw new IllegalArgumentException("请先断开 VPN 再删除节点");
        }
        secureConfigStore.deleteProfile(profileId);
        return new JSONObject().put("deleted", true).put("status", readStatus());
    }

    private JSONObject connect(JSONObject payload)
            throws JSONException, SecureConfigException {
        String requestedProfile =
                safeText(payload == null ? "" : payload.optString("profileId"), 80);
        ProxyProfile active = requireCurrentActiveProfile(requestedProfile);
        TunnelBackend backend = TunnelBackendFactory.create();
        try {
            if (!backend.isAvailable()) {
                throw new IllegalArgumentException(
                        safeText(backend.getUnavailableReason(), 180)
                );
            }
        } finally {
            backend.stop();
        }
        Intent permission = VpnController.permissionIntent(activity);
        if (permission != null) {
            pendingPermissionProfileId = active.getId();
            permissionRequester.requestVpnPermission(permission);
            return new JSONObject()
                    .put("permissionRequested", true)
                    .put("status", readStatus());
        }
        if (!VpnController.startPrepared(activity)) {
            throw new IllegalArgumentException("系统尚未授予 VPN 权限");
        }
        vpnLifecycleListener.onVpnStartRequested();
        return new JSONObject()
                .put("permissionRequested", false)
                .put("status", readStatus());
    }

    private JSONObject disconnect() throws JSONException {
        stopVpn();
        pendingPermissionProfileId = "";
        return new JSONObject()
                .put("disconnectRequested", true)
                .put("status", readStatus());
    }

    private void stopVpn() {
        VpnController.stop(activity);
        vpnLifecycleListener.onVpnStopRequested();
    }

    private JSONObject readStatus() throws JSONException {
        TunnelSnapshot snapshot = statusStore.read();
        if ((snapshot.getState() == TunnelState.CONNECTED
                || snapshot.getState() == TunnelState.CONNECTING
                || snapshot.getState() == TunnelState.STARTING
                || snapshot.getState() == TunnelState.PREPARING
                || snapshot.getState() == TunnelState.STOPPING)
                && !TianxiaVpnService.isTunnelActiveInProcess()) {
            snapshot = statusStore.transition(
                    TunnelState.ERROR,
                    "",
                    "上次 VPN 进程已结束，未恢复连接",
                    "STALE_TUNNEL_STATE",
                    snapshot.getTransmittedBytes(),
                    snapshot.getReceivedBytes()
            );
        }
        JSONObject result = snapshot.toJson();
        try {
            ProxyProfile active = secureConfigStore.loadActiveProfile();
            if (active != null && profileBelongsToCurrentOwner(active.getId())) {
                JSONObject safeActive = safeProfile(active);
                result.put("activeProfile", safeActive);
                result.put("profileId", active.getId());
                result.put("displayName", active.getDisplayName());
                result.put("provider", active.getProvider());
                result.put(
                        "routingMode",
                        active.getAppRoutingMode() == ProxyProfile.AppRoutingMode.ALL_APPS
                                ? "ALL_APPS"
                                : "APP_ONLY"
                );
            } else {
                result.put("activeProfile", JSONObject.NULL);
            }
        } catch (SecureConfigException ignored) {
            result.put("activeProfile", JSONObject.NULL);
            result.put("localConfigError", true);
        }
        return result;
    }

    private JSONObject readTraffic(JSONObject payload)
            throws JSONException, SecureConfigException {
        ProxyProfile active = requireCurrentActiveProfile(
                safeText(payload == null ? "" : payload.optString("profileId"), 80)
        );
        long now = System.currentTimeMillis();
        long todayStart = LocalDate.now()
                .atStartOfDay(ZoneId.systemDefault())
                .toInstant()
                .toEpochMilli();
        long from = payload == null
                ? todayStart
                : payload.optLong("fromInclusive", todayStart);
        long to = payload == null ? now : payload.optLong("toExclusive", now);
        if (from < 0 || to < from || to - from > 366L * 24 * 60 * 60_000L) {
            throw new IllegalArgumentException("本地流量查询时间范围不正确");
        }
        TrafficTotals totals =
                trafficLedger.totalsForProfileBetween(active.getId(), from, to);
        TrafficTotals lifetime = trafficLedger.totalsForProfile(active.getId());
        TunnelBackend backend = TunnelBackendFactory.create();
        boolean exact;
        boolean relayMeterAvailable;
        try {
            exact = backend.isAvailable() && backend.supportsExactTrafficAccounting();
            relayMeterAvailable = backend.isAvailable();
        } finally {
            backend.stop();
        }
        TunnelSnapshot snapshot = statusStore.read();
        boolean currentSession =
                active.getId().equals(snapshot.toJson().optString("profileId"));
        long sessionTx = currentSession ? snapshot.getTransmittedBytes() : 0;
        long sessionRx = currentSession ? snapshot.getReceivedBytes() : 0;
        JSONArray flowSummary = new JSONArray();
        for (FlowSummary flow : trafficLedger.topFlowsForProfileBetween(
                active.getId(),
                from,
                to,
                8
        )) {
            flowSummary.put(new JSONObject()
                    .put("application", flow.getApplicationLabel())
                    .put("protocol", flow.getProtocol())
                    .put("destination", flow.getDestinationAddress())
                    .put("port", flow.getDestinationPort())
                    .put("observations", flow.getObservations())
                    .put("lastObservedAt", flow.getLastObservedAt()));
        }
        boolean live = relayMeterAvailable
                && currentSession
                && snapshot.getState().name().equals("CONNECTED");
        String source = exact
                ? "LOCAL_TUN_EXACT"
                : relayMeterAvailable
                        ? "LOCAL_UID_RELAY_ESTIMATE"
                        : "LOCAL_LEDGER_NO_LIVE_METER";
        return new JSONObject()
                .put("profileId", active.getId())
                .put("fromInclusive", from)
                .put("toExclusive", to)
                .put("transmittedBytes", totals.getTransmittedBytes())
                .put("receivedBytes", totals.getReceivedBytes())
                .put("totalBytes", totals.getTotalBytes())
                .put("uploadBytes", sessionTx)
                .put("downloadBytes", sessionRx)
                .put("sessionBytes", sessionTx + sessionRx)
                .put("todayBytes", totals.getTotalBytes())
                .put("todayTxBytes", totals.getTransmittedBytes())
                .put("todayRxBytes", totals.getReceivedBytes())
                .put("planBytes", lifetime.getTotalBytes())
                .put("updatedAt", Instant.ofEpochMilli(now).toString())
                .put("exact", exact)
                .put("live", live)
                .put("source", source)
                .put("flowSummary", flowSummary)
                .put("measurement", new JSONObject()
                        .put("mode", exact
                                ? "TUN_PAYLOAD_EXACT"
                                : relayMeterAvailable
                                        ? "RELAY_UID_ESTIMATED"
                                        : "UNAVAILABLE")
                        .put("label", exact
                                ? "VPN 转发边界字节"
                                : relayMeterAvailable
                                        ? "出口隧道外层字节"
                                        : "未启用本地出口计量")
                        .put("note", exact
                                ? "按本地转发边界累计；服务商账单可能另含协议开销。"
                                : relayMeterAvailable
                                        ? "来自 VPN 核心进程的实时网络字节，含加密和协议开销；不等同于服务商扣费。"
                                        : "当前设备的原生 VPN 核心尚未启用。")
                        .put("flowNote", "流向仅记录 VPN 可观察到的应用、目标 IP、端口和连接次数，不是逐应用字节账单。"));
    }

    private ProxyProfile requireCurrentActiveProfile(String requestedProfileId)
            throws SecureConfigException {
        if (currentOwnerFingerprint.isEmpty()) {
            throw new IllegalArgumentException("请先登录并同步本机空间");
        }
        ProxyProfile active = secureConfigStore.loadActiveProfile();
        if (active == null || !profileBelongsToCurrentOwner(active.getId())) {
            throw new IllegalArgumentException("当前账号还没有本地代理配置");
        }
        if (!requestedProfileId.isEmpty()
                && !requestedProfileId.equals(active.getId())
                && !active.getId().endsWith("_" + requestedProfileId)) {
            throw new IllegalArgumentException("本地代理配置已切换");
        }
        return active;
    }

    private boolean profileBelongsToCurrentOwner(String profileId) {
        return !currentOwnerFingerprint.isEmpty()
                && profileId.startsWith(profilePrefix(currentOwnerFingerprint));
    }

    private JSONObject safeProfile(ProxyProfile profile) throws JSONException {
        String protocol;
        if (profile.getProtocol() == ProxyProfile.Protocol.SOCKS5) {
            protocol = "socks5h";
        } else if (profile.getProtocol() == ProxyProfile.Protocol.VLESS) {
            protocol = "vless";
        } else {
            protocol = "http";
        }
        String routingMode =
                profile.getAppRoutingMode() == ProxyProfile.AppRoutingMode.ALL_APPS
                        ? "ALL_APPS"
                        : "APP_ONLY";
        return new JSONObject()
                .put("id", profile.getId())
                .put("displayName", profile.getDisplayName())
                .put("provider", profile.getProvider())
                .put("protocol", protocol)
                .put("host", profile.getHost())
                .put("port", profile.getPort())
                .put(
                        "passwordConfigured",
                        !profile.getPassword().isEmpty() || !profile.getConnectionConfig().isEmpty()
                )
                .put("countryCode", profile.getCountryCode())
                .put("routingMode", routingMode)
                .put("sessionByteLimit", profile.getSessionByteLimit())
                .put("dailyByteLimit", profile.getDailyByteLimit())
                .put("planByteLimit", profile.getPlanByteLimit());
    }

    private JSONObject safeStatusWithMessage(String code, String message) {
        try {
            JSONObject result = readStatus();
            result.put("errorCode", code);
            result.put("message", message);
            return result;
        } catch (JSONException error) {
            return new JSONObject();
        }
    }

    private void respond(String id, JSONObject result) {
        respondWithReply(currentReplyProxy, id, result);
    }

    private void respondWithReply(JavaScriptReplyProxy replyProxy, String id, JSONObject result) {
        JSONObject response = new JSONObject();
        try {
            response.put("id", id);
            response.put("ok", true);
            response.put("result", result);
            post(response, replyProxy);
        } catch (JSONException ignored) {
            // All values above are JSON-compatible.
        }
    }

    private void reject(String id, String message) {
        rejectWithReply(currentReplyProxy, id, message);
    }

    private void rejectWithReply(JavaScriptReplyProxy replyProxy, String id, String message) {
        JSONObject response = new JSONObject();
        try {
            response.put("id", id);
            response.put("ok", false);
            response.put("error", safeText(message, 180));
            post(response, replyProxy);
        } catch (JSONException ignored) {
            // All values above are JSON-compatible.
        }
    }

    private void postEvent(String event, JSONObject payload) {
        JSONObject message = new JSONObject();
        try {
            message.put("event", event);
            message.put("payload", payload);
            post(message);
        } catch (JSONException ignored) {
            // All values above are JSON-compatible.
        }
    }

    private void post(JSONObject message) {
        post(message, null);
    }

    private void post(JSONObject message, JavaScriptReplyProxy replyProxy) {
        if (replyProxy != null) {
            try {
                replyProxy.postMessage(message.toString());
            } catch (RuntimeException ignored) {
                // The originating WebView frame may have navigated away.
            }
            return;
        }
        WebMessagePort port = nativePort;
        if (port == null) return;
        try {
            port.postMessage(new WebMessage(message.toString()));
        } catch (RuntimeException ignored) {
            closePort();
        }
    }

    private void removeExpiredStages() {
        long threshold = System.currentTimeMillis() - STAGE_TTL_MILLIS;
        stagedProfiles.entrySet().removeIf(entry -> entry.getValue().createdAt < threshold);
    }

    private static String ownerFingerprint(String username) {
        if (username == null || username.trim().isEmpty()) {
            throw new IllegalArgumentException("登录账号为空");
        }
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(
                    username.trim().toLowerCase(Locale.US)
                            .getBytes(StandardCharsets.UTF_8)
            );
            StringBuilder value = new StringBuilder(24);
            for (int index = 0; index < 12; index += 1) {
                value.append(String.format(Locale.US, "%02x", digest[index]));
            }
            return value.toString();
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 is unavailable", impossible);
        }
    }

    private static String profilePrefix(String ownerFingerprint) {
        return "u_" + ownerFingerprint + "_";
    }

    private static boolean hasValue(JSONObject input, String key) {
        return input.has(key) && !input.isNull(key);
    }

    private static long nonNegativeLong(JSONObject input, String key, long fallback) {
        if (!hasValue(input, key)) return fallback;
        long value = input.optLong(key, -1);
        if (value < 0) throw new IllegalArgumentException("流量上限不能为负数");
        return value;
    }

    private static String credential(String value, int maxLength) {
        String normalized = value == null ? "" : value;
        if (normalized.length() > maxLength || normalized.contains("\n")
                || normalized.contains("\r") || normalized.indexOf('\u0000') >= 0) {
            throw new IllegalArgumentException("代理账号或密码格式不正确");
        }
        return normalized;
    }

    private static String safeText(String value, int maxLength) {
        String normalized = value == null ? "" : value.trim();
        if (normalized.length() > maxLength) {
            normalized = normalized.substring(0, maxLength);
        }
        if (normalized.indexOf('\u0000') >= 0) {
            throw new IllegalArgumentException("文本中包含不支持的字符");
        }
        return normalized;
    }

    private static String safeError(Exception error) {
        String message = safeText(error.getMessage(), 180);
        return message.isEmpty() ? "输入内容不正确" : message;
    }

    private void closePort() {
        WebMessagePort port = nativePort;
        nativePort = null;
        if (port != null) {
            try {
                port.close();
            } catch (RuntimeException ignored) {
                // The renderer may already have closed the channel.
            }
        }
    }

    @Override
    public void close() {
        closePort();
        stagedProfiles.clear();
        pendingImportImageRequestId = "";
        appUpdateManager.close();
        trafficLedger.close();
    }

    private static final class StagedProfile {
        private final ProxyProfile profile;
        private final String ownerFingerprint;
        private final long createdAt;

        private StagedProfile(
                ProxyProfile profile,
                String ownerFingerprint,
                long createdAt
        ) {
            this.profile = profile;
            this.ownerFingerprint = ownerFingerprint;
            this.createdAt = createdAt;
        }
    }
}

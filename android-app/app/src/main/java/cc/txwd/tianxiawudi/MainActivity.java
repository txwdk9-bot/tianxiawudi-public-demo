package cc.txwd.tianxiawudi;

import android.annotation.SuppressLint;
import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.AccelerateDecelerateInterpolator;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.ValueCallback;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;
import androidx.webkit.ProxyConfig;
import androidx.webkit.ProxyController;
import androidx.webkit.WebViewFeature;

import cc.txwd.tianxiawudi.nativecore.bridge.NativeProxyBridge;
import cc.txwd.tianxiawudi.nativecore.importer.QrCodeRecognizer;
import cc.txwd.tianxiawudi.nativecore.vpn.LocalProxyEndpoint;
import cc.txwd.tianxiawudi.nativecore.vpn.TianxiaVpnService;

import java.io.File;
import java.io.IOException;

public final class MainActivity extends Activity {
    private static final String TAG = "TianxiaMain";
    private static final Uri APP_URI = Uri.parse(BuildConfig.APP_URL);
    private static final String APP_HOST = APP_URI.getHost();
    private static final String APP_ORIGIN = originOf(APP_URI);
    private static final String OFFLINE_URL = "file:///android_asset/offline.html";
    private static final int VPN_PERMISSION_REQUEST = 41017;
    private static final int CAMERA_PERMISSION_REQUEST = 41018;
    private static final int FILE_CHOOSER_REQUEST = 41019;
    private static final int IMPORT_IMAGE_REQUEST = 41020;
    private static final int APP_BACKGROUND = Color.rgb(34, 22, 28);

    private WebView webView;
    private WebView externalWebView;
    private ProgressBar progressBar;
    private FrameLayout launchOverlay;
    private TextView launchBrand;
    private TextView launchStatus;
    private TextView launchRetry;
    private LinearLayout inAppBrowserBar;
    private TextView inAppBrowserHost;
    private ConnectivityManager connectivityManager;
    private NativeProxyBridge nativeProxyBridge;
    private PermissionRequest pendingCameraPermission;
    private ValueCallback<Uri[]> pendingFileChooser;
    private Uri pendingImportImageUri;
    private File pendingImportImageFile;
    private Uri activeImportCaptureUri;
    private File activeImportCaptureFile;
    private boolean pendingOfflineQrImport;
    private boolean networkCallbackRegistered;
    private boolean showingOffline;
    private boolean appWebProxyEnabled;
    private boolean appWebProxyChangeInFlight;
    private boolean launchBrandFinished;
    private boolean launchHomeRequested;

    private final ConnectivityManager.NetworkCallback networkCallback =
            new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    if (isLaunchOverlayVisible()) {
                        runOnUiThread(() -> requestLaunchHome());
                    } else if (showingOffline) {
                        runOnUiThread(() -> {
                            if (TianxiaVpnService.isConnectedInProcess()) {
                                setAppWebProxy(true);
                            } else {
                                loadHome(false);
                            }
                        });
                    }
                }
            };

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        getWindow().setBackgroundDrawable(new ColorDrawable(APP_BACKGROUND));
        getWindow().setStatusBarColor(Color.rgb(42, 27, 33));
        getWindow().setNavigationBarColor(Color.rgb(28, 18, 24));

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(APP_BACKGROUND);

        webView = new WebView(this);
        webView.setBackgroundColor(APP_BACKGROUND);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
        root.addView(
                webView,
                new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                )
        );

        externalWebView = new WebView(this);
        externalWebView.setBackgroundColor(APP_BACKGROUND);
        externalWebView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        externalWebView.setVerticalScrollBarEnabled(false);
        externalWebView.setHorizontalScrollBarEnabled(false);
        externalWebView.setVisibility(View.GONE);
        FrameLayout.LayoutParams externalWebViewParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        );
        root.addView(externalWebView, externalWebViewParams);

        inAppBrowserBar = new LinearLayout(this);
        inAppBrowserBar.setOrientation(LinearLayout.HORIZONTAL);
        inAppBrowserBar.setGravity(Gravity.CENTER_VERTICAL);
        inAppBrowserBar.setPadding(dp(10), dp(6), dp(12), dp(6));
        inAppBrowserBar.setBackgroundColor(Color.rgb(92, 57, 47));
        inAppBrowserBar.setVisibility(View.GONE);

        TextView browserBack = new TextView(this);
        browserBack.setText("‹  返回应用");
        browserBack.setTextColor(Color.rgb(255, 224, 194));
        browserBack.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        browserBack.setGravity(Gravity.CENTER);
        browserBack.setPadding(dp(8), 0, dp(12), 0);
        browserBack.setOnClickListener(view -> returnToReport());
        inAppBrowserBar.addView(
                browserBack,
                new LinearLayout.LayoutParams(
                        ViewGroup.LayoutParams.WRAP_CONTENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                )
        );

        inAppBrowserHost = new TextView(this);
        inAppBrowserHost.setTextColor(Color.rgb(231, 211, 196));
        inAppBrowserHost.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        inAppBrowserHost.setSingleLine(true);
        inAppBrowserHost.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
        inAppBrowserBar.addView(
                inAppBrowserHost,
                new LinearLayout.LayoutParams(
                        0,
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        1
                )
        );

        FrameLayout.LayoutParams browserBarParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(48)
        );
        browserBarParams.gravity = Gravity.TOP;
        root.addView(inAppBrowserBar, browserBarParams);

        progressBar = new ProgressBar(
                this,
                null,
                android.R.attr.progressBarStyleHorizontal
        );
        progressBar.setMax(100);
        FrameLayout.LayoutParams progressParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                6
        );
        progressParams.gravity = Gravity.TOP;
        root.addView(progressBar, progressParams);

        createLaunchOverlay(root);
        setContentView(root);

        root.setOnApplyWindowInsetsListener((view, insets) -> {
            int statusBarHeight = insets.getSystemWindowInsetTop();
            browserBarParams.topMargin = statusBarHeight;
            inAppBrowserBar.setLayoutParams(browserBarParams);
            externalWebViewParams.topMargin = statusBarHeight + dp(48);
            externalWebView.setLayoutParams(externalWebViewParams);
            return insets;
        });

        configureWebSettings(webView, true);
        configureWebSettings(externalWebView, false);
        nativeProxyBridge = new NativeProxyBridge(
                this,
                webView,
                APP_ORIGIN,
                intent -> startActivityForResult(intent, VPN_PERMISSION_REQUEST),
                new NativeProxyBridge.ImportImageRequester() {
                    @Override
                    public boolean requestImportImage(boolean directCamera) {
                        return MainActivity.this.requestImportImage(directCamera);
                    }

                    @Override
                    public void releaseImportImage(Uri source) {
                        MainActivity.this.releaseImportImage(source);
                    }
                },
                new NativeProxyBridge.VpnLifecycleListener() {
                    @Override
                    public void onVpnStartRequested() {
                        setAppWebProxy(false);
                    }

                    @Override
                    public void onVpnStopRequested() {
                        setAppWebProxy(false);
                    }
                }
        );

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, false);
        cookieManager.setAcceptThirdPartyCookies(externalWebView, false);

        SharedPreferences appState =
                getSharedPreferences("tianxia_app_state", Context.MODE_PRIVATE);
        int cachedVersion = appState.getInt("web_cache_version", 0);
        if (cachedVersion != BuildConfig.VERSION_CODE) {
            webView.clearCache(true);
            externalWebView.clearCache(true);
            appState
                    .edit()
                    .putInt("web_cache_version", BuildConfig.VERSION_CODE)
                    .apply();
        }

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(
                        newProgress >= 100 ? android.view.View.GONE : android.view.View.VISIBLE
                );
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                Uri origin = request.getOrigin();
                String[] resources = request.getResources();
                boolean trustedOrigin =
                        origin != null
                                && isCameraTrustedAppUri(origin);
                boolean videoOnly = resources.length == 1
                        && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0]);
                if (!trustedOrigin || !videoOnly) {
                    request.deny();
                    return;
                }
                runOnUiThread(() -> {
                    if (checkSelfPermission(Manifest.permission.CAMERA)
                            == PackageManager.PERMISSION_GRANTED) {
                        request.grant(
                                new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}
                        );
                        return;
                    }
                    if (pendingCameraPermission != null) {
                        pendingCameraPermission.deny();
                    }
                    pendingCameraPermission = request;
                    requestPermissions(
                            new String[]{Manifest.permission.CAMERA},
                            CAMERA_PERMISSION_REQUEST
                    );
                });
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingCameraPermission == request) {
                    pendingCameraPermission = null;
                }
            }

            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams
            ) {
                if (pendingFileChooser != null) {
                    pendingFileChooser.onReceiveValue(null);
                }
                pendingFileChooser = filePathCallback;
                try {
                    startActivityForResult(
                            fileChooserParams.createIntent(),
                            FILE_CHOOSER_REQUEST
                    );
                    return true;
                } catch (ActivityNotFoundException error) {
                    pendingFileChooser = null;
                    filePathCallback.onReceiveValue(null);
                    return false;
                }
            }
        });

        externalWebView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(
                        newProgress >= 100 ? View.GONE : View.VISIBLE
                );
            }


            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(
                    WebView view,
                    WebResourceRequest request
            ) {
                Uri uri = request.getUrl();
                if (!request.isForMainFrame()) {
                    return !isAppUri(uri)
                            && !"https".equalsIgnoreCase(uri.getScheme());
                }
                if (
                        "tianxia".equalsIgnoreCase(uri.getScheme())
                                && "retry".equalsIgnoreCase(uri.getHost())
                ) {
                    loadHome(false);
                    return true;
                }
                if (
                        "tianxia".equalsIgnoreCase(uri.getScheme())
                                && "connect".equalsIgnoreCase(uri.getHost())
                ) {
                    String message = nativeProxyBridge.connectActiveProfileFromOffline();
                    Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show();
                    return true;
                }
                if (
                        "tianxia".equalsIgnoreCase(uri.getScheme())
                                && "import".equalsIgnoreCase(uri.getHost())
                ) {
                    pendingOfflineQrImport = true;
                    if (!requestImportImage(false)) {
                        pendingOfflineQrImport = false;
                        Toast.makeText(
                                MainActivity.this,
                                "无法打开相机或图片选择器",
                                Toast.LENGTH_SHORT
                        ).show();
                    }
                    return true;
                }
                if (
                        isAppUri(uri)
                ) {
                    return false;
                }
                if ("https".equalsIgnoreCase(uri.getScheme())) {
                    openInAppBrowser(uri);
                    return true;
                }
                if (request.hasGesture()) {
                    openExternal(uri);
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                showingOffline = OFFLINE_URL.equals(url);
                nativeProxyBridge.attachIfTrusted(url);
                CookieManager.getInstance().flush();
                if (launchHomeRequested && isAppUri(Uri.parse(url))) {
                    dismissLaunchOverlay();
                }
            }

            @Override
            public void onReceivedError(
                    WebView view,
                    WebResourceRequest request,
                    WebResourceError error
            ) {
                if (request.isForMainFrame() && !OFFLINE_URL.equals(view.getUrl())) {
                    showLaunchNetworkUnavailable();
                }
            }
        });

        externalWebView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(
                    WebView view,
                    WebResourceRequest request
            ) {
                Uri uri = request.getUrl();
                if (!request.isForMainFrame()) {
                    return !"https".equalsIgnoreCase(uri.getScheme());
                }
                if ("https".equalsIgnoreCase(uri.getScheme())) {
                    updateInAppBrowserBar(uri);
                    return false;
                }
                if (request.hasGesture()) {
                    openExternal(uri);
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                Uri uri = Uri.parse(url);
                if ("https".equalsIgnoreCase(uri.getScheme())) {
                    updateInAppBrowserBar(uri);
                }
                CookieManager.getInstance().flush();
            }

            @Override
            public void onReceivedError(
                    WebView view,
                    WebResourceRequest request,
                    WebResourceError error
            ) {
                if (request.isForMainFrame()) {
                    Toast.makeText(
                            MainActivity.this,
                            "该页面暂时无法打开，请稍后重试",
                            Toast.LENGTH_SHORT
                    ).show();
                }
            }
        });

        connectivityManager =
                (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    this::handleBack
            );
        }

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        }
        showLaunchExperience();
    }

    /**
     * Keeps the first visible screen entirely local. The hosted dashboard is deliberately not
     * asked to render until the brand animation has completed and Android reports a usable
     * network; this is a preparation surface, not a VPN connection claim.
     */
    private void createLaunchOverlay(FrameLayout root) {
        launchOverlay = new FrameLayout(this);
        launchOverlay.setBackgroundColor(Color.rgb(18, 13, 28));
        launchOverlay.setClickable(true);

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_HORIZONTAL);
        content.setPadding(dp(32), 0, dp(32), dp(40));

        TextView crest = new TextView(this);
        crest.setText("天");
        crest.setTextColor(Color.rgb(255, 229, 196));
        crest.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        crest.setGravity(Gravity.CENTER);
        crest.setBackgroundResource(android.R.drawable.btn_default);
        content.addView(crest, new LinearLayout.LayoutParams(dp(64), dp(64)));

        launchBrand = new TextView(this);
        launchBrand.setText("天下无敌");
        launchBrand.setTextColor(Color.rgb(255, 239, 220));
        launchBrand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        launchBrand.setGravity(Gravity.CENTER);
        launchBrand.setLetterSpacing(0.16f);
        LinearLayout.LayoutParams brandParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        brandParams.topMargin = dp(20);
        content.addView(launchBrand, brandParams);

        launchStatus = new TextView(this);
        launchStatus.setTextColor(Color.rgb(222, 202, 185));
        launchStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        launchStatus.setGravity(Gravity.CENTER);
        launchStatus.setLineSpacing(dp(5), 1f);
        LinearLayout.LayoutParams statusParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        statusParams.topMargin = dp(16);
        content.addView(launchStatus, statusParams);

        launchRetry = new TextView(this);
        launchRetry.setText("重新检查网络");
        launchRetry.setTextColor(Color.rgb(255, 215, 162));
        launchRetry.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        launchRetry.setGravity(Gravity.CENTER);
        launchRetry.setPadding(dp(18), dp(10), dp(18), dp(10));
        launchRetry.setVisibility(View.GONE);
        launchRetry.setOnClickListener(view -> requestLaunchHome());
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        retryParams.topMargin = dp(18);
        content.addView(launchRetry, retryParams);

        FrameLayout.LayoutParams contentParams = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        );
        contentParams.gravity = Gravity.CENTER;
        launchOverlay.addView(content, contentParams);
        root.addView(launchOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT
        ));
    }

    private void showLaunchExperience() {
        launchOverlay.setVisibility(View.VISIBLE);
        launchBrandFinished = false;
        launchHomeRequested = false;
        launchBrand.setAlpha(0f);
        launchBrand.setScaleX(0.92f);
        launchBrand.setScaleY(0.92f);
        launchStatus.setText("正在唤醒本地连接准备");
        launchRetry.setVisibility(View.GONE);
        launchBrand.animate()
                .alpha(1f)
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(520L)
                .setInterpolator(new AccelerateDecelerateInterpolator())
                .start();
        launchOverlay.postDelayed(() -> {
            launchBrandFinished = true;
            launchStatus.setText("连接准备就绪\n正在检查网络状态");
            requestLaunchHome();
        }, 720L);
    }

    private void requestLaunchHome() {
        if (!launchBrandFinished || launchHomeRequested) return;
        if (!hasUsableNetwork()) {
            showLaunchNetworkUnavailable();
            return;
        }
        showingOffline = false;
        launchHomeRequested = true;
        launchRetry.setVisibility(View.GONE);
        launchStatus.setText("连接准备就绪\n正在加载控制台");
        loadHome(false);
    }

    private void showLaunchNetworkUnavailable() {
        showingOffline = true;
        launchHomeRequested = false;
        if (launchOverlay == null) return;
        launchOverlay.setVisibility(View.VISIBLE);
        launchStatus.setText("连接准备就绪\n网络暂不可用，尚未建立连接");
        launchRetry.setVisibility(View.VISIBLE);
    }

    private void dismissLaunchOverlay() {
        launchHomeRequested = false;
        launchOverlay.animate()
                .alpha(0f)
                .setDuration(180L)
                .withEndAction(() -> {
                    launchOverlay.setVisibility(View.GONE);
                    launchOverlay.setAlpha(1f);
                })
                .start();
    }

    private boolean isLaunchOverlayVisible() {
        return launchOverlay != null && launchOverlay.getVisibility() == View.VISIBLE;
    }

    private boolean hasUsableNetwork() {
        if (connectivityManager == null) return false;
        Network activeNetwork = connectivityManager.getActiveNetwork();
        NetworkCapabilities capabilities = connectivityManager.getNetworkCapabilities(activeNetwork);
        return capabilities != null
                && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebSettings(WebView target, boolean allowOfflineAsset) {
        WebSettings settings = target.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(allowOfflineAsset);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSupportMultipleWindows(false);
        settings.setUserAgentString(
                settings.getUserAgentString()
                        + " TianXiaWuDi/"
                        + BuildConfig.VERSION_NAME
                        + " AndroidApp"
        );
    }

    private void loadHome(boolean reload) {
        showingOffline = false;
        String currentUrl = webView.getUrl();
        if (
                reload
                        && currentUrl != null
                        && isAppUri(Uri.parse(currentUrl))
        ) {
            webView.reload();
        } else {
            webView.loadUrl(BuildConfig.APP_URL);
        }
    }

    /**
     * Routes only this process's WebViews into Xray's loopback HTTP listener. Android routes all
     * other selected apps through tun0; the VPN owner itself must use this separate local hop.
     */
    private void setAppWebProxy(boolean shouldEnable) {
        if (webView == null || appWebProxyChangeInFlight) return;
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            Log.w(TAG, "WebView proxy override is unavailable");
            return;
        }
        if (shouldEnable && appWebProxyEnabled) return;
        Log.i(TAG, "WebView proxy transition requested: " + shouldEnable);
        appWebProxyChangeInFlight = true;
        Runnable applied = () -> runOnUiThread(() -> {
            appWebProxyEnabled = shouldEnable;
            appWebProxyChangeInFlight = false;
            Log.i(TAG, "WebView proxy transition applied: " + shouldEnable);
            if (shouldEnable) {
                // Give the in-memory Xray listener a short head start, then retry twice. The
                // second retry covers slower devices without making the user tap again.
                webView.postDelayed(() -> loadHome(false), 900L);
                webView.postDelayed(() -> {
                    if (showingOffline) loadHome(false);
                }, 2_200L);
            }
        });
        if (shouldEnable) {
            ProxyConfig config = new ProxyConfig.Builder()
                    .addProxyRule(LocalProxyEndpoint.proxyUrl())
                    .build();
            ProxyController.getInstance().setProxyOverride(
                    config,
                    ContextCompat.getMainExecutor(this),
                    applied
            );
        } else {
            ProxyController.getInstance().clearProxyOverride(
                    ContextCompat.getMainExecutor(this),
                    applied
            );
        }
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException error) {
            Toast.makeText(this, "没有找到可以打开此链接的应用", Toast.LENGTH_SHORT).show();
        }
    }

    private static boolean isAppUri(Uri uri) {
        if (uri == null || APP_HOST == null) return false;
        return APP_URI.getScheme() != null
                && APP_URI.getScheme().equalsIgnoreCase(uri.getScheme())
                && APP_HOST.equalsIgnoreCase(uri.getHost())
                && effectivePort(APP_URI) == effectivePort(uri);
    }

    /**
     * Release builds grant camera access only to the HTTPS production origin.
     * The separately named debug app may use the exact ADB-reversed loopback
     * origin; it is not a production network exception and cannot match any
     * arbitrary HTTP page.
     */
    private static boolean isCameraTrustedAppUri(Uri uri) {
        if (uri == null || !isAppUri(uri)) return false;
        if ("https".equalsIgnoreCase(uri.getScheme())) return true;
        return BuildConfig.DEBUG
                && "http".equalsIgnoreCase(uri.getScheme())
                && "127.0.0.1".equals(uri.getHost())
                && effectivePort(uri) == 5173;
    }

    private static int effectivePort(Uri uri) {
        if (uri.getPort() >= 0) return uri.getPort();
        if ("https".equalsIgnoreCase(uri.getScheme())) return 443;
        if ("http".equalsIgnoreCase(uri.getScheme())) return 80;
        return -1;
    }

    private static String originOf(Uri uri) {
        String scheme = uri.getScheme();
        String host = uri.getHost();
        if (scheme == null || host == null) {
            throw new IllegalStateException("APP_URL must include a scheme and host");
        }
        int port = uri.getPort();
        return port < 0
                ? scheme + "://" + host
                : scheme + "://" + host + ":" + port;
    }

    private void openInAppBrowser(Uri uri) {
        if (!"https".equalsIgnoreCase(uri.getScheme())) {
            return;
        }
        externalWebView.stopLoading();
        externalWebView.clearHistory();
        externalWebView.setVisibility(View.VISIBLE);
        updateInAppBrowserBar(uri);
        externalWebView.loadUrl(uri.toString());
    }

    private void updateInAppBrowserBar(Uri uri) {
        inAppBrowserBar.setVisibility(View.VISIBLE);
        inAppBrowserHost.setText(uri.getHost() == null ? "外部页面" : uri.getHost());
    }

    private void returnToReport() {
        externalWebView.stopLoading();
        externalWebView.setVisibility(View.GONE);
        inAppBrowserBar.setVisibility(View.GONE);
        inAppBrowserHost.setText("");
        progressBar.setVisibility(View.GONE);
    }

    private int dp(int value) {
        return Math.round(
                TypedValue.applyDimension(
                        TypedValue.COMPLEX_UNIT_DIP,
                        value,
                        getResources().getDisplayMetrics()
                )
        );
    }

    @Override
    protected void onStart() {
        super.onStart();
        TianxiaVpnService.setProcessStateListener(
                connected -> runOnUiThread(() -> setAppWebProxy(connected))
        );
        if (!networkCallbackRegistered) {
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
            networkCallbackRegistered = true;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (nativeProxyBridge != null) {
            nativeProxyBridge.onHostResume();
        }
    }

    @Override
    protected void onStop() {
        TianxiaVpnService.setProcessStateListener(null);
        if (networkCallbackRegistered) {
            connectivityManager.unregisterNetworkCallback(networkCallback);
            networkCallbackRegistered = false;
        }
        super.onStop();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    @SuppressLint("GestureBackNavigation")
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    /** Opens a private camera capture for portal OCR; gallery is retained for future explicit import. */
    private boolean requestImportImage(boolean directCamera) {
        clearPendingImportCapture();
        try {
            File importDirectory = new File(getCacheDir(), "imports");
            if (!importDirectory.exists() && !importDirectory.mkdirs()) return false;
            File captureFile = File.createTempFile("portal-", ".jpg", importDirectory);
            Uri captureUri = FileProvider.getUriForFile(
                    this,
                    getPackageName() + ".fileprovider",
                    captureFile
            );
            Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                    .putExtra(MediaStore.EXTRA_OUTPUT, captureUri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            camera.setClipData(ClipData.newRawUri("portal-capture", captureUri));
            pendingImportImageUri = captureUri;
            pendingImportImageFile = captureFile;
            if (directCamera) {
                startActivityForResult(camera, IMPORT_IMAGE_REQUEST);
            } else {
                Intent gallery = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("image/*")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(gallery, "识别节点配置页面")
                        .putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
                startActivityForResult(chooser, IMPORT_IMAGE_REQUEST);
            }
            return true;
        } catch (ActivityNotFoundException | IOException | SecurityException error) {
            clearPendingImportCapture();
            return false;
        }
    }

    private void clearPendingImportCapture() {
        if (pendingImportImageFile != null && pendingImportImageFile.exists()) {
            // This is our private cache file only; gallery-selected images are never deleted.
            pendingImportImageFile.delete();
        }
        pendingImportImageFile = null;
        pendingImportImageUri = null;
    }

    private void releaseImportImage(Uri source) {
        if (source != null
                && source.equals(activeImportCaptureUri)
                && activeImportCaptureFile != null
                && activeImportCaptureFile.exists()) {
            // The camera frame may contain credentials; remove our own cache copy
            // as soon as ML Kit has consumed it. Never touch gallery content.
            activeImportCaptureFile.delete();
        }
        activeImportCaptureUri = null;
        activeImportCaptureFile = null;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == VPN_PERMISSION_REQUEST) {
            nativeProxyBridge.onVpnPermissionResult(resultCode == RESULT_OK);
            return;
        }
        if (requestCode == FILE_CHOOSER_REQUEST) {
            ValueCallback<Uri[]> callback = pendingFileChooser;
            pendingFileChooser = null;
            if (callback != null) {
                callback.onReceiveValue(
                        WebChromeClient.FileChooserParams.parseResult(resultCode, data)
                );
            }
            return;
        }
        if (requestCode == IMPORT_IMAGE_REQUEST) {
            Uri captureUri = pendingImportImageUri;
            Uri selectedUri = resultCode == RESULT_OK
                    ? (data != null && data.getData() != null ? data.getData() : captureUri)
                    : null;
            if (data != null && data.getData() != null) {
                // An unused temporary camera destination can go away immediately.
                clearPendingImportCapture();
            } else {
                activeImportCaptureUri = captureUri;
                activeImportCaptureFile = pendingImportImageFile;
                pendingImportImageUri = null;
                pendingImportImageFile = null;
            }
            if (pendingOfflineQrImport) {
                pendingOfflineQrImport = false;
                if (selectedUri == null) {
                    releaseImportImage(captureUri);
                    Toast.makeText(this, "你取消了节点导入", Toast.LENGTH_SHORT).show();
                    return;
                }
                new QrCodeRecognizer(this).recognize(selectedUri, new QrCodeRecognizer.Callback() {
                    @Override
                    public void onSuccess(String value) {
                        String message = nativeProxyBridge.importAndConnectProfileFromOffline(value);
                        Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show();
                        releaseImportImage(selectedUri);
                    }

                    @Override
                    public void onFailure(String message) {
                        Toast.makeText(MainActivity.this, message, Toast.LENGTH_LONG).show();
                        releaseImportImage(selectedUri);
                    }
                });
            } else {
                nativeProxyBridge.onImportImageResult(selectedUri);
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            String[] permissions,
            int[] grantResults
    ) {
        if (requestCode == CAMERA_PERMISSION_REQUEST) {
            PermissionRequest request = pendingCameraPermission;
            pendingCameraPermission = null;
            if (request != null) {
                boolean granted = grantResults.length == 1
                        && grantResults[0] == PackageManager.PERMISSION_GRANTED;
                if (granted) {
                    request.grant(
                            new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE}
                    );
                } else {
                    request.deny();
                }
            }
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    private void handleBack() {
        if (externalWebView.getVisibility() == View.VISIBLE) {
            if (externalWebView.canGoBack()) {
                externalWebView.goBack();
            } else {
                returnToReport();
            }
        } else if (webView.canGoBack() && !showingOffline) {
            webView.goBack();
        } else {
            finish();
        }
    }

    @Override
    protected void onDestroy() {
        if (pendingCameraPermission != null) {
            pendingCameraPermission.deny();
            pendingCameraPermission = null;
        }
        if (pendingFileChooser != null) {
            pendingFileChooser.onReceiveValue(null);
            pendingFileChooser = null;
        }
        if (nativeProxyBridge != null) {
            nativeProxyBridge.close();
            nativeProxyBridge = null;
        }
        clearPendingImportCapture();
        releaseImportImage(activeImportCaptureUri);
        if (webView != null) {
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
        }
        if (externalWebView != null) {
            externalWebView.stopLoading();
            externalWebView.setWebChromeClient(null);
            externalWebView.setWebViewClient(null);
            externalWebView.destroy();
        }
        super.onDestroy();
    }
}

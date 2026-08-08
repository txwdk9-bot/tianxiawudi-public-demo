package cc.txwd.tianxiawudi.nativecore.vpn;

/** Shared contract for the app-owned WebView's loopback hop into the native Xray core. */
public final class LocalProxyEndpoint {
    public static final String HOST = "127.0.0.1";
    public static final int HTTP_PORT = 18_209;

    private LocalProxyEndpoint() {
    }

    public static String proxyUrl() {
        return "http://" + HOST + ":" + HTTP_PORT;
    }
}

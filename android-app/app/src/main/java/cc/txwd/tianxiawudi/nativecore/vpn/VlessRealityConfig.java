package cc.txwd.tianxiawudi.nativecore.vpn;

import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

/** Parsed and validated client-only values from a VLESS + REALITY URI. */
public final class VlessRealityConfig {
    private static final Pattern PUBLIC_KEY = Pattern.compile("[A-Za-z0-9_-]{20,200}");
    private static final Pattern SHORT_ID = Pattern.compile("(?:[0-9A-Fa-f]{2}){0,8}");
    private static final Pattern FINGERPRINT = Pattern.compile("[A-Za-z0-9._-]{1,40}");
    private static final Pattern HOST = Pattern.compile("[A-Za-z0-9.-]{1,253}");

    public final String host;
    public final int port;
    final String id;
    final String flow;
    final String serverName;
    final String fingerprint;
    final String publicKey;
    final String shortId;
    final String spiderX;

    private VlessRealityConfig(
            String host,
            int port,
            String id,
            String flow,
            String serverName,
            String fingerprint,
            String publicKey,
            String shortId,
            String spiderX
    ) {
        this.host = host;
        this.port = port;
        this.id = id;
        this.flow = flow;
        this.serverName = serverName;
        this.fingerprint = fingerprint;
        this.publicKey = publicKey;
        this.shortId = shortId;
        this.spiderX = spiderX;
    }

    public static VlessRealityConfig parse(String value) throws TunnelConfigurationException {
        if (value == null || value.length() < 20 || value.length() > 4_096) {
            throw invalid("VLESS 连接资料为空或过长");
        }
        final URI uri;
        try {
            uri = new URI(value.trim());
        } catch (URISyntaxException error) {
            throw invalid("VLESS 链接格式不正确");
        }
        if (!"vless".equalsIgnoreCase(uri.getScheme())) throw invalid("不是 VLESS 节点");
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.US);
        if (!HOST.matcher(host).matches() || host.startsWith(".") || host.endsWith(".")) {
            throw invalid("VLESS 服务器地址不正确");
        }
        int port = uri.getPort();
        if (port < 1 || port > 65_535) throw invalid("VLESS 端口不正确");
        String rawId = decode(uri.getRawUserInfo());
        try {
            rawId = UUID.fromString(rawId).toString();
        } catch (IllegalArgumentException error) {
            throw invalid("VLESS UUID 不正确");
        }
        Map<String, String> query = query(uri.getRawQuery());
        if (!"none".equalsIgnoreCase(query.getOrDefault("encryption", "none"))) {
            throw invalid("当前只接受 encryption=none 的 VLESS + Reality 节点");
        }
        if (!"reality".equalsIgnoreCase(query.get("security"))) {
            throw invalid("当前只接受 VLESS + Reality 加密节点");
        }
        String type = query.getOrDefault("type", query.getOrDefault("network", "tcp"));
        if (!"tcp".equalsIgnoreCase(type) && !"raw".equalsIgnoreCase(type)) {
            throw invalid("当前只接受 TCP / RAW 传输的 VLESS + Reality 节点");
        }
        String serverName = query.getOrDefault("sni", query.getOrDefault("serverName", ""))
                .toLowerCase(Locale.US);
        if (!HOST.matcher(serverName).matches()) throw invalid("VLESS Reality 缺少有效 SNI");
        String publicKey = query.getOrDefault(
                "pbk",
                query.getOrDefault("publicKey", query.getOrDefault("password", ""))
        );
        if (!PUBLIC_KEY.matcher(publicKey).matches()) throw invalid("VLESS Reality 公钥不正确");
        String shortId = query.getOrDefault("sid", query.getOrDefault("shortId", ""));
        if (!SHORT_ID.matcher(shortId).matches()) throw invalid("VLESS Reality shortId 不正确");
        String fingerprint = query.getOrDefault("fp", query.getOrDefault("fingerprint", "chrome"));
        if (!FINGERPRINT.matcher(fingerprint).matches()) throw invalid("VLESS Reality 指纹不正确");
        String flow = query.getOrDefault("flow", "");
        if (!flow.isEmpty() && !"xtls-rprx-vision".equals(flow)) {
            throw invalid("当前只接受 XTLS Vision 流控");
        }
        String spiderX = query.getOrDefault("spx", query.getOrDefault("spiderX", ""));
        if (spiderX.length() > 256 || spiderX.contains("\n") || spiderX.contains("\r")) {
            throw invalid("VLESS Reality spiderX 不正确");
        }
        return new VlessRealityConfig(
                host, port, rawId, flow, serverName, fingerprint, publicKey, shortId, spiderX
        );
    }

    private static Map<String, String> query(String raw) {
        Map<String, String> values = new HashMap<>();
        if (raw == null || raw.isEmpty()) return values;
        for (String part : raw.split("&")) {
            int equal = part.indexOf('=');
            String key = decode(equal < 0 ? part : part.substring(0, equal));
            if (key.isEmpty() || values.containsKey(key)) continue;
            values.put(key, decode(equal < 0 ? "" : part.substring(equal + 1)));
        }
        return values;
    }

    private static String decode(String value) {
        return value == null ? "" : URLDecoder.decode(value, StandardCharsets.UTF_8);
    }

    private static TunnelConfigurationException invalid(String message) {
        return new TunnelConfigurationException("INVALID_VLESS_REALITY_CONFIG", message);
    }
}

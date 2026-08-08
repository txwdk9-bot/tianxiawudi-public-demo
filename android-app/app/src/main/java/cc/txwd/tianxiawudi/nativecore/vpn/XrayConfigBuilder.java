package cc.txwd.tianxiawudi.nativecore.vpn;

import cc.txwd.tianxiawudi.nativecore.model.ProxyProfile;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Builds the complete Xray configuration in memory.
 *
 * <p>The returned value contains the upstream password. Callers must pass it directly to
 * libXray, must never persist or log it, and must drop their reference immediately afterward.</p>
 */
final class XrayConfigBuilder {
    static final String TUN_TAG = "tianxia-tun";
    static final String LOCAL_HTTP_TAG = "tianxia-webview-http";
    static final String PROXY_TAG = "tianxia-proxy";
    static final String BLOCK_TAG = "tianxia-block";
    static final int TUN_MTU = 1_400;

    private XrayConfigBuilder() {
    }

    static String build(ProxyProfile profile) throws TunnelConfigurationException {
        return build(profile, "");
    }

    static String build(ProxyProfile profile, String physicalInterfaceName)
            throws TunnelConfigurationException {
        try {
            JSONObject root = new JSONObject();
            root.put(
                    "log",
                    new JSONObject()
                            .put("access", "none")
                            .put("loglevel", "none")
                            .put("dnsLog", false)
            );
            root.put(
                    "inbounds",
                    new JSONArray()
                            .put(buildTunInbound())
                            .put(buildLocalHttpInbound())
            );

            JSONArray outbounds = new JSONArray();
            outbounds.put(buildProxyOutbound(profile, physicalInterfaceName));
            outbounds.put(
                    new JSONObject()
                            .put("tag", BLOCK_TAG)
                            .put("protocol", "blackhole")
                            .put("settings", new JSONObject())
            );
            root.put("outbounds", outbounds);
            root.put("routing", buildRouting(profile.getProtocol()));
            /*
             * Do not enable Xray's metrics application here. Its HTTP listener also registers
             * unauthenticated pprof handlers. Android applications share the loopback namespace,
             * so another installed app could scan the port and request heap/profile data that may
             * contain proxy credentials. Exact accounting stays disabled until libXray exposes a
             * reviewed in-process stats API without a listening socket.
             */
            return root.toString();
        } catch (JSONException error) {
            throw new TunnelConfigurationException(
                    "XRAY_CONFIG_BUILD_FAILED",
                    "无法生成内存代理配置",
                    error
            );
        }
    }

    private static JSONObject buildTunInbound() throws JSONException {
        return new JSONObject()
                .put("tag", TUN_TAG)
                .put("protocol", "tun")
                .put(
                        "settings",
                        new JSONObject()
                                .put("name", "tianxia-tun")
                                .put("mtu", TUN_MTU)
                );
    }

    /**
     * Android excludes the VPN owner's UID from its own TUN. The hosted dashboard therefore
     * enters the same in-memory Xray instance through this loopback-only HTTP CONNECT listener.
     * It exposes neither Xray metrics nor proxy credentials and exists only while the core runs.
     */
    private static JSONObject buildLocalHttpInbound() throws JSONException {
        return new JSONObject()
                .put("tag", LOCAL_HTTP_TAG)
                .put("listen", LocalProxyEndpoint.HOST)
                .put("port", LocalProxyEndpoint.HTTP_PORT)
                .put("protocol", "http")
                .put("settings", new JSONObject().put("allowTransparent", false));
    }

    private static JSONObject buildProxyOutbound(
            ProxyProfile profile,
            String physicalInterfaceName
    )
            throws JSONException, TunnelConfigurationException {
        String protocol;
        switch (profile.getProtocol()) {
            case SOCKS5:
                protocol = "socks";
                break;
            case HTTP_CONNECT:
                protocol = "http";
                break;
            case VLESS:
                return buildVlessRealityOutbound(profile, physicalInterfaceName);
            default:
                throw new TunnelConfigurationException(
                        "UNSUPPORTED_XRAY_UPSTREAM",
                        "当前原生实验核心只支持 SOCKS5 和 HTTP CONNECT"
                );
        }

        JSONObject server = new JSONObject()
                .put("address", profile.getHost())
                .put("port", profile.getPort());
        if (!profile.getUsername().isEmpty()) {
            server.put(
                    "users",
                    new JSONArray().put(
                            new JSONObject()
                                    .put("user", profile.getUsername())
                                    .put("pass", profile.getPassword())
                    )
            );
        }
        JSONObject outbound = new JSONObject()
                .put("tag", PROXY_TAG)
                .put("protocol", protocol)
                .put(
                        "settings",
                        new JSONObject().put(
                                "servers",
                                new JSONArray().put(server)
                        )
                );
        putPhysicalInterface(outbound, physicalInterfaceName);
        return outbound;
    }

    /**
     * Builds an encrypted VLESS + REALITY outbound entirely in memory. The URI is stored only
     * in Android's encrypted profile and neither its UUID nor its Reality key is logged or sent
     * back to the WebView.
     */
    private static JSONObject buildVlessRealityOutbound(
            ProxyProfile profile,
            String physicalInterfaceName
    )
            throws JSONException, TunnelConfigurationException {
        VlessRealityConfig config = VlessRealityConfig.parse(profile.getConnectionConfig());
        if (!config.host.equalsIgnoreCase(profile.getHost()) || config.port != profile.getPort()) {
            throw new TunnelConfigurationException(
                    "VLESS_PROFILE_MISMATCH",
                    "VLESS 节点地址与加密连接资料不一致"
            );
        }
        JSONObject user = new JSONObject()
                .put("id", config.id)
                .put("encryption", "none");
        if (!config.flow.isEmpty()) user.put("flow", config.flow);
        JSONObject server = new JSONObject()
                .put("address", config.host)
                .put("port", config.port)
                .put("users", new JSONArray().put(user));
        JSONObject reality = new JSONObject()
                .put("show", false)
                .put("fingerprint", config.fingerprint)
                .put("serverName", config.serverName)
                // Subscription URIs expose this value as pbk. The locked Xray build accepts
                // both legacy publicKey and the newer password field, but pbk must map to the
                // client public-key field for compatibility with the 3x-ui/v2rayNG profile.
                .put("publicKey", config.publicKey)
                .put("password", config.publicKey)
                .put("shortId", config.shortId)
                .put("spiderX", config.spiderX);
        JSONObject streamSettings = new JSONObject()
                .put("network", "tcp")
                .put("security", "reality")
                .put("realitySettings", reality);
        putPhysicalInterfaceOnStream(streamSettings, physicalInterfaceName);
        return new JSONObject()
                .put("tag", PROXY_TAG)
                .put("protocol", "vless")
                .put("settings", new JSONObject().put("vnext", new JSONArray().put(server)))
                .put(
                        "streamSettings",
                        streamSettings
                );
    }

    private static void putPhysicalInterface(
            JSONObject outbound,
            String physicalInterfaceName
    ) throws JSONException {
        if (physicalInterfaceName == null || physicalInterfaceName.isEmpty()) {
            return;
        }
        JSONObject streamSettings = new JSONObject();
        putPhysicalInterfaceOnStream(streamSettings, physicalInterfaceName);
        outbound.put("streamSettings", streamSettings);
    }

    private static void putPhysicalInterfaceOnStream(
            JSONObject streamSettings,
            String physicalInterfaceName
    ) throws JSONException {
        if (physicalInterfaceName == null || physicalInterfaceName.isEmpty()) {
            return;
        }
        streamSettings.put(
                "sockopt",
                new JSONObject().put("interface", physicalInterfaceName)
        );
    }

    private static JSONObject buildRouting(ProxyProfile.Protocol protocol)
            throws JSONException {
        JSONArray rules = new JSONArray();

        // The app-owned WebView cannot traverse its own Android VPN interface. Keep its local
        // CONNECT hop on the selected encrypted outbound instead of letting it fall back direct.
        rules.put(
                fieldRule()
                        .put("inboundTag", new JSONArray().put(LOCAL_HTTP_TAG))
                        .put("network", "tcp")
                        .put("outboundTag", PROXY_TAG)
        );

        if (protocol == ProxyProfile.Protocol.HTTP_CONNECT) {
            // HTTP CONNECT cannot carry UDP. Explicitly blackhole it instead of falling back to
            // the physical network or pretending that it is supported.
            rules.put(
                    fieldRule()
                            .put("inboundTag", new JSONArray().put(TUN_TAG))
                            .put("network", "udp")
                            .put("outboundTag", BLOCK_TAG)
            );
        }

        rules.put(
                fieldRule()
                        .put("inboundTag", new JSONArray().put(TUN_TAG))
                        .put("network", "tcp,udp")
                        .put("outboundTag", PROXY_TAG)
        );
        return new JSONObject()
                .put("domainStrategy", "AsIs")
                .put("rules", rules);
    }

    private static JSONObject fieldRule() throws JSONException {
        return new JSONObject().put("type", "field");
    }
}

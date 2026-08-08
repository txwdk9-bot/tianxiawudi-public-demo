package cc.txwd.tianxiawudi.nativecore.vpn;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.fail;

import org.junit.Test;

public final class VlessRealityConfigTest {
    private static final String VALID_URI =
            "vless://aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa@38.49.59.20:443" +
                    "?encryption=none&security=reality&type=tcp" +
                    "&sni=www.cloudflare.com&fp=chrome" +
                    "&pbk=abcdefghijklmnopqrstuvwxyzABCDEFGH_1234567890" +
                    "&sid=abcd&flow=xtls-rprx-vision&spx=%2F#test";

    @Test
    public void parsesSupportedRealityUriWithoutMutatingCredentials() throws Exception {
        VlessRealityConfig config = VlessRealityConfig.parse(VALID_URI);

        assertEquals("38.49.59.20", config.host);
        assertEquals(443, config.port);
        assertEquals("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", config.id);
        assertEquals("www.cloudflare.com", config.serverName);
        assertEquals("chrome", config.fingerprint);
        assertEquals("abcd", config.shortId);
        assertEquals("xtls-rprx-vision", config.flow);
        assertEquals("/", config.spiderX);
    }

    @Test
    public void refusesNodesWithoutRealitySecurity() throws Exception {
        try {
            VlessRealityConfig.parse(VALID_URI.replace("security=reality", "security=tls"));
            fail("non-Reality VLESS must be rejected by the native tunnel");
        } catch (TunnelConfigurationException expected) {
            assertEquals("INVALID_VLESS_REALITY_CONFIG", expected.getCode());
        }
    }
}

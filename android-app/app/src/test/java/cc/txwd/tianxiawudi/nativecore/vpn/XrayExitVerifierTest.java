package cc.txwd.tianxiawudi.nativecore.vpn;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public final class XrayExitVerifierTest {
    @Test
    public void acceptsIpLiteralsOnly() {
        assertTrue(XrayExitVerifier.isIpLiteral("203.0.113.8"));
        assertTrue(XrayExitVerifier.isIpLiteral("2001:db8::8"));
        assertFalse(XrayExitVerifier.isIpLiteral("example.com"));
        assertFalse(XrayExitVerifier.isIpLiteral("203.0.113.999"));
        assertFalse(XrayExitVerifier.isIpLiteral("203.0.113.8 extra"));
    }
}

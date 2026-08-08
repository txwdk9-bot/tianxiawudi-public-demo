package cc.txwd.tianxiawudi.nativecore.vpn;

import cc.txwd.tianxiawudi.BuildConfig;

/**
 * Single integration point for the reviewed packet backend.
 *
 * <p>Release is hard-coded fail-closed. A developer must both build a debug APK with
 * {@code -PnativeTunnelPoc=true} and use an arm64 device to call the experimental backend.
 * Compiling the POC does not make it production-ready.</p>
 */
public final class TunnelBackendFactory {
    private TunnelBackendFactory() {
    }

    public static TunnelBackend create() {
        if (!BuildConfig.NATIVE_TUNNEL_POC) {
            return new UnavailableTunnelBackend(
                    "真实代理核心已编译但尚未通过实机验收；发布版本保持关闭"
            );
        }
        if (!XrayTunnelBackend.isRuntimeSupported()) {
            return new UnavailableTunnelBackend(
                    "libXray 实验核心仅支持 arm64-v8a 设备"
            );
        }
        return new XrayTunnelBackend();
    }
}

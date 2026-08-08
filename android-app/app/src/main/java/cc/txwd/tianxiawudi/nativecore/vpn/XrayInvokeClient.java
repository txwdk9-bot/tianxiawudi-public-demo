package cc.txwd.tianxiawudi.nativecore.vpn;

import libXray.LibXray;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Narrow, non-logging wrapper around libXray's JSON Invoke API.
 */
final class XrayInvokeClient {
    private XrayInvokeClient() {
    }

    static void assertLoadable() throws TunnelConfigurationException {
        JSONObject response = invoke("xrayVersion", null, "XRAY_LIBRARY_UNAVAILABLE");
        JSONObject data = response.optJSONObject("data");
        if (data == null || data.optString("version", "").trim().isEmpty()) {
            throw new TunnelConfigurationException(
                    "XRAY_VERSION_UNAVAILABLE",
                    "无法读取代理核心版本"
            );
        }
    }

    static void startFromMemory(String configJson) throws TunnelConfigurationException {
        try {
            JSONObject payload = new JSONObject().put("configJSON", configJson);
            invoke("runXrayFromJson", payload, "XRAY_START_FAILED");
        } catch (JSONException error) {
            throw new TunnelConfigurationException(
                    "XRAY_REQUEST_BUILD_FAILED",
                    "无法启动代理核心",
                    error
            );
        }
    }

    static boolean isRunning() throws TunnelConfigurationException {
        JSONObject response = invoke("getXrayState", null, "XRAY_STATE_FAILED");
        JSONObject data = response.optJSONObject("data");
        if (data == null || !data.has("running")) {
            throw new TunnelConfigurationException(
                    "XRAY_STATE_INVALID",
                    "代理核心返回了无效状态"
            );
        }
        return data.optBoolean("running", false);
    }

    static void stopIgnoringFailure() {
        try {
            invoke("stopXray", null, "XRAY_STOP_FAILED");
        } catch (TunnelConfigurationException ignored) {
            // Shutdown remains fail-closed because the caller closes the TUN descriptor too.
        }
    }

    private static JSONObject invoke(
            String method,
            JSONObject payload,
            String errorCode
    ) throws TunnelConfigurationException {
        try {
            JSONObject request = new JSONObject()
                    .put("apiVersion", 1)
                    .put("method", method);
            if (payload != null) {
                request.put("payload", payload);
            }

            // Never log request/response strings: runXrayFromJson contains proxy credentials.
            String rawResponse = LibXray.invoke(request.toString());
            JSONObject response = new JSONObject(rawResponse);
            if (!response.optBoolean("success", false)) {
                throw new TunnelConfigurationException(
                        errorCode,
                        safeMessage(errorCode)
                );
            }
            return response;
        } catch (TunnelConfigurationException error) {
            throw error;
        } catch (JSONException | RuntimeException | LinkageError error) {
            throw new TunnelConfigurationException(
                    errorCode,
                    safeMessage(errorCode),
                    error
            );
        }
    }

    private static String safeMessage(String errorCode) {
        switch (errorCode) {
            case "XRAY_LIBRARY_UNAVAILABLE":
                return "当前设备无法加载 arm64 代理核心";
            case "XRAY_STATE_FAILED":
                return "无法读取代理核心状态";
            case "XRAY_STOP_FAILED":
                return "代理核心停止异常";
            default:
                return "代理核心拒绝了当前配置或启动失败";
        }
    }
}

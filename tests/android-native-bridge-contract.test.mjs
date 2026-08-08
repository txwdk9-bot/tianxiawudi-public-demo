import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

test("Android bridge is origin-bound and never exposes an unrestricted JavaScript interface", async () => {
  const [activity, bridge] = await Promise.all([
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/MainActivity.java",
    ),
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/bridge/NativeProxyBridge.java",
    ),
  ]);

  assert.doesNotMatch(activity, /addJavascriptInterface/);
  assert.doesNotMatch(bridge, /addJavascriptInterface/);
  assert.match(activity, /APP_URI = Uri\.parse\(BuildConfig\.APP_URL\)/);
  assert.match(activity, /APP_ORIGIN = originOf\(APP_URI\)/);
  assert.match(activity, /isAppUri\(uri\)/);
  assert.match(bridge, /webView\.createWebMessageChannel\(\)/);
  assert.match(bridge, /webView\.postWebMessage\(/);
  assert.match(bridge, /WebViewCompat\.addWebMessageListener\(/);
  assert.match(bridge, /allowedOrigins\.add\(trustedOrigin\.toString\(\)\)/);
  assert.match(bridge, /!isMainFrame \|\| sourceOrigin == null/);
  assert.match(bridge, /trustedOrigin/);
  assert.match(bridge, /"https"\.equalsIgnoreCase\(uri\.getScheme\(\)\)/);
  assert.match(bridge, /trustedHost\.equalsIgnoreCase\(uri\.getHost\(\)\)/);
  assert.match(bridge, /MAX_MESSAGE_CHARS = 32 \* 1024/);
});

test("native credentials use staged encrypted commit and never return a password", async () => {
  const bridge = await source(
    "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/bridge/NativeProxyBridge.java",
  );
  const store = await source(
    "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/crypto/SecureConfigStore.java",
  );

  assert.match(bridge, /case "stage_profile"/);
  assert.match(bridge, /case "commit_profile"/);
  assert.match(bridge, /case "discard_profile"/);
  assert.match(bridge, /STAGE_TTL_MILLIS = 5 \* 60_000L/);
  assert.match(bridge, /secureConfigStore\.saveProfile\(staged\.profile\)/);
  assert.match(bridge, /passwordConfigured/);
  assert.doesNotMatch(bridge, /\.put\("password",/);
  assert.match(store, /AndroidKeyStore/);
  assert.match(store, /AES\/GCM\/NoPadding/);
  assert.match(store, /cipher\.updateAAD/);
});

test("account switching disconnects the tunnel and profile IDs are owner-scoped", async () => {
  const bridge = await source(
    "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/bridge/NativeProxyBridge.java",
  );

  assert.match(bridge, /case "session_changed"/);
  assert.match(bridge, /ownerFingerprint\(username\)/);
  assert.match(bridge, /profilePrefix\(ownerFingerprint\) \+ providerId/);
  assert.match(bridge, /VpnController\.stop\(activity\)/);
  assert.match(bridge, /profileBelongsToCurrentOwner/);
  assert.match(bridge, /当前登录账号与本机空间不一致/);
});

test("hard-stop readiness is reported only by the gated native backend", async () => {
  const [bridge, factory, gradle] = await Promise.all([
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/bridge/NativeProxyBridge.java",
    ),
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/vpn/TunnelBackendFactory.java",
    ),
    source("android-app/app/build.gradle.kts"),
  ]);

  assert.match(bridge, /vpnAvailable = backend\.isAvailable\(\)/);
  assert.match(bridge, /\.put\("hardStopPolicySync", false\)/);
  assert.match(factory, /BuildConfig\.NATIVE_TUNNEL_POC/);
  assert.match(gradle, /nativeTunnelPocEnabled/);
  assert.match(gradle, /nativeTunnelReleaseEnabled/);
  assert.match(gradle, /nativeTunnelReleaseEnabled\.toString\(\)/);
});

test("Xray POC does not expose metrics or pprof through Android shared loopback", async () => {
  const [builder, backend, bridge, sampler, ledger] = await Promise.all([
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/vpn/XrayConfigBuilder.java",
    ),
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/vpn/XrayTunnelBackend.java",
    ),
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/bridge/NativeProxyBridge.java",
    ),
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/vpn/UidTrafficSampler.java",
    ),
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/traffic/TrafficLedger.java",
    ),
  ]);

  assert.doesNotMatch(builder, /root\.put\(\s*"metrics"/);
  assert.doesNotMatch(backend, /XrayMetricsReader|metricsPort|reserveLoopbackPort/);
  assert.match(bridge, /\.put\("exactLocalBytes", exactLocalBytes\)/);
  assert.match(bridge, /\.put\("hardStopAvailable", hardStopAvailable\)/);
  assert.match(bridge, /"RELAY_UID_ESTIMATED"/);
  assert.match(sampler, /TrafficStats\.getUidTxBytes/);
  assert.match(sampler, /TrafficStats\.getUidRxBytes/);
  assert.match(ledger, /CREATE TABLE IF NOT EXISTS flow_observations/);
  assert.match(ledger, /topFlowsForProfileBetween/);
});

test("native profile policy is read back and cannot be cleared by an incomplete save", async () => {
  const [bridge, webBridge, widget] = await Promise.all([
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/bridge/NativeProxyBridge.java",
    ),
    source("app/native-proxy-bridge.ts"),
    source("app/native-proxy-widget.tsx"),
  ]);

  assert.match(bridge, /ProxyProfile existingProfile = secureConfigStore\.loadProfile/);
  assert.match(bridge, /existingProfile\.getSessionByteLimit\(\)/);
  assert.match(bridge, /existingProfile\.getDailyByteLimit\(\)/);
  assert.match(bridge, /existingProfile\.getPlanByteLimit\(\)/);
  assert.match(webBridge, /activeProfile: NativeActiveProfile \| null/);
  assert.match(webBridge, /normalizeNativeProxyStatus/);
  assert.match(widget, /nativeProfile\?\.routingMode \|\| "APP_ONLY"/);
  assert.match(widget, /setLocalPolicyReady\(true\)/);
  assert.match(widget, /暂时禁止保存/);
});

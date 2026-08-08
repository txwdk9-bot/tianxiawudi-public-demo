import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

test("Android 1.4.4 release is versioned, signed, and keeps an explicit native release gate", async () => {
  const gradle = await source("android-app/app/build.gradle.kts");

  assert.match(gradle, /versionCode = 12/);
  assert.match(gradle, /versionName = "1\.4\.4"/);
  assert.match(gradle, /\?app=1\.4\.4/);
  assert.match(gradle, /http:\/\/127\.0\.0\.1:5173\/\?app=1\.4\.0-debug/);
  assert.match(gradle, /applicationIdSuffix = "\.debug"/);
  assert.match(gradle, /https:\/\/proxy\.txwd\.cc\.cd\/\?app=1\.4\.4/);
  assert.match(gradle, /releaseSigningConfigured/);
  assert.match(gradle, /releasePackagingRequested/);
  assert.match(gradle, /throw GradleException/);
  assert.match(
    gradle,
    /nativeTunnelReleaseEnabled\.toString\(\)/,
  );
  assert.match(gradle, /abiFilters \+= "arm64-v8a"/);
  assert.match(gradle, /assets\.srcDir\(rootProject\.file\("third_party"\)\)/);
});

test("formal app can bootstrap a locally decoded QR while the dashboard is unreachable", async () => {
  const [gradle, offline, activity, recognizer] = await Promise.all([
    source("android-app/app/build.gradle.kts"),
    source("android-app/app/src/main/assets/offline.html"),
    source("android-app/app/src/main/java/cc/txwd/tianxiawudi/MainActivity.java"),
    source(
      "android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/importer/QrCodeRecognizer.java",
    ),
  ]);

  assert.match(gradle, /com\.google\.zxing:core:3\.5\.3/);
  assert.match(offline, /tianxia:\/\/import/);
  assert.match(activity, /importAndConnectProfileFromOffline/);
  assert.match(recognizer, /GenericMultipleBarcodeReader/);
  assert.match(recognizer, /没有识别到可导入的节点二维码/);
  assert.doesNotMatch(recognizer, /Log\.|System\.out|println/);
});

test("phone development permits loopback only in the separate debug app", async () => {
  const [mainManifest, debugManifest, releaseNetwork, debugNetwork] =
    await Promise.all([
      source("android-app/app/src/main/AndroidManifest.xml"),
      source("android-app/app/src/debug/AndroidManifest.xml"),
      source("android-app/app/src/main/res/xml/network_security_config.xml"),
      source("android-app/app/src/debug/res/xml/network_security_config.xml"),
    ]);

  assert.match(mainManifest, /android:usesCleartextTraffic="false"/);
  assert.match(debugManifest, /android:usesCleartextTraffic="true"/);
  assert.match(releaseNetwork, /base-config cleartextTrafficPermitted="false"/);
  assert.doesNotMatch(releaseNetwork, /127\.0\.0\.1|localhost/);
  assert.match(debugNetwork, /base-config cleartextTrafficPermitted="false"/);
  assert.match(debugNetwork, /domain-config cleartextTrafficPermitted="true"/);
  assert.match(debugNetwork, />127\.0\.0\.1</);
  assert.match(debugNetwork, />localhost</);
});

test("Android update FileProvider exposes only verified private-cache APKs", async () => {
  const [manifest, filePaths] = await Promise.all([
    source("android-app/app/src/main/AndroidManifest.xml"),
    source("android-app/app/src/main/res/xml/update_file_paths.xml"),
  ]);

  assert.match(manifest, /android:name="androidx\.core\.content\.FileProvider"/);
  assert.match(manifest, /android:authorities="\$\{applicationId\}\.fileprovider"/);
  assert.match(manifest, /android:exported="false"/);
  assert.match(manifest, /android:grantUriPermissions="true"/);
  assert.match(manifest, /android:resource="@xml\/update_file_paths"/);
  assert.match(filePaths, /<cache-path/);
  assert.match(filePaths, /path="updates\/"/);
  assert.doesNotMatch(filePaths, /root-path|external-path|external-cache-path/);
});

test("locked native-core license and source metadata are retained", async () => {
  const [lock, libXrayLicense, xrayLicense] = await Promise.all([
    source("android-app/third_party/libxray/BUILD_LOCK.md"),
    source("android-app/third_party/libxray/LICENSE"),
    source("android-app/third_party/libxray/XRAY_CORE_LICENSE"),
  ]);

  assert.match(lock, /AAR SHA-256/);
  assert.match(lock, /arm64-v8a/);
  assert.match(lock, /libXray commit/);
  assert.match(lock, /Xray-core source commit/);
  assert.match(libXrayLicense, /MIT License/);
  assert.match(xrayLicense, /Mozilla Public License/);
});

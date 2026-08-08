import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

test("imports proxy QR codes locally and limits camera access to the trusted app origin", async () => {
  const [widget, activity, manifest, styles, dashboardStyles] =
    await Promise.all([
      source("app/native-proxy-widget.tsx"),
      source(
        "android-app/app/src/main/java/cc/txwd/tianxiawudi/MainActivity.java",
      ),
      source("android-app/app/src/main/AndroidManifest.xml"),
      source("app/control-center.css"),
      source("app/globals.css"),
    ]);

  assert.match(widget, /import QrScanner from "qr-scanner"/);
  assert.match(widget, /function parseProxyQr/);
  assert.match(widget, /SOCKS5/);
  assert.match(widget, /HTTP/);
  assert.match(widget, /二维码只在手机本机识别，不上传图片/);
  assert.match(widget, /preferredCamera: "environment"/);
  assert.match(widget, /QrScanner\.scanImage/);
  assert.match(widget, /type="file"/);
  assert.match(widget, /当前安全核心只支持 HTTP 与 SOCKS5/);
  assert.match(widget, /setQrReady\(true\)/);
  assert.match(widget, /saveProfile\(true\)/);
  assert.match(widget, /导入并连接/);
  assert.match(widget, /没有伪装成已连接/);

  assert.match(manifest, /android\.permission\.CAMERA/);
  assert.match(activity, /CAMERA_PERMISSION_REQUEST/);
  assert.match(activity, /PermissionRequest\.RESOURCE_VIDEO_CAPTURE/);
  assert.match(activity, /isCameraTrustedAppUri\(origin\)/);
  assert.match(activity, /"https"\.equalsIgnoreCase\(uri\.getScheme\(\)\)/);
  assert.match(activity, /BuildConfig\.DEBUG/);
  assert.match(activity, /isCameraTrustedAppUri\(origin\)/);
  assert.match(activity, /request\.deny\(\)/);
  assert.match(activity, /onShowFileChooser/);
  assert.match(activity, /FileChooserParams\.parseResult/);

  assert.match(styles, /\.native-qr-import/);
  assert.match(styles, /\.native-qr-camera/);
  assert.match(dashboardStyles, /true overview modes/);
  assert.match(
    dashboardStyles,
    /\[data-route-view="grid"\] \.route-card-details/,
  );
  assert.match(
    dashboardStyles,
    /\[data-route-view="sidebar"\] \.route-card-details/,
  );
  assert.match(
    dashboardStyles,
    /\[data-route-view="grid"\] \.card-collection\.is-expanded \{[\s\S]*?grid-template-columns: repeat\(2,/,
  );
});

test("keeps imports encrypted at rest and exports a node only through an authenticated explicit action", async () => {
  const [dashboard, sheet, parser, route, workbench, schema, resources, migration] =
    await Promise.all([
      source("app/dashboard-client.tsx"),
      source("app/node-import-sheet.tsx"),
      source("app/connection-import.ts"),
      source("app/api/connection-import/route.ts"),
      source("app/connection-profile-workbench.tsx"),
      source("db/schema.ts"),
      source("app/api/resources/route.ts"),
      source("drizzle/0009_tender_import_vault.sql"),
    ]);

  assert.match(dashboard, /导入节点/);
  assert.match(dashboard, /NodeImportSheet/);
  assert.match(sheet, /二维码和图片只在当前设备识别/);
  assert.match(sheet, /粘贴识别/);
  assert.match(sheet, /storeNativeProfile/);
  assert.match(sheet, /stage_profile/);
  assert.match(sheet, /不会伪装成已连接/);
  assert.match(parser, /HTTP、SOCKS5、SSH、WireGuard、OpenVPN、VLESS、VMess、Trojan、SS\/SSR、Hysteria、TUIC、AnyTLS、ShadowTLS、Naive、Snell、Juicity、Mieru/);
  assert.match(parser, /parseWireGuard/);
  assert.match(parser, /parseOpenVpn/);
  assert.match(parser, /decodeVmessPayload/);
  assert.match(parser, /parsePortalText/);
  assert.match(parser, /parseCompactProxy/);
  assert.match(parser, /parseCurlProxy/);
  assert.match(parser, /parseSubscriptionEnvelope/);
  assert.match(parser, /Quantumult X/);
  assert.match(route, /readJsonBody<ImportInput>\(request, 32 \* 1024\)/);
  assert.match(route, /sameOriginMutation/);
  assert.match(route, /const payloadEncrypted = await encryptSecret\(raw\)/);
  assert.match(route, /payloadEncrypted,/);
  assert.match(route, /metadata-only response/);
  assert.match(route, /action === "export"/);
  assert.match(route, /eq\(connectionImports\.ownerId, user\.id\)/);
  assert.match(route, /const raw = await decryptSecret\(row\.payloadEncrypted\)/);
  assert.match(workbench, /分享节点/);
  assert.match(workbench, /显示二维码/);
  assert.match(workbench, /复制 JSON/);
  assert.match(workbench, /删除节点/);
  assert.match(schema, /connection_imports/);
  assert.match(resources, /delete\(connectionImports\)/);
  assert.match(migration, /CREATE TABLE `connection_imports`/);
});

test("recognizes provider portal photos on-device and destroys private camera frames", async () => {
  const [sheet, parser, bridge, activity, recognizer, gradle, paths] = await Promise.all([
    source("app/node-import-sheet.tsx"),
    source("app/connection-import.ts"),
    source("android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/bridge/NativeProxyBridge.java"),
    source("android-app/app/src/main/java/cc/txwd/tianxiawudi/MainActivity.java"),
    source("android-app/app/src/main/java/cc/txwd/tianxiawudi/nativecore/importer/ImportTextRecognizer.java"),
    source("android-app/app/build.gradle.kts"),
    source("android-app/app/src/main/res/xml/update_file_paths.xml"),
  ]);

  assert.match(sheet, /scanPortalImage/);
  assert.match(sheet, /scan_import_image/);
  assert.match(sheet, /扫描导入/);
  assert.match(sheet, /拍配置页面/);
  assert.match(sheet, /source: "camera"/);
  assert.match(sheet, /手机本机识别页面文字/);
  assert.match(bridge, /case "scan_import_image"/);
  assert.match(bridge, /requestImportImage\(directCamera\)/);
  assert.match(bridge, /ImportTextRecognizer/);
  assert.match(bridge, /releaseImportImage/);
  assert.match(activity, /IMPORT_IMAGE_REQUEST/);
  assert.match(activity, /requestImportImage\(boolean directCamera\)/);
  assert.match(activity, /if \(directCamera\)/);
  assert.match(activity, /MediaStore\.ACTION_IMAGE_CAPTURE/);
  assert.match(activity, /Intent\.ACTION_OPEN_DOCUMENT/);
  assert.match(activity, /isCameraTrustedAppUri/);
  assert.match(recognizer, /InputImage\.fromFilePath/);
  assert.match(recognizer, /TextRecognition\.getClient/);
  assert.match(recognizer, /MAX_TEXT_CHARS = 24 \* 1024/);
  assert.match(gradle, /com\.google\.mlkit:text-recognition:16\.0\.1/);
  assert.match(gradle, /com\.google\.mlkit:text-recognition-chinese:16\.0\.1/);
  assert.match(paths, /portal_imports/);
  assert.match(parser, /parseOcrWrappedProxy/);
  assert.match(parser, /parseLooseGeneratedProxy/);
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

test("Android release manifest is validated before an APK URL is exposed", async () => {
  const route = await source("app/api/android-update/route.ts");

  assert.match(route, /function safeManifest/);
  assert.match(route, /Number\.isSafeInteger\(versionCode\)/);
  assert.match(route, /versionCode < 1/);
  assert.match(route, /minimumVersionCode > versionCode/);
  assert.match(route, /\/\^\[a-f0-9\]\{64\}\$\/i\.test\(sha256\)/);
  assert.match(route, /sizeBytes > 500 \* 1024 \* 1024/);
  assert.match(route, /Number\.isNaN\(new Date\(publishedAt\)\.getTime\(\)\)/);
  assert.match(route, /\.slice\(0, 12\)/);
  assert.match(route, /object\.size > 32 \* 1024/);
  assert.match(route, /apk\.size !== manifest\.sizeBytes/);
  assert.match(route, /apkUrl: `\/api\/android-apk\/\$\{manifest\.versionCode\}`/);
  assert.match(route, /"Cache-Control": "no-store, max-age=0"/);
  assert.match(route, /"X-Content-Type-Options": "nosniff"/);
});

test("APK download only accepts bounded single byte ranges and returns resumable headers", async () => {
  const route = await source("app/api/android-apk/[version]/route.ts");

  assert.match(route, /\/\^\[1-9\]\\d\{0,8\}\$\/\.test\(version\)/);
  assert.match(route, /application\/vnd\.android\.package-archive/);
  assert.match(route, /Cross-Origin-Resource-Policy", "same-origin"/);
  assert.match(route, /Accept-Ranges", "bytes"/);
  assert.match(route, /range\.length > 80/);
  assert.match(route, /\/\^bytes=\(\\d\+\)-\(\\d\*\)\$\//);
  assert.match(route, /start >= object\.size/);
  assert.match(route, /"Content-Range": `bytes \*\/\$\{object\.size\}`/);
  assert.match(route, /range: \{ offset: start, length: end - start \+ 1 \}/);
  assert.match(route, /headers\.set\("Content-Range", `bytes \$\{start\}-\$\{end\}\/\$\{object\.size\}`\)/);
  assert.match(route, /status: 206/);
  assert.match(route, /status: 416/);
});

import { env } from "cloudflare:workers";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

type ReleaseManifest = {
  versionCode: number;
  versionName: string;
  minimumVersionCode: number;
  sha256: string;
  sizeBytes: number;
  publishedAt: string;
  releaseNotes: string[];
};

function safeManifest(value: unknown): ReleaseManifest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const versionCode = input.versionCode;
  const versionName = input.versionName;
  const minimumVersionCode = input.minimumVersionCode;
  const sha256 = input.sha256;
  const sizeBytes = input.sizeBytes;
  const publishedAt = input.publishedAt;
  const releaseNotes = input.releaseNotes;
  if (
    typeof versionCode !== "number" ||
    !Number.isSafeInteger(versionCode) ||
    versionCode < 1 ||
    versionCode > 999_999_999 ||
    typeof versionName !== "string" ||
    !/^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i.test(versionName) ||
    typeof minimumVersionCode !== "number" ||
    !Number.isSafeInteger(minimumVersionCode) ||
    minimumVersionCode < 1 ||
    minimumVersionCode > versionCode ||
    typeof sha256 !== "string" ||
    !/^[a-f0-9]{64}$/i.test(sha256) ||
    typeof sizeBytes !== "number" ||
    !Number.isSafeInteger(sizeBytes) ||
    sizeBytes < 1 ||
    sizeBytes > 500 * 1024 * 1024 ||
    typeof publishedAt !== "string" ||
    Number.isNaN(new Date(publishedAt).getTime()) ||
    !Array.isArray(releaseNotes)
  ) {
    return null;
  }
  return {
    versionCode,
    versionName: versionName.slice(0, 40),
    minimumVersionCode,
    sha256: sha256.toLowerCase(),
    sizeBytes,
    publishedAt: new Date(publishedAt).toISOString(),
    releaseNotes: releaseNotes
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().slice(0, 180))
      .filter(Boolean)
      .slice(0, 12),
  };
}

function noStore(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, {
    ...init,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      ...init?.headers,
    },
  });
}

export async function GET() {
  const object = await env.WALLPAPERS?.get("releases/android/latest.json");
  if (!object) {
    return noStore({
      available: false,
      currentPublishedVersionCode: 7,
      message: "暂无已发布的原生更新",
    });
  }
  if (object.size < 2 || object.size > 32 * 1024) {
    return noStore(
      { available: false, error: "更新清单校验失败" },
      { status: 503 },
    );
  }

  const parsed = await object.json().catch(() => null);
  const manifest = safeManifest(parsed);
  if (!manifest) {
    return noStore(
      { available: false, error: "更新清单校验失败" },
      { status: 503 },
    );
  }
  const apk = await env.WALLPAPERS.head(
    `releases/android/tianxiawudi-${manifest.versionCode}.apk`,
  );
  if (!apk || apk.size !== manifest.sizeBytes) {
    return noStore(
      { available: false, error: "安装包尚未完整发布" },
      { status: 503 },
    );
  }

  return noStore({
    available: true,
    ...manifest,
    apkUrl: `/api/android-apk/${manifest.versionCode}`,
  });
}

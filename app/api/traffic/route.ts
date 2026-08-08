import { and, asc, eq, gte, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import {
  networkDiagnosticJobs,
  proxyCheckJobs,
  trafficCache,
  trafficSamples,
} from "../../../db/schema";
import {
  bearerToken,
  constantTimeEqual,
  readLimitedJsonResponse,
} from "../api-security";
import { getSessionUser, ownerUserId } from "../../session";

export const dynamic = "force-dynamic";

type Provider = {
  id: "kookeey" | "dataimpulse";
  name: string;
  remainingGb: number | null;
  totalGb: number | null;
  usedGb: number | null;
  expiresAt: string | null;
  plan: string | null;
  status: "live" | "snapshot" | "error";
  note?: string;
  typeLabel: string;
  priceLabel: string;
  priceNote: string;
};

const KOOKEEY_DETAILS = {
  typeLabel: "住宅 IP（轮换）",
  priceLabel: "¥38/GB（1 GB 包）",
  priceNote: "官网参考 · 大包单价更低",
};

const DATAIMPULSE_DETAILS = {
  typeLabel: "住宅 IP（轮换）",
  priceLabel: "$1/GB",
  priceNote: "当前套餐 · 流量不过期",
};

const MAX_TRAFFIC_GB = 1024 ** 2;
const MAX_TRAFFIC_BYTES = 1024 ** 5;

function numberFrom(
  value: unknown,
  maximum = Number.MAX_SAFE_INTEGER,
): number | null {
  if (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= maximum
  ) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    if (
      Number.isFinite(parsed) &&
      parsed >= 0 &&
      parsed <= maximum
    ) {
      return parsed;
    }
  }
  return null;
}

function dataImpulseStatsUrl() {
  const raw =
    process.env.DATAIMPULSE_API_URL ??
    "https://gw.dataimpulse.com:777/api/stats";
  try {
    const url = new URL(raw);
    const hostname = url.hostname.toLowerCase();
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.hash ||
      !(
        hostname === "dataimpulse.com" ||
        hostname.endsWith(".dataimpulse.com")
      )
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

async function hmacSha1HexBase64(secret: string, value: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(value),
  );
  const hex = Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return btoa(hex);
}

async function getKookeey(): Promise<Provider> {
  const accessId = process.env.KOOKEEY_ACCESS_ID;
  const token = process.env.KOOKEEY_TOKEN;

  if (!accessId || !token) {
    return {
      id: "kookeey",
      name: "Kookeey",
      remainingGb: 0.2,
      totalGb: null,
      usedGb: null,
      expiresAt: "2026-08-12T23:02:00-04:00",
      plan: "测试礼包",
      status: "snapshot",
      note: "等待安全连接",
      ...KOOKEEY_DETAILS,
    };
  }

  try {
    const ts = Math.floor(Date.now() / 1000);
    const signedText = `u=${accessId}&ts=${ts}`;
    const signature = await hmacSha1HexBase64(token, signedText);
    const url = new URL("https://kookeey.com/package");
    url.searchParams.set("accessid", accessId);
    url.searchParams.set("signature", signature);
    url.searchParams.set("u", accessId);
    url.searchParams.set("ts", String(ts));

    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      cf: { cacheTtl: 0 },
    } as RequestInit);
    const json = await readLimitedJsonResponse<{
      success?: boolean;
      msg?: string;
      data?: {
        traffic_left?: number;
        traffic_total?: number;
        expire_time?: number;
        package?: { name?: string };
      };
    }>(response, 128 * 1024);

    if (!response.ok || !json?.success || !json.data) {
      throw new Error("Kookeey API error");
    }

    const remaining = numberFrom(json.data.traffic_left, MAX_TRAFFIC_GB);
    const total = numberFrom(json.data.traffic_total, MAX_TRAFFIC_GB);
    return {
      id: "kookeey",
      name: "Kookeey",
      remainingGb: remaining,
      totalGb: total,
      usedGb:
        total !== null && remaining !== null
          ? Math.max(0, total - remaining)
          : null,
      expiresAt: json.data.expire_time
        ? new Date(json.data.expire_time * 1000).toISOString()
        : null,
      plan:
        typeof json.data.package?.name === "string"
          ? json.data.package.name.trim().slice(0, 120)
          : "动态住宅代理",
      status: "live",
      note: "官方 API",
      ...KOOKEEY_DETAILS,
    };
  } catch {
    return {
      id: "kookeey",
      name: "Kookeey",
      remainingGb: 0.2,
      totalGb: null,
      usedGb: null,
      expiresAt: "2026-08-12T23:02:00-04:00",
      plan: "测试礼包",
      status: "error",
      note: "接口暂时不可用",
      ...KOOKEEY_DETAILS,
    };
  }
}

async function getDataImpulse(): Promise<Provider> {
  const apiUrl = dataImpulseStatsUrl();
  const login = process.env.DATAIMPULSE_LOGIN;
  const password = process.env.DATAIMPULSE_PASSWORD;
  const snapshot =
    numberFrom(process.env.DATAIMPULSE_SNAPSHOT_GB, MAX_TRAFFIC_GB) ?? 4.28;

  if (!login || !password) {
    return {
      id: "dataimpulse",
      name: "DataImpulse",
      remainingGb: snapshot,
      totalGb: null,
      usedGb: null,
      expiresAt: null,
      plan: "Residential Proxy · Plan 1",
      status: "snapshot",
      note: "等待安全连接",
      ...DATAIMPULSE_DETAILS,
    };
  }

  try {
    if (!apiUrl) throw new Error("DataImpulse API URL is unavailable");
    const response = await fetch(apiUrl, {
      headers: {
        Accept: "application/json",
        Authorization: `Basic ${btoa(`${login}:${password}`)}`,
      },
      signal: AbortSignal.timeout(8000),
      cf: { cacheTtl: 0 },
    } as RequestInit);
    const json = await readLimitedJsonResponse<{
      total_traffic?: number;
      traffic_used?: number;
      traffic_left?: number;
      status?: string;
      message?: string | null;
    }>(response, 128 * 1024);
    if (!response.ok || json?.status !== "ok") {
      throw new Error("DataImpulse API error");
    }

    const bytesPerGb = 1024 ** 3;
    const remainingBytes = numberFrom(
      json.traffic_left,
      MAX_TRAFFIC_BYTES,
    );
    const totalBytes = numberFrom(json.total_traffic, MAX_TRAFFIC_BYTES);
    const usedBytes = numberFrom(json.traffic_used, MAX_TRAFFIC_BYTES);
    if (remainingBytes === null) throw new Error("Balance field not found");

    return {
      id: "dataimpulse",
      name: "DataImpulse",
      remainingGb: remainingBytes / bytesPerGb,
      totalGb: totalBytes === null ? null : totalBytes / bytesPerGb,
      usedGb: usedBytes === null ? null : usedBytes / bytesPerGb,
      expiresAt: null,
      plan: "Residential Proxy · Plan 1",
      status: "live",
      note: "官方用户 API",
      ...DATAIMPULSE_DETAILS,
    };
  } catch {
    return {
      id: "dataimpulse",
      name: "DataImpulse",
      remainingGb: snapshot,
      totalGb: null,
      usedGb: null,
      expiresAt: null,
      plan: "Residential Proxy · Plan 1",
      status: "error",
      note: "已保留网页快照",
      ...DATAIMPULSE_DETAILS,
    };
  }
}

type CachedTraffic = {
  providers: Provider[];
  updatedAt: string;
  refreshSeconds: number;
};

async function loadHistory(ownerId: string) {
  const start = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
  const rows = await getDb()
    .select()
    .from(trafficSamples)
    .where(
      and(
        eq(trafficSamples.ownerId, ownerId),
        gte(trafficSamples.recordedAt, start),
      ),
    )
    .orderBy(asc(trafficSamples.recordedAt));
  return rows.map((row) => ({
    source: row.source,
    usedGb:
      row.usedBytes !== null
        ? row.usedBytes / 1024 ** 3
        : row.usedMb === null
          ? null
          : row.usedMb / 1024,
    remainingGb:
      row.remainingBytes !== null
        ? row.remainingBytes / 1024 ** 3
        : row.remainingMb === null
          ? null
          : row.remainingMb / 1024,
    recordedAt: row.recordedAt,
  }));
}

async function loadActivities(ownerId: string) {
  const start = new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString();
  const [ipChecks, diagnostics] = await Promise.all([
    getDb()
      .select({
        providerId: proxyCheckJobs.providerId,
        bytesUsed: proxyCheckJobs.bytesUsed,
        completedAt: proxyCheckJobs.completedAt,
      })
      .from(proxyCheckJobs)
      .where(
        and(
          eq(proxyCheckJobs.ownerId, ownerId),
          eq(proxyCheckJobs.status, "succeeded"),
          gte(proxyCheckJobs.createdAt, start),
        ),
      )
      .orderBy(asc(proxyCheckJobs.createdAt)),
    getDb()
      .select({
        providerId: networkDiagnosticJobs.targetId,
        bytesUsed: networkDiagnosticJobs.bytesUsed,
        completedAt: networkDiagnosticJobs.completedAt,
      })
      .from(networkDiagnosticJobs)
      .where(
        and(
          eq(networkDiagnosticJobs.ownerId, ownerId),
          eq(networkDiagnosticJobs.status, "succeeded"),
          eq(networkDiagnosticJobs.connectionMode, "proxy"),
          gte(networkDiagnosticJobs.createdAt, start),
        ),
      )
      .orderBy(asc(networkDiagnosticJobs.createdAt)),
  ]);
  return [
    ...ipChecks.map((row) => ({ ...row, label: "IP 检测" })),
    ...diagnostics.map((row) => ({ ...row, label: "链式测速" })),
  ].sort((left, right) =>
    String(left.completedAt ?? "").localeCompare(
      String(right.completedAt ?? ""),
    ),
  );
}

async function jsonResponse(payload: CachedTraffic, ownerId: string) {
  return NextResponse.json(
    {
      ...payload,
      history: await loadHistory(ownerId),
      activities: await loadActivities(ownerId),
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const submittedCronSecret = bearerToken(request);
  const cronAuthorized = Boolean(
    cronSecret &&
      submittedCronSecret &&
      (await constantTimeEqual(submittedCronSecret, cronSecret)),
  );
  const sessionUser = cronAuthorized ? null : await getSessionUser();
  if (!cronAuthorized && !sessionUser) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  const user =
    sessionUser ??
    ({
      id: ownerUserId,
      username: process.env.APP_LOGIN_USERNAME ?? "txwd",
      role: "owner",
    } as const);
  const forceRefresh =
    new URL(request.url).searchParams.get("force") === "1" &&
    user.role === "owner";
  if (user.role !== "owner") {
    return jsonResponse(
      {
        providers: [],
        updatedAt: new Date().toISOString(),
        refreshSeconds: 60,
      },
      user.id,
    );
  }

  const cacheId = `latest:${user.id}`;
  const cachedRows = await getDb()
    .select()
    .from(trafficCache)
    .where(
      and(
        eq(trafficCache.id, cacheId),
        eq(trafficCache.ownerId, user.id),
      ),
    )
    .limit(1);
  const cached = cachedRows[0];
  const cacheAgeMs = cached
    ? Date.now() - new Date(cached.updatedAt).getTime()
    : Number.POSITIVE_INFINITY;
  if (
    cached &&
    (cacheAgeMs < 10 * 1000 || (!forceRefresh && cacheAgeMs < 50 * 1000))
  ) {
    try {
      return jsonResponse(
        JSON.parse(cached.payload) as CachedTraffic,
        user.id,
      );
    } catch {}
  }

  const providers = await Promise.all([getKookeey(), getDataImpulse()]);
  const updatedAt = new Date().toISOString();
  const payload: CachedTraffic = {
    providers,
    updatedAt,
    refreshSeconds: 60,
  };
  const minuteKey = updatedAt.slice(0, 16);

  for (const provider of providers) {
    await getDb()
      .insert(trafficSamples)
      .values({
        ownerId: user.id,
        source: provider.id,
        usedMb:
          provider.usedGb === null ? null : Math.round(provider.usedGb * 1024),
        remainingMb:
          provider.remainingGb === null
            ? null
            : Math.round(provider.remainingGb * 1024),
        usedBytes:
          provider.usedGb === null
            ? null
            : Math.round(provider.usedGb * 1024 ** 3),
        remainingBytes:
          provider.remainingGb === null
            ? null
            : Math.round(provider.remainingGb * 1024 ** 3),
        minuteKey,
        recordedAt: updatedAt,
      })
      .onConflictDoNothing();
  }
  await getDb()
    .insert(trafficCache)
    .values({
      id: cacheId,
      ownerId: user.id,
      payload: JSON.stringify(payload),
      updatedAt,
    })
    .onConflictDoUpdate({
      target: trafficCache.id,
      set: { payload: JSON.stringify(payload), updatedAt },
    });
  if (minuteKey.endsWith(":00")) {
    const retentionCutoff = new Date(
      Date.now() - 32 * 24 * 60 * 60 * 1000,
    ).toISOString();
    await getDb()
      .delete(trafficSamples)
      .where(
        and(
          eq(trafficSamples.ownerId, user.id),
          lt(trafficSamples.recordedAt, retentionCutoff),
        ),
      );
  }

  return jsonResponse(payload, user.id);
}

import { and, asc, eq, inArray, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import {
  proxyCheckJobs,
  proxyProfiles,
  vpsAgents,
} from "../../../db/schema";
import { decryptSecret } from "../../crypto-secrets";
import {
  lookupIpIntelligence,
  type IpIntelligence,
} from "../../ip-intelligence";

export const dynamic = "force-dynamic";

function toHex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function hashToken(token: string) {
  return toHex(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
  );
}

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function boundedNumber(value: unknown, minimum: number, maximum: number) {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.min(maximum, Math.max(minimum, Math.round(number)))
    : 0;
}

function googleRiskLabel(score: number) {
  if (score >= 75) return "高参考风险（非官方）";
  if (score >= 50) return "较高参考风险（非官方）";
  if (score >= 25) return "中等参考风险（非官方）";
  return "较低参考风险（非官方）";
}

function withGoogleProbe(
  result: IpIntelligence,
  rawProbes: unknown,
): IpIntelligence {
  const probes =
    rawProbes && typeof rawProbes === "object"
      ? (rawProbes as Record<string, unknown>)
      : {};
  const google =
    probes.google && typeof probes.google === "object"
      ? (probes.google as Record<string, unknown>)
      : null;
  if (!google) return result;

  const httpStatus = boundedNumber(google.httpStatus, 0, 599);
  const latencyMs = boundedNumber(google.latencyMs, 0, 120_000);
  const probeBytes = boundedNumber(google.bytesUsed, 0, 128 * 1024);
  const error = text(google.error, 180);
  const ok = google.ok === true && httpStatus === 204 && !error;
  const challenged = httpStatus === 403 || httpStatus === 429;
  const failed = Boolean(error) || httpStatus === 0;
  const probeRisk = challenged ? 92 : null;
  const score =
    probeRisk === null
      ? result.googleRiskScore
      : Math.max(result.googleRiskScore, probeRisk);
  const probeReason = challenged
    ? `Google 轻量连通性实测返回 ${httpStatus}，该出口可能被限制或要求验证。`
    : failed
      ? "Google 轻量连通性实测失败；可能是代理不支持、网络中断或目标不可达。"
      : ok
        ? "VPS 已通过该出口完成 Google 204 轻量连通性实测。"
        : `Google 可达，但返回 ${httpStatus || "非标准状态"}，仅作为辅助证据。`;

  return {
    ...result,
    source: `${result.source} + Google 连通性实测`,
    googleRiskScore: score,
    googleRiskLabel: challenged
      ? googleRiskLabel(score)
      : result.googleRiskLabel,
    googleRiskAvailable: result.googleRiskAvailable || challenged,
    googleReasons: [
      probeReason,
      ...result.googleReasons.filter((reason) => reason !== probeReason),
    ],
    sourceReports: [
      ...result.sourceReports,
      {
        sourceId: "google-probe",
        sourceName: "Google 轻量连通性实测",
        status: failed ? "failed" : "success",
        checkedAt: new Date().toISOString(),
        riskScore: probeRisk,
        riskLabel: challenged
          ? googleRiskLabel(probeRisk ?? 92)
          : ok
            ? "仅验证连通性"
            : "未形成风险评分",
        confidenceScore: ok ? 90 : challenged ? 82 : 58,
        summary: probeReason,
        details: [
          ...(httpStatus
            ? [{ label: "HTTP 状态", value: String(httpStatus) }]
            : []),
          ...(latencyMs
            ? [{ label: "响应时间", value: `${latencyMs} ms` }]
            : []),
          { label: "探测流量", value: `${probeBytes} B` },
          { label: "目标", value: "Google generate_204" },
        ],
      },
    ],
  };
}

async function authorize(request: Request) {
  const token = (request.headers.get("authorization") ?? "").replace(
    /^Bearer\s+/i,
    "",
  );
  const vpsId = new URL(request.url).searchParams.get("vpsId") ?? "";
  if (!token || !/^[a-z0-9_-]{1,32}$/i.test(vpsId)) return null;
  const rows = await getDb()
    .select()
    .from(vpsAgents)
    .where(eq(vpsAgents.vpsId, vpsId))
    .limit(1);
  const agent = rows[0];
  if (!agent || (await hashToken(token)) !== agent.tokenHash) return null;
  return agent;
}

function response(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, {
    ...init,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      ...init?.headers,
    },
  });
}

export async function GET(request: Request) {
  const agent = await authorize(request);
  if (!agent) return response({ error: "VPS 密钥无效" }, { status: 401 });
  const db = getDb();
  const staleCutoff = new Date(Date.now() - 4 * 60 * 1000).toISOString();
  await db
    .update(proxyCheckJobs)
    .set({
      status: "failed",
      error: "VPS 未及时领取检测任务，请重新检测",
      completedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(proxyCheckJobs.ownerId, agent.ownerId),
        eq(proxyCheckJobs.vpsId, agent.vpsId),
        inArray(proxyCheckJobs.mode, ["proxy", "direct"]),
        eq(proxyCheckJobs.status, "pending"),
        lt(proxyCheckJobs.createdAt, staleCutoff),
      ),
    );
  const jobs = await db
    .select()
    .from(proxyCheckJobs)
    .where(
      and(
        eq(proxyCheckJobs.ownerId, agent.ownerId),
        eq(proxyCheckJobs.vpsId, agent.vpsId),
        inArray(proxyCheckJobs.mode, ["proxy", "direct"]),
        eq(proxyCheckJobs.status, "pending"),
      ),
    )
    .orderBy(asc(proxyCheckJobs.createdAt))
    .limit(1);
  const job = jobs[0];
  if (!job) return response({ job: null });

  let proxy = null;
  if (job.mode === "proxy") {
    const profiles = await getDb()
      .select()
      .from(proxyProfiles)
      .where(
        and(
          eq(proxyProfiles.ownerId, agent.ownerId),
          eq(proxyProfiles.providerId, job.providerId),
        ),
      )
      .limit(1);
    const profile = profiles[0];
    if (!profile) {
      const completedAt = new Date().toISOString();
      await getDb()
        .update(proxyCheckJobs)
        .set({
          status: "failed",
          error: "代理连接信息不存在",
          completedAt,
        })
        .where(eq(proxyCheckJobs.id, job.id));
      return response({ job: null });
    }
    proxy = {
      protocol: profile.protocol,
      host: profile.host,
      port: profile.port,
      username: await decryptSecret(profile.usernameEncrypted),
      password: await decryptSecret(profile.passwordEncrypted),
    };
  }

  const startedAt = new Date().toISOString();
  await db
    .update(proxyCheckJobs)
    .set({ status: "running", startedAt })
    .where(eq(proxyCheckJobs.id, job.id));
  return response({
    job: {
      id: job.id,
      mode: job.mode,
      providerId: job.providerId,
      proxy,
      echoUrl: `${new URL(request.url).origin}/api/ip-echo`,
      maxResponseBytes: job.mode === "proxy" ? 8 * 1024 : 65_536,
    },
  });
}

export async function POST(request: Request) {
  const agent = await authorize(request);
  if (!agent) return response({ error: "VPS 密钥无效" }, { status: 401 });
  const input = (await request.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  const jobId = text(input?.jobId, 80);
  const jobs = await getDb()
    .select()
    .from(proxyCheckJobs)
    .where(
      and(
        eq(proxyCheckJobs.id, jobId),
        eq(proxyCheckJobs.ownerId, agent.ownerId),
        eq(proxyCheckJobs.vpsId, agent.vpsId),
      ),
    )
    .limit(1);
  const job = jobs[0];
  if (!job) return response({ error: "检测任务不存在" }, { status: 404 });

  const completedAt = new Date().toISOString();
  const error = text(input?.error, 240);
  if (error) {
    await getDb()
      .update(proxyCheckJobs)
      .set({ status: "failed", error, completedAt })
      .where(eq(proxyCheckJobs.id, job.id));
    return response({ ok: true });
  }

  const echo =
    input?.echo && typeof input.echo === "object"
      ? (input.echo as Record<string, unknown>)
      : {};
  const ip = text(echo.ip, 64);
  if (!ip || !/^[0-9a-f:.]+$/i.test(ip)) {
    return response({ error: "检测结果缺少出口 IP" }, { status: 400 });
  }
  const measured = Number(input?.bytesUsed);
  const bytesUsed = Number.isFinite(measured)
    ? Math.max(0, Math.min(1024 * 1024, Math.round(measured)))
    : 0;
  const fallback = {
    countryCode: text(echo.countryCode, 8),
    region: text(echo.region, 120),
    city: text(echo.city, 120),
    timezone: text(echo.timezone, 80),
    asn: text(echo.asn, 32),
    organization: text(echo.organization, 180),
  };
  const baseResult =
    job.mode === "proxy"
      ? await lookupIpIntelligence(ip, fallback, { profile: "light" })
      : await lookupIpIntelligence(ip, fallback);
  const result =
    job.mode === "proxy"
      ? baseResult
      : withGoogleProbe(baseResult, input?.probes);
  await getDb()
    .update(proxyCheckJobs)
    .set({
      status: "succeeded",
      resultJson: JSON.stringify(result),
      error: "",
      bytesUsed,
      completedAt,
    })
    .where(eq(proxyCheckJobs.id, job.id));
  return response({ ok: true, result, bytesUsed });
}

import { and, asc, eq, inArray, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { proxyCheckJobs, proxyProfiles, vpsAgents } from "../../../db/schema";
import {
  boundedProbeAttempts,
  boundedProbeBytes,
  buildDataImpulseUsername,
  countryProbeSessionId,
  failedCountryProbeResult,
  mapWithConcurrency,
  parseCountryProbeConfig,
  parseCountryProbeStoredJson,
  projectCountryProbeResult,
  sanitizeProbeError,
  summarizeCountryProbe,
  type CountryProbeAgentInput,
  type CountryProbeStoredResult,
} from "../../country-probe-core";
import {
  bearerToken,
  constantTimeEqual,
  readJsonBody,
  validIpAddress,
  validProxyEndpoint,
} from "../api-security";
import { decryptSecret } from "../../crypto-secrets";
import { lookupIpIntelligence } from "../../ip-intelligence";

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

async function authorize(request: Request) {
  const token = bearerToken(request);
  const vpsId = new URL(request.url).searchParams.get("vpsId") ?? "";
  if (!token || !/^[a-z0-9_-]{1,32}$/i.test(vpsId)) return null;
  const rows = await getDb()
    .select()
    .from(vpsAgents)
    .where(eq(vpsAgents.vpsId, vpsId))
    .limit(1);
  const agent = rows[0];
  const tokenMatches = await constantTimeEqual(
    await hashToken(token),
    agent?.tokenHash ?? "0".repeat(64),
  );
  if (!agent || !tokenMatches) return null;
  return agent;
}

function response(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, {
    ...init,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
      Vary: "Authorization",
      "X-Content-Type-Options": "nosniff",
      ...init?.headers,
    },
  });
}

function text(value: unknown, maximum: number) {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function echoRecord(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function trustedPublicOrigin(request: Request) {
  const url = new URL(request.url);
  if (url.protocol === "https:" && url.hostname === "demo.example.invalid") {
    return url.origin;
  }
  if (
    (url.protocol === "http:" || url.protocol === "https:") &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  ) {
    return url.origin;
  }
  return "https://demo.example.invalid";
}

async function failExpiredJobs(ownerId: string, vpsId: string) {
  const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  await getDb()
    .update(proxyCheckJobs)
    .set({
      status: "failed",
      error: "VPS 未及时完成十国出口体检，请重新检测",
      completedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(proxyCheckJobs.ownerId, ownerId),
        eq(proxyCheckJobs.vpsId, vpsId),
        eq(proxyCheckJobs.mode, "country"),
        inArray(proxyCheckJobs.status, ["pending", "running"]),
        lt(proxyCheckJobs.createdAt, cutoff),
      ),
    );
}

export async function GET(request: Request) {
  const agent = await authorize(request);
  if (!agent) return response({ error: "VPS 密钥无效" }, { status: 401 });
  await failExpiredJobs(agent.ownerId, agent.vpsId);

  const jobs = await getDb()
    .select()
    .from(proxyCheckJobs)
    .where(
      and(
        eq(proxyCheckJobs.ownerId, agent.ownerId),
        eq(proxyCheckJobs.vpsId, agent.vpsId),
        eq(proxyCheckJobs.mode, "country"),
        eq(proxyCheckJobs.status, "pending"),
      ),
    )
    .orderBy(asc(proxyCheckJobs.createdAt))
    .limit(1);
  const job = jobs[0];
  if (!job) return response({ job: null });

  const config = parseCountryProbeConfig(
    parseCountryProbeStoredJson(job.resultJson),
  );
  if (!config) {
    await getDb()
      .update(proxyCheckJobs)
      .set({
        status: "failed",
        error: "十国出口体检配置损坏",
        completedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(proxyCheckJobs.id, job.id),
          eq(proxyCheckJobs.ownerId, agent.ownerId),
          eq(proxyCheckJobs.vpsId, agent.vpsId),
          eq(proxyCheckJobs.status, "pending"),
        ),
      );
    return response({ job: null });
  }

  const startedAt = new Date().toISOString();
  const claimed = await getDb()
    .update(proxyCheckJobs)
    .set({ status: "running", startedAt })
    .where(
      and(
        eq(proxyCheckJobs.id, job.id),
        eq(proxyCheckJobs.ownerId, agent.ownerId),
        eq(proxyCheckJobs.vpsId, agent.vpsId),
        eq(proxyCheckJobs.mode, "country"),
        eq(proxyCheckJobs.status, "pending"),
      ),
    )
    .returning({ id: proxyCheckJobs.id });
  if (!claimed[0]) return response({ job: null });

  const profiles = await getDb()
    .select()
    .from(proxyProfiles)
    .where(
      and(
        eq(proxyProfiles.ownerId, agent.ownerId),
        eq(proxyProfiles.providerId, "dataimpulse"),
      ),
    )
    .limit(1);
  const profile = profiles[0];
  if (!profile) {
    await getDb()
      .update(proxyCheckJobs)
      .set({
        status: "failed",
        error: "DataImpulse 代理连接信息不存在",
        completedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(proxyCheckJobs.id, job.id),
          eq(proxyCheckJobs.ownerId, agent.ownerId),
          eq(proxyCheckJobs.vpsId, agent.vpsId),
          eq(proxyCheckJobs.status, "running"),
        ),
      );
    return response({ job: null });
  }

  const storedUsername = await decryptSecret(profile.usernameEncrypted);
  const password = await decryptSecret(profile.passwordEncrypted);
  if (!storedUsername || !password) {
    await getDb()
      .update(proxyCheckJobs)
      .set({
        status: "failed",
        error: "DataImpulse 代理账号或密码无法读取",
        completedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(proxyCheckJobs.id, job.id),
          eq(proxyCheckJobs.ownerId, agent.ownerId),
          eq(proxyCheckJobs.vpsId, agent.vpsId),
          eq(proxyCheckJobs.status, "running"),
        ),
      );
    return response({ job: null });
  }
  if (
    !validProxyEndpoint({
      protocol: profile.protocol,
      host: profile.host,
      port: profile.port,
      username: storedUsername,
      password,
    })
  ) {
    await getDb()
      .update(proxyCheckJobs)
      .set({
        status: "failed",
        error: "DataImpulse 代理连接信息格式不正确",
        completedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(proxyCheckJobs.id, job.id),
          eq(proxyCheckJobs.ownerId, agent.ownerId),
          eq(proxyCheckJobs.vpsId, agent.vpsId),
          eq(proxyCheckJobs.status, "running"),
        ),
      );
    return response({ job: null });
  }

  let probes;
  try {
    probes = config.countries.map((countryCode) => {
      const sessionId = countryProbeSessionId(job.id, countryCode);
      return {
        countryCode,
        username: buildDataImpulseUsername(
          storedUsername,
          countryCode,
          sessionId,
        ),
      };
    });
  } catch {
    await getDb()
      .update(proxyCheckJobs)
      .set({
        status: "failed",
        error: "DataImpulse 定向用户名无法生成",
        completedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(proxyCheckJobs.id, job.id),
          eq(proxyCheckJobs.ownerId, agent.ownerId),
          eq(proxyCheckJobs.vpsId, agent.vpsId),
          eq(proxyCheckJobs.status, "running"),
        ),
      );
    return response({ job: null });
  }

  // 只有持有 VPS 绑定密钥的服务器会收到代理凭据。浏览器 API 永不返回此对象。
  return response({
    job: {
      id: job.id,
      echoUrl: `${trustedPublicOrigin(request)}/api/ip-echo`,
      proxy: {
        protocol: profile.protocol,
        host: profile.host,
        port: profile.port,
        password,
      },
      probes,
      totalBudgetBytes: config.totalBudgetBytes,
      perCountryBudgetBytes: config.perCountryBudgetBytes,
      maxResponseBytes: config.maxResponseBytes,
      maxAttempts: config.maxAttempts,
      concurrency: config.concurrency,
    },
  });
}

export async function POST(request: Request) {
  const agent = await authorize(request);
  if (!agent) return response({ error: "VPS 密钥无效" }, { status: 401 });
  const parsedBody = await readJsonBody<Record<string, unknown>>(
    request,
    96 * 1024,
  );
  if (!parsedBody.ok) {
    return response(
      { error: parsedBody.error },
      { status: parsedBody.status },
    );
  }
  const input = parsedBody.value;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return response({ error: "内容格式不正确" }, { status: 400 });
  }
  const jobId = text(input?.jobId, 80);
  if (!/^country_[a-f0-9]{32}$/.test(jobId)) {
    return response({ error: "体检任务编号不正确" }, { status: 400 });
  }

  const jobs = await getDb()
    .select()
    .from(proxyCheckJobs)
    .where(
      and(
        eq(proxyCheckJobs.id, jobId),
        eq(proxyCheckJobs.ownerId, agent.ownerId),
        eq(proxyCheckJobs.vpsId, agent.vpsId),
        eq(proxyCheckJobs.mode, "country"),
      ),
    )
    .limit(1);
  const job = jobs[0];
  if (!job) return response({ error: "体检任务不存在" }, { status: 404 });
  if (job.status === "succeeded" || job.status === "failed") {
    return response({ ok: true, alreadyCompleted: true });
  }
  if (job.status !== "running") {
    return response({ error: "体检任务尚未被 VPS 领取" }, { status: 409 });
  }

  const config = parseCountryProbeConfig(
    parseCountryProbeStoredJson(job.resultJson),
  );
  if (!config) {
    return response({ error: "体检任务配置不存在" }, { status: 409 });
  }

  const topLevelError = text(input?.error, 240);
  if (topLevelError) {
    await getDb()
      .update(proxyCheckJobs)
      .set({
        status: "failed",
        error: sanitizeProbeError(topLevelError),
        completedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(proxyCheckJobs.id, job.id),
          eq(proxyCheckJobs.ownerId, agent.ownerId),
          eq(proxyCheckJobs.vpsId, agent.vpsId),
          eq(proxyCheckJobs.status, "running"),
        ),
      );
    return response({ ok: true });
  }

  const submitted = Array.isArray(input?.countries)
    ? (input.countries as CountryProbeAgentInput[]).slice(
        0,
        config.countries.length,
      )
    : [];
  const submittedByCountry = new Map(
    submitted.map((entry) => [
      text(entry?.countryCode, 2).toUpperCase(),
      entry,
    ]),
  );
  const rawTotal = submitted.reduce(
    (sum, entry) => sum + Math.max(0, Number(entry?.bytesUsed) || 0),
    0,
  );
  const budgetExceeded =
    rawTotal > config.totalBudgetBytes ||
    submitted.some(
      (entry) =>
        Math.max(0, Number(entry?.bytesUsed) || 0) >
        config.perCountryBudgetBytes,
    );

  const countryResults = await mapWithConcurrency(
    config.countries,
    2,
    async (countryCode) => {
      const entry = submittedByCountry.get(countryCode);
      if (!entry) {
        return failedCountryProbeResult(
          countryCode,
          0,
          1,
          "VPS 未返回该国家的检测结果",
        );
      }
      const bytesUsed = boundedProbeBytes(
        entry.bytesUsed,
        config.perCountryBudgetBytes,
      );
      const attempts = boundedProbeAttempts(entry.attempts);
      const error = text(entry.error, 240);
      const echo = echoRecord(entry.echo);
      const ip = text(echo.ip, 64);
      if (error || !validIpAddress(ip)) {
        return failedCountryProbeResult(
          countryCode,
          bytesUsed,
          attempts,
          error || "检测结果缺少有效出口 IP",
        );
      }
      try {
        const intelligence = await lookupIpIntelligence(
          ip,
          {
            countryCode: text(echo.countryCode, 8),
            region: text(echo.region, 120),
            city: text(echo.city, 120),
            timezone: text(echo.timezone, 80),
            asn: text(echo.asn, 32),
            organization: text(echo.organization, 180),
          },
          { profile: "light" },
        );
        return projectCountryProbeResult(
          countryCode,
          intelligence,
          bytesUsed,
          attempts,
        );
      } catch (error) {
        return failedCountryProbeResult(
          countryCode,
          bytesUsed,
          attempts,
          error instanceof Error ? error.message : "IP 情报汇总失败",
        );
      }
    },
  );
  const summary = summarizeCountryProbe(countryResults);
  const completedAt = new Date().toISOString();
  const result: CountryProbeStoredResult = {
    kind: "country-probe-result",
    version: 1,
    countries: countryResults,
    summary,
    budgetBytes: config.totalBudgetBytes,
    completedAt,
    budgetExceeded,
  };
  const status = summary.succeeded > 0 ? "succeeded" : "failed";
  const error =
    status === "failed"
      ? "所有国家均未完成检测"
      : budgetExceeded
        ? "已触发流量预算保护，部分国家可能未完成"
        : "";
  await getDb()
    .update(proxyCheckJobs)
    .set({
      status,
      resultJson: JSON.stringify(result),
      error,
      bytesUsed: Math.min(summary.totalBytesUsed, config.totalBudgetBytes),
      completedAt,
    })
    .where(
      and(
        eq(proxyCheckJobs.id, job.id),
        eq(proxyCheckJobs.ownerId, agent.ownerId),
        eq(proxyCheckJobs.vpsId, agent.vpsId),
        eq(proxyCheckJobs.status, "running"),
      ),
    );
  return response({
    ok: true,
    status,
    result,
    bytesUsed: Math.min(summary.totalBytesUsed, config.totalBudgetBytes),
  });
}

import { and, asc, eq, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import {
  networkDiagnosticJobs,
  proxyProfiles,
  vpsAgents,
} from "../../../db/schema";
import {
  bearerToken,
  constantTimeEqual,
  readJsonBody,
  sanitizeSensitiveText,
  sanitizeStructuredValue,
  validProxyEndpoint,
} from "../api-security";
import { decryptSecret } from "../../crypto-secrets";

export const dynamic = "force-dynamic";

type SpeedProfile = {
  latencySamples: number;
  downloadBytes: number;
  downloadCount: number;
  uploadBytes: number;
  uploadCount: number;
};

const MB = 1_000_000;
const SPEED_PROFILES: Record<string, SpeedProfile> = {
  quick: {
    latencySamples: 5,
    downloadBytes: 4 * MB,
    downloadCount: 1,
    uploadBytes: MB,
    uploadCount: 1,
  },
  standard: {
    latencySamples: 8,
    downloadBytes: 8 * MB,
    downloadCount: 4,
    uploadBytes: 4 * MB,
    uploadCount: 2,
  },
  accurate: {
    latencySamples: 12,
    downloadBytes: 10 * MB,
    downloadCount: 12,
    uploadBytes: 10 * MB,
    uploadCount: 4,
  },
  deep: {
    latencySamples: 12,
    downloadBytes: 10 * MB,
    downloadCount: 12,
    uploadBytes: 10 * MB,
    uploadCount: 4,
  },
};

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

function boundedInteger(value: unknown, minimum: number, maximum: number) {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.min(maximum, Math.max(minimum, Math.round(number)))
    : minimum;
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

export async function GET(request: Request) {
  const agent = await authorize(request);
  if (!agent) return response({ error: "VPS 密钥无效" }, { status: 401 });
  const db = getDb();
  const staleCutoff = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  await db
    .update(networkDiagnosticJobs)
    .set({
      status: "failed",
      progress: 100,
      stage: "任务超时",
      error: "VPS 未及时领取诊断任务，请重新运行",
      completedAt: new Date().toISOString(),
    })
    .where(
      and(
        eq(networkDiagnosticJobs.ownerId, agent.ownerId),
        eq(networkDiagnosticJobs.vpsId, agent.vpsId),
        eq(networkDiagnosticJobs.status, "pending"),
        lt(networkDiagnosticJobs.createdAt, staleCutoff),
      ),
    );

  const jobs = await db
    .select()
    .from(networkDiagnosticJobs)
    .where(
      and(
        eq(networkDiagnosticJobs.ownerId, agent.ownerId),
        eq(networkDiagnosticJobs.vpsId, agent.vpsId),
        eq(networkDiagnosticJobs.status, "pending"),
      ),
    )
    .orderBy(asc(networkDiagnosticJobs.createdAt))
    .limit(1);
  const job = jobs[0];
  if (!job) return response({ job: null });

  let proxy = null;
  if (job.connectionMode === "proxy") {
    const profiles = await db
      .select()
      .from(proxyProfiles)
      .where(
        and(
          eq(proxyProfiles.ownerId, agent.ownerId),
          eq(proxyProfiles.providerId, job.targetId),
        ),
      )
      .limit(1);
    const profile = profiles[0];
    if (!profile) {
      await db
        .update(networkDiagnosticJobs)
        .set({
          status: "failed",
          progress: 100,
          stage: "无法开始",
          error: "代理连接信息不存在",
          completedAt: new Date().toISOString(),
        })
        .where(
          and(
            eq(networkDiagnosticJobs.id, job.id),
            eq(networkDiagnosticJobs.ownerId, agent.ownerId),
            eq(networkDiagnosticJobs.vpsId, agent.vpsId),
            eq(networkDiagnosticJobs.status, "pending"),
          ),
        );
      return response({ job: null });
    }
    const username = await decryptSecret(profile.usernameEncrypted);
    const password = await decryptSecret(profile.passwordEncrypted);
    if (
      !validProxyEndpoint({
        protocol: profile.protocol,
        host: profile.host,
        port: profile.port,
        username,
        password,
      })
    ) {
      await db
        .update(networkDiagnosticJobs)
        .set({
          status: "failed",
          progress: 100,
          stage: "无法开始",
          error: "代理连接信息格式不正确",
          completedAt: new Date().toISOString(),
        })
        .where(
          and(
            eq(networkDiagnosticJobs.id, job.id),
            eq(networkDiagnosticJobs.ownerId, agent.ownerId),
            eq(networkDiagnosticJobs.vpsId, agent.vpsId),
            eq(networkDiagnosticJobs.status, "pending"),
          ),
        );
      return response({ job: null });
    }
    proxy = {
      protocol: profile.protocol,
      host: profile.host,
      port: profile.port,
      username,
      password,
    };
  }

  const startedAt = new Date().toISOString();
  const claimed = await db
    .update(networkDiagnosticJobs)
    .set({
      status: "running",
      progress: 5,
      stage: "VPS 已领取，正在准备诊断",
      startedAt,
      heartbeatAt: startedAt,
    })
    .where(
      and(
        eq(networkDiagnosticJobs.id, job.id),
        eq(networkDiagnosticJobs.ownerId, agent.ownerId),
        eq(networkDiagnosticJobs.vpsId, agent.vpsId),
        eq(networkDiagnosticJobs.status, "pending"),
      ),
    )
    .returning({ id: networkDiagnosticJobs.id });
  if (!claimed[0]) return response({ job: null });

  const speedProfile =
    SPEED_PROFILES[job.testMode] ?? SPEED_PROFILES.quick;
  return response({
    job: {
      id: job.id,
      targetId: job.targetId,
      connectionMode: job.connectionMode,
      kind: job.kind,
      testMode: job.testMode,
      proxy,
      speedProfile,
      speedEndpoints: {
        download: "https://speed.cloudflare.com/__down",
        upload: "https://speed.cloudflare.com/__up",
      },
      latencyTargets: [
        {
          id: "cloudflare",
          name: "Cloudflare 边缘",
          url: "https://speed.cloudflare.com/__down?bytes=0",
        },
        {
          id: "google",
          name: "Google",
          url: "https://www.google.com/generate_204",
        },
        {
          id: "github",
          name: "GitHub",
          url: "https://github.com/favicon.ico",
        },
      ],
      routeTargets:
        job.kind === "vps"
          ? [
              { id: "global", name: "全球方向", host: "1.1.1.1" },
              { id: "google", name: "Google 方向", host: "8.8.8.8" },
              { id: "aliyun", name: "中国阿里云方向", host: "223.5.5.5" },
              { id: "tencent", name: "中国腾讯云方向", host: "119.29.29.29" },
            ]
          : [],
      maxResultBytes: 96 * 1024,
    },
  });
}

export async function POST(request: Request) {
  const agent = await authorize(request);
  if (!agent) return response({ error: "VPS 密钥无效" }, { status: 401 });
  const parsedBody = await readJsonBody<Record<string, unknown>>(
    request,
    128 * 1024,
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
  if (!/^diag_[a-f0-9]{32}$/.test(jobId)) {
    return response({ error: "诊断任务编号不正确" }, { status: 400 });
  }
  const jobs = await getDb()
    .select()
    .from(networkDiagnosticJobs)
    .where(
      and(
        eq(networkDiagnosticJobs.id, jobId),
        eq(networkDiagnosticJobs.ownerId, agent.ownerId),
        eq(networkDiagnosticJobs.vpsId, agent.vpsId),
      ),
    )
    .limit(1);
  const job = jobs[0];
  if (!job) return response({ error: "诊断任务不存在" }, { status: 404 });
  if (job.status === "succeeded" || job.status === "failed") {
    return response({ ok: true, ignored: true });
  }
  if (job.status !== "running") {
    return response({ error: "诊断任务尚未被 VPS 领取" }, { status: 409 });
  }

  const now = new Date().toISOString();
  if (input?.action === "progress") {
    await getDb()
      .update(networkDiagnosticJobs)
      .set({
        status: "running",
        progress: boundedInteger(input.progress, 5, 95),
        stage:
          sanitizeSensitiveText(input.stage, 120) || "后台诊断运行中",
        heartbeatAt: now,
      })
      .where(
        and(
          eq(networkDiagnosticJobs.id, job.id),
          eq(networkDiagnosticJobs.ownerId, agent.ownerId),
          eq(networkDiagnosticJobs.vpsId, agent.vpsId),
          eq(networkDiagnosticJobs.status, "running"),
        ),
      );
    return response({ ok: true });
  }

  const error = sanitizeSensitiveText(input?.error, 360);
  if (error) {
    await getDb()
      .update(networkDiagnosticJobs)
      .set({
        status: "failed",
        progress: 100,
        stage: "诊断失败",
        error,
        heartbeatAt: now,
        completedAt: now,
      })
      .where(
        and(
          eq(networkDiagnosticJobs.id, job.id),
          eq(networkDiagnosticJobs.ownerId, agent.ownerId),
          eq(networkDiagnosticJobs.vpsId, agent.vpsId),
          eq(networkDiagnosticJobs.status, "running"),
        ),
      );
    return response({ ok: true });
  }

  const result =
    input?.result &&
    typeof input.result === "object" &&
    !Array.isArray(input.result)
      ? sanitizeStructuredValue(input.result)
      : null;
  if (!result) {
    return response({ error: "诊断结果为空" }, { status: 400 });
  }
  const resultJson = JSON.stringify(result);
  if (new TextEncoder().encode(resultJson).byteLength > 96 * 1024) {
    return response({ error: "诊断结果超过 96 KB 限制" }, { status: 413 });
  }
  const bytesUsed = boundedInteger(input?.bytesUsed, 0, 512 * 1024 ** 2);
  await getDb()
    .update(networkDiagnosticJobs)
    .set({
      status: "succeeded",
      progress: 100,
      stage: "诊断完成",
      resultJson,
      error: "",
      bytesUsed,
      heartbeatAt: now,
      completedAt: now,
    })
    .where(
      and(
        eq(networkDiagnosticJobs.id, job.id),
        eq(networkDiagnosticJobs.ownerId, agent.ownerId),
        eq(networkDiagnosticJobs.vpsId, agent.vpsId),
        eq(networkDiagnosticJobs.status, "running"),
      ),
    );
  return response({ ok: true, bytesUsed });
}

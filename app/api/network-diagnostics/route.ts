import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import {
  networkDiagnosticJobs,
  proxyProfiles,
  resourceItems,
  vpsAgents,
} from "../../../db/schema";
import {
  readJsonBody,
  sameOriginMutation,
  sanitizeSensitiveText,
  sanitizeStructuredValue,
} from "../api-security";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

const SPEED_MODES = ["quick", "standard", "accurate"] as const;
const VPS_MODES = ["standard", "deep"] as const;

function validTarget(value: string) {
  return /^[a-z0-9_-]{1,80}$/i.test(value);
}

function validJobId(value: string) {
  return /^diag_[a-z0-9_-]{1,72}$/i.test(value);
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

function publicJob(row: typeof networkDiagnosticJobs.$inferSelect) {
  let result = null;
  if (row.resultJson) {
    try {
      result = sanitizeStructuredValue(JSON.parse(row.resultJson));
    } catch {}
  }
  return {
    id: row.id,
    targetId: row.targetId,
    connectionMode: row.connectionMode,
    kind: row.kind,
    testMode: row.testMode,
    status: row.status,
    progress: row.progress,
    stage: sanitizeSensitiveText(row.stage, 120),
    result,
    error: sanitizeSensitiveText(row.error, 360),
    bytesUsed: row.bytesUsed,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
  };
}

async function expireStaleJobs(ownerId: string) {
  const db = getDb();
  const now = new Date();
  const pendingCutoff = new Date(now.getTime() - 10 * 60 * 1000).toISOString();
  const runningCutoff = new Date(now.getTime() - 45 * 60 * 1000).toISOString();
  const completedAt = now.toISOString();

  await db
    .update(networkDiagnosticJobs)
    .set({
      status: "failed",
      progress: 100,
      stage: "任务超时",
      error: "VPS 未及时领取诊断任务，请确认服务器在线后重试",
      completedAt,
    })
    .where(
      and(
        eq(networkDiagnosticJobs.ownerId, ownerId),
        eq(networkDiagnosticJobs.status, "pending"),
        lt(networkDiagnosticJobs.createdAt, pendingCutoff),
      ),
    );

  await db
    .update(networkDiagnosticJobs)
    .set({
      status: "failed",
      progress: 100,
      stage: "任务超时",
      error: "后台诊断超过 45 分钟且没有进度心跳，请重新运行",
      completedAt,
    })
    .where(
      and(
        eq(networkDiagnosticJobs.ownerId, ownerId),
        eq(networkDiagnosticJobs.status, "running"),
        lt(networkDiagnosticJobs.heartbeatAt, runningCutoff),
      ),
    );

  await db
    .update(networkDiagnosticJobs)
    .set({
      status: "failed",
      progress: 100,
      stage: "任务超时",
      error: "后台诊断超过 45 分钟且没有进度心跳，请重新运行",
      completedAt,
    })
    .where(
      and(
        eq(networkDiagnosticJobs.ownerId, ownerId),
        eq(networkDiagnosticJobs.status, "running"),
        lt(networkDiagnosticJobs.startedAt, runningCutoff),
        eq(networkDiagnosticJobs.heartbeatAt, ""),
      ),
    );
}

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  await expireStaleJobs(user.id);

  const searchParams = new URL(request.url).searchParams;
  const jobId = searchParams.get("jobId") ?? "";
  const target = searchParams.get("target") ?? "";
  const scope = searchParams.get("scope") ?? "";

  if (jobId) {
    if (!validJobId(jobId)) {
      return noStore({ error: "诊断任务编号不正确" }, { status: 400 });
    }
    const rows = await getDb()
      .select()
      .from(networkDiagnosticJobs)
      .where(
        and(
          eq(networkDiagnosticJobs.ownerId, user.id),
          eq(networkDiagnosticJobs.id, jobId),
        ),
      )
      .limit(1);
    return noStore({ job: rows[0] ? publicJob(rows[0]) : null });
  }

  if (scope === "recent") {
    const rows = await getDb()
      .select()
      .from(networkDiagnosticJobs)
      .where(eq(networkDiagnosticJobs.ownerId, user.id))
      .orderBy(desc(networkDiagnosticJobs.createdAt))
      .limit(24);
    return noStore({ jobs: rows.map(publicJob) });
  }

  if (!validTarget(target)) {
    return noStore({ error: "诊断目标不正确" }, { status: 400 });
  }
  const rows = await getDb()
    .select()
    .from(networkDiagnosticJobs)
    .where(
      and(
        eq(networkDiagnosticJobs.ownerId, user.id),
        eq(networkDiagnosticJobs.targetId, target),
      ),
    )
    .orderBy(desc(networkDiagnosticJobs.createdAt))
    .limit(1);
  return noStore({ job: rows[0] ? publicJob(rows[0]) : null });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  if (!sameOriginMutation(request)) {
    return noStore({ error: "请求来源不正确" }, { status: 403 });
  }
  const parsedBody = await readJsonBody<{
    target?: unknown;
    connectionMode?: unknown;
    kind?: unknown;
    testMode?: unknown;
  }>(request, 4 * 1024);
  if (!parsedBody.ok) {
    return noStore(
      { error: parsedBody.error },
      { status: parsedBody.status },
    );
  }
  const input = parsedBody.value;
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return noStore({ error: "内容格式不正确" }, { status: 400 });
  }
  const target =
    typeof input?.target === "string" ? input.target.trim() : "";
  const connectionMode =
    input?.connectionMode === "proxy" ? "proxy" : "direct";
  const kind = input?.kind === "vps" ? "vps" : "speed";
  const requestedMode =
    typeof input?.testMode === "string" ? input.testMode : "";
  const testMode =
    kind === "vps"
      ? VPS_MODES.includes(requestedMode as (typeof VPS_MODES)[number])
        ? requestedMode
        : "standard"
      : SPEED_MODES.includes(requestedMode as (typeof SPEED_MODES)[number])
        ? requestedMode
        : "quick";

  if (!validTarget(target)) {
    return noStore({ error: "诊断目标不正确" }, { status: 400 });
  }
  if (kind === "vps" && (connectionMode !== "direct" || target !== "vps")) {
    return noStore(
      { error: "VPS 配置与线路体检只能检测已绑定服务器本身" },
      { status: 400 },
    );
  }
  if (connectionMode === "direct" && target !== "vps") {
    const directVps = await getDb()
      .select({ id: resourceItems.id })
      .from(resourceItems)
      .where(
        and(
          eq(resourceItems.id, target),
          eq(resourceItems.ownerId, user.id),
          eq(resourceItems.category, "vps"),
        ),
      )
      .limit(1);
    if (!directVps[0]) {
      return noStore(
        { error: "直连诊断只能检测已登记的 VPS" },
        { status: 400 },
      );
    }
  }
  if (connectionMode === "proxy") {
    const customIsp =
      target === "isp"
        ? [{ id: "isp" }]
        : await getDb()
            .select({ id: resourceItems.id })
            .from(resourceItems)
            .where(
              and(
                eq(resourceItems.id, target),
                eq(resourceItems.ownerId, user.id),
                eq(resourceItems.category, "isp"),
              ),
            )
            .limit(1);
    if (!customIsp[0]) {
      return noStore(
        { error: "链式测速仅用于 ISP 节点；住宅代理只保留低流量 IP 检测" },
        { status: 400 },
      );
    }
  }

  const agents = await getDb()
    .select()
    .from(vpsAgents)
    .where(eq(vpsAgents.ownerId, user.id))
    .limit(1);
  const agent = agents[0];
  if (!agent) {
    return noStore({ error: "请先绑定 VPS 实时监控" }, { status: 409 });
  }

  if (connectionMode === "proxy") {
    const profiles = await getDb()
      .select({ id: proxyProfiles.id })
      .from(proxyProfiles)
      .where(
        and(
          eq(proxyProfiles.ownerId, user.id),
          eq(proxyProfiles.providerId, target),
        ),
      )
      .limit(1);
    if (!profiles[0]) {
      return noStore(
        { error: "请先填写该资源的代理连接信息，再运行链式测速" },
        { status: 409 },
      );
    }
  }

  await expireStaleJobs(user.id);
  const active = await getDb()
    .select()
    .from(networkDiagnosticJobs)
    .where(
      and(
        eq(networkDiagnosticJobs.ownerId, user.id),
        eq(networkDiagnosticJobs.targetId, target),
        eq(networkDiagnosticJobs.connectionMode, connectionMode),
        eq(networkDiagnosticJobs.kind, kind),
        inArray(networkDiagnosticJobs.status, ["pending", "running"]),
      ),
    )
    .orderBy(desc(networkDiagnosticJobs.createdAt))
    .limit(1);
  if (active[0]) {
    return noStore({ job: publicJob(active[0]), reused: true });
  }
  const activeForOwner = await getDb()
    .select({ id: networkDiagnosticJobs.id })
    .from(networkDiagnosticJobs)
    .where(
      and(
        eq(networkDiagnosticJobs.ownerId, user.id),
        inArray(networkDiagnosticJobs.status, ["pending", "running"]),
      ),
    )
    .limit(4);
  if (activeForOwner.length >= 4) {
    return noStore(
      { error: "已有多项后台诊断在运行，请稍后再试" },
      { status: 409 },
    );
  }

  const now = new Date().toISOString();
  const job = {
    id: `diag_${crypto.randomUUID().replaceAll("-", "")}`,
    ownerId: user.id,
    vpsId: agent.vpsId,
    targetId: target,
    connectionMode,
    kind,
    testMode,
    status: "pending",
    progress: 0,
    stage: "等待 VPS 领取任务",
    resultJson: "",
    error: "",
    bytesUsed: 0,
    createdAt: now,
    startedAt: null,
    heartbeatAt: now,
    completedAt: null,
  };
  await getDb().insert(networkDiagnosticJobs).values(job);
  return noStore({ job: publicJob(job) }, { status: 202 });
}

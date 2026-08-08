import { and, desc, eq, gte, inArray, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import {
  proxyCheckJobs,
  proxyProfiles,
  vpsAgents,
} from "../../../db/schema";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

const ACTIVE_JOB_REUSE_MS = 5 * 60 * 1000;
const PROXY_SUCCESS_REUSE_MS = 30 * 1000;

function validTarget(value: string) {
  return /^[a-z0-9_-]{1,80}$/i.test(value);
}

function validJobId(value: string) {
  return /^check_[a-z0-9_-]{1,72}$/i.test(value);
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

function publicJob(row: typeof proxyCheckJobs.$inferSelect) {
  let result = null;
  if (row.resultJson) {
    try {
      result = JSON.parse(row.resultJson);
    } catch {}
  }
  return {
    id: row.id,
    providerId: row.providerId,
    mode: row.mode,
    status: row.status,
    result,
    error: row.error,
    bytesUsed: row.bytesUsed,
    createdAt: row.createdAt,
    completedAt: row.completedAt,
  };
}

async function expireStaleJobs(ownerId: string) {
  const now = new Date();
  const staleCutoff = new Date(now.getTime() - 4 * 60 * 1000).toISOString();
  const db = getDb();
  await db
    .update(proxyCheckJobs)
    .set({
      status: "failed",
      error: "检测任务运行超时，请重新检测",
      completedAt: now.toISOString(),
    })
    .where(
      and(
        eq(proxyCheckJobs.ownerId, ownerId),
        inArray(proxyCheckJobs.mode, ["proxy", "direct"]),
        eq(proxyCheckJobs.status, "running"),
        lt(proxyCheckJobs.startedAt, staleCutoff),
      ),
    );
  await db
    .update(proxyCheckJobs)
    .set({
      status: "failed",
      error: "VPS 未及时领取检测任务，请确认服务器在线后重试",
      completedAt: now.toISOString(),
    })
    .where(
      and(
        eq(proxyCheckJobs.ownerId, ownerId),
        inArray(proxyCheckJobs.mode, ["proxy", "direct"]),
        eq(proxyCheckJobs.status, "pending"),
        lt(proxyCheckJobs.createdAt, staleCutoff),
      ),
    );
}

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  const searchParams = new URL(request.url).searchParams;
  const jobId = searchParams.get("jobId") ?? "";
  const scope = searchParams.get("scope") ?? "";
  const target = searchParams.get("target") ?? "";

  await expireStaleJobs(user.id);

  if (jobId) {
    if (!validJobId(jobId)) {
      return noStore({ error: "检测任务编号不正确" }, { status: 400 });
    }
    const rows = await getDb()
      .select()
      .from(proxyCheckJobs)
      .where(
        and(
          eq(proxyCheckJobs.ownerId, user.id),
          eq(proxyCheckJobs.id, jobId),
        ),
      )
      .limit(1);
    return noStore({ job: rows[0] ? publicJob(rows[0]) : null });
  }

  if (scope === "recent") {
    const rows = await getDb()
      .select()
      .from(proxyCheckJobs)
      .where(
        and(
          eq(proxyCheckJobs.ownerId, user.id),
          inArray(proxyCheckJobs.mode, ["proxy", "direct"]),
        ),
      )
      .orderBy(desc(proxyCheckJobs.createdAt))
      .limit(30);
    return noStore({ jobs: rows.map(publicJob) });
  }

  if (!validTarget(target)) {
    return noStore({ error: "检测目标不正确" }, { status: 400 });
  }
  const rows = await getDb()
    .select()
    .from(proxyCheckJobs)
    .where(
      and(
        eq(proxyCheckJobs.ownerId, user.id),
        eq(proxyCheckJobs.providerId, target),
        inArray(proxyCheckJobs.mode, ["proxy", "direct"]),
      ),
    )
    .orderBy(desc(proxyCheckJobs.createdAt))
    .limit(1);
  return noStore({ job: rows[0] ? publicJob(rows[0]) : null });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  const input = (await request.json().catch(() => null)) as
    | { target?: unknown; mode?: unknown }
    | null;
  const target = typeof input?.target === "string" ? input.target.trim() : "";
  const mode = input?.mode === "direct" ? "direct" : "proxy";
  if (!validTarget(target)) {
    return noStore({ error: "检测目标不正确" }, { status: 400 });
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
  if (mode === "proxy") {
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
      return noStore({ error: "请先填写该资源的代理连接信息" }, { status: 409 });
    }
  }

  await expireStaleJobs(user.id);

  const nowMs = Date.now();
  const activeCutoff = new Date(nowMs - ACTIVE_JOB_REUSE_MS).toISOString();
  if (mode === "direct") {
    const recent = await getDb()
      .select()
      .from(proxyCheckJobs)
      .where(
        and(
          eq(proxyCheckJobs.ownerId, user.id),
          eq(proxyCheckJobs.providerId, target),
          eq(proxyCheckJobs.mode, mode),
          gte(proxyCheckJobs.createdAt, activeCutoff),
          inArray(proxyCheckJobs.status, [
            "pending",
            "running",
            "succeeded",
          ]),
        ),
      )
      .orderBy(desc(proxyCheckJobs.createdAt))
      .limit(1);
    if (recent[0]) {
      return noStore({ job: publicJob(recent[0]), cached: true });
    }
  } else {
    const active = await getDb()
      .select()
      .from(proxyCheckJobs)
      .where(
        and(
          eq(proxyCheckJobs.ownerId, user.id),
          eq(proxyCheckJobs.providerId, target),
          eq(proxyCheckJobs.mode, mode),
          gte(proxyCheckJobs.createdAt, activeCutoff),
          inArray(proxyCheckJobs.status, ["pending", "running"]),
        ),
      )
      .orderBy(desc(proxyCheckJobs.createdAt))
      .limit(1);
    if (active[0]) {
      return noStore({ job: publicJob(active[0]), cached: true });
    }

    const successCutoff = new Date(
      nowMs - PROXY_SUCCESS_REUSE_MS,
    ).toISOString();
    const succeeded = await getDb()
      .select()
      .from(proxyCheckJobs)
      .where(
        and(
          eq(proxyCheckJobs.ownerId, user.id),
          eq(proxyCheckJobs.providerId, target),
          eq(proxyCheckJobs.mode, mode),
          eq(proxyCheckJobs.status, "succeeded"),
          gte(proxyCheckJobs.completedAt, successCutoff),
        ),
      )
      .orderBy(desc(proxyCheckJobs.completedAt))
      .limit(1);
    if (succeeded[0]) {
      return noStore({ job: publicJob(succeeded[0]), cached: true });
    }
  }

  const now = new Date().toISOString();
  const job = {
    id: `check_${crypto.randomUUID().replaceAll("-", "")}`,
    ownerId: user.id,
    vpsId: agent.vpsId,
    providerId: target,
    mode,
    status: "pending",
    resultJson: "",
    error: "",
    bytesUsed: 0,
    createdAt: now,
    startedAt: null,
    completedAt: null,
  };
  await getDb().insert(proxyCheckJobs).values(job);
  return noStore({ job: publicJob(job) }, { status: 202 });
}

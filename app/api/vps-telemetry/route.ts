import { and, asc, desc, eq, gte, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import {
  networkDiagnosticJobs,
  vpsAgents,
  vpsTelemetry,
} from "../../../db/schema";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

type Report = {
  vpsId?: unknown;
  rxBytes?: unknown;
  txBytes?: unknown;
  cpuPermille?: unknown;
  memoryPermille?: unknown;
  diskPermille?: unknown;
  uptimeSeconds?: unknown;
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

function numberValue(value: unknown, max = Number.MAX_SAFE_INTEGER) {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(number)
    ? Math.max(0, Math.min(max, Math.round(number)))
    : null;
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.startsWith("Bearer ")
    ? authorization.slice(7).trim()
    : "";
  const input = (await request.json().catch(() => null)) as Report | null;
  const vpsId =
    typeof input?.vpsId === "string" && /^[a-z0-9_-]{1,32}$/i.test(input.vpsId)
      ? input.vpsId
      : "main";
  if (!token) {
    return NextResponse.json({ error: "缺少上报密钥" }, { status: 401 });
  }

  const agents = await getDb()
    .select()
    .from(vpsAgents)
    .where(eq(vpsAgents.vpsId, vpsId))
    .limit(1);
  const agent = agents[0];
  if (!agent || (await hashToken(token)) !== agent.tokenHash) {
    return NextResponse.json({ error: "上报密钥无效" }, { status: 401 });
  }

  const rxBytes = numberValue(input?.rxBytes);
  const txBytes = numberValue(input?.txBytes);
  const cpuPermille = numberValue(input?.cpuPermille, 1000);
  const memoryPermille = numberValue(input?.memoryPermille, 1000);
  const diskPermille = numberValue(input?.diskPermille, 1000);
  const uptimeSeconds = numberValue(input?.uptimeSeconds, 10 ** 10);
  if (
    rxBytes === null ||
    txBytes === null ||
    cpuPermille === null ||
    memoryPermille === null ||
    diskPermille === null ||
    uptimeSeconds === null
  ) {
    return NextResponse.json({ error: "上报数据不完整" }, { status: 400 });
  }

  const recordedAt = new Date().toISOString();
  const db = getDb();
  await db.batch([
    db
      .insert(vpsTelemetry)
      .values({
        vpsId,
        rxBytes,
        txBytes,
        cpuPermille,
        memoryPermille,
        diskPermille,
        uptimeSeconds,
        recordedAt,
      }),
    db
      .update(vpsAgents)
      .set({ lastSeenAt: recordedAt })
      .where(eq(vpsAgents.vpsId, vpsId)),
  ]);
  if (recordedAt.slice(14, 16) === "00") {
    const retentionCutoff = new Date(
      Date.now() - 32 * 24 * 60 * 60 * 1000,
    ).toISOString();
    await db
      .delete(vpsTelemetry)
      .where(lt(vpsTelemetry.recordedAt, retentionCutoff));
  }

  return NextResponse.json({ ok: true, recordedAt });
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const agents = await getDb()
    .select()
    .from(vpsAgents)
    .where(eq(vpsAgents.ownerId, user.id))
    .limit(1);
  const agent = agents[0];
  const samples = agent
    ? await getDb()
        .select()
        .from(vpsTelemetry)
        .where(
          and(
            eq(vpsTelemetry.vpsId, agent.vpsId),
            gte(vpsTelemetry.recordedAt, start.toISOString()),
          ),
        )
        .orderBy(asc(vpsTelemetry.recordedAt))
    : [];
  const activeDiagnostics = agent
    ? await getDb()
        .select({
          heartbeatAt: networkDiagnosticJobs.heartbeatAt,
          stage: networkDiagnosticJobs.stage,
        })
        .from(networkDiagnosticJobs)
        .where(
          and(
            eq(networkDiagnosticJobs.ownerId, user.id),
            eq(networkDiagnosticJobs.vpsId, agent.vpsId),
            eq(networkDiagnosticJobs.status, "running"),
          ),
        )
        .orderBy(desc(networkDiagnosticJobs.heartbeatAt))
        .limit(1)
    : [];

  let todayRxBytes = 0;
  let todayTxBytes = 0;
  const history: Array<{ recordedAt: string; usedGb: number }> = [];
  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1];
    const current = samples[index];
    const previousTotal = previous.rxBytes + previous.txBytes;
    const currentTotal = current.rxBytes + current.txBytes;
    if (previousTotal <= 0 || currentTotal <= 0) continue;
    const rxDelta =
      current.rxBytes >= previous.rxBytes
        ? current.rxBytes - previous.rxBytes
        : current.rxBytes;
    const txDelta =
      current.txBytes >= previous.txBytes
        ? current.txBytes - previous.txBytes
        : current.txBytes;
    const delta = rxDelta + txDelta;
    todayRxBytes += rxDelta;
    todayTxBytes += txDelta;
    history.push({
      recordedAt: current.recordedAt,
      usedGb: delta / 1024 ** 3,
    });
  }

  const latest = samples.at(-1) ?? null;
  const fresh =
    latest !== null &&
    now.getTime() - new Date(latest.recordedAt).getTime() < 3 * 60 * 1000;
  const diagnostic = activeDiagnostics[0] ?? null;
  const diagnosticFresh =
    Boolean(diagnostic?.heartbeatAt) &&
    now.getTime() - new Date(diagnostic?.heartbeatAt ?? 0).getTime() <
      3 * 60 * 1000;
  const lastSeenCandidates = [
    agent?.lastSeenAt,
    latest?.recordedAt,
    diagnosticFresh ? diagnostic?.heartbeatAt : null,
  ]
    .filter((value): value is string => Boolean(value))
    .sort();

  return NextResponse.json(
    {
      connected: Boolean(agent),
      online: fresh || diagnosticFresh,
      diagnosticRunning: diagnosticFresh,
      diagnosticStage: diagnosticFresh ? diagnostic?.stage ?? "" : "",
      latest: latest
        ? {
            cpuPercent: latest.cpuPermille / 10,
            memoryPercent: latest.memoryPermille / 10,
            diskPercent: latest.diskPermille / 10,
            uptimeSeconds: latest.uptimeSeconds,
            recordedAt: latest.recordedAt,
          }
        : null,
      lastSeenAt: lastSeenCandidates.at(-1) ?? null,
      todayGb: (todayRxBytes + todayTxBytes) / 1024 ** 3,
      todayRxGb: todayRxBytes / 1024 ** 3,
      todayTxGb: todayTxBytes / 1024 ** 3,
      history,
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

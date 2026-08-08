import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { proxyCheckJobs, proxyProfiles, vpsAgents } from "../../../db/schema";
import {
  CountryProbeInputError,
  createCountryProbeConfig,
  parseCountryProbeConfig,
  parseCountryProbeStoredJson,
  type CountryProbeStoredResult,
} from "../../country-probe-core";
import {
  readJsonBody,
  sameOriginMutation,
  sanitizeSensitiveText,
} from "../api-security";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

const COUNTRY_JOB_ID = /^country_[a-f0-9]{32}$/;
const COUNTRY_JOB_TIMEOUT_MS = 15 * 60 * 1000;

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

function storedResult(value: unknown): CountryProbeStoredResult | null {
  if (!value || typeof value !== "object") return null;
  const result = value as Partial<CountryProbeStoredResult>;
  return result.kind === "country-probe-result" && result.version === 1
    ? (result as CountryProbeStoredResult)
    : null;
}

function publicJob(row: typeof proxyCheckJobs.$inferSelect) {
  const stored = parseCountryProbeStoredJson(row.resultJson);
  const config = parseCountryProbeConfig(stored);
  const result = storedResult(stored);
  return {
    id: row.id,
    providerId: "dataimpulse",
    status: row.status,
    countries:
      config?.countries ??
      result?.countries.map((entry) => entry.countryCode) ??
      [],
    result,
    error: sanitizeSensitiveText(row.error, 240),
    bytesUsed: row.bytesUsed,
    budgetBytes:
      config?.totalBudgetBytes ??
      result?.budgetBytes ??
      null,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
  };
}

async function expireStaleJobs(ownerId: string) {
  const completedAt = new Date().toISOString();
  const cutoff = new Date(Date.now() - COUNTRY_JOB_TIMEOUT_MS).toISOString();
  await getDb()
    .update(proxyCheckJobs)
    .set({
      status: "failed",
      error: "十国出口体检超时，请确认 VPS 在线后重新检测",
      completedAt,
    })
    .where(
      and(
        eq(proxyCheckJobs.ownerId, ownerId),
        eq(proxyCheckJobs.mode, "country"),
        inArray(proxyCheckJobs.status, ["pending", "running"]),
        lt(proxyCheckJobs.createdAt, cutoff),
      ),
    );
}

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  await expireStaleJobs(user.id);

  const searchParams = new URL(request.url).searchParams;
  const jobId = searchParams.get("jobId") ?? "";
  const scope = searchParams.get("scope") ?? "";
  if (jobId && !COUNTRY_JOB_ID.test(jobId)) {
    return noStore({ error: "体检任务编号不正确" }, { status: 400 });
  }

  if (jobId) {
    const rows = await getDb()
      .select()
      .from(proxyCheckJobs)
      .where(
        and(
          eq(proxyCheckJobs.id, jobId),
          eq(proxyCheckJobs.ownerId, user.id),
          eq(proxyCheckJobs.mode, "country"),
        ),
      )
      .limit(1);
    return noStore({ job: rows[0] ? publicJob(rows[0]) : null });
  }

  const rows = await getDb()
    .select()
    .from(proxyCheckJobs)
    .where(
      and(
        eq(proxyCheckJobs.ownerId, user.id),
        eq(proxyCheckJobs.mode, "country"),
      ),
    )
    .orderBy(desc(proxyCheckJobs.createdAt))
    .limit(scope === "recent" ? 10 : 1);
  return scope === "recent"
    ? noStore({ jobs: rows.map(publicJob) })
    : noStore({ job: rows[0] ? publicJob(rows[0]) : null });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  if (!sameOriginMutation(request)) {
    return noStore({ error: "请求来源不正确" }, { status: 403 });
  }
  const parsedBody = await readJsonBody<Record<string, unknown>>(
    request,
    4 * 1024,
  );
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

  let config;
  try {
    config = createCountryProbeConfig(input?.countries, {
      totalBudgetBytes: input?.totalBudgetBytes,
      concurrency: input?.concurrency,
    });
  } catch (error) {
    const message =
      error instanceof CountryProbeInputError
        ? error.message
        : "国家列表格式不正确";
    return noStore({ error: message }, { status: 400 });
  }

  const [agents, profiles] = await Promise.all([
    getDb()
      .select({ vpsId: vpsAgents.vpsId })
      .from(vpsAgents)
      .where(eq(vpsAgents.ownerId, user.id))
      .limit(1),
    getDb()
      .select({ id: proxyProfiles.id })
      .from(proxyProfiles)
      .where(
        and(
          eq(proxyProfiles.ownerId, user.id),
          eq(proxyProfiles.providerId, "dataimpulse"),
        ),
      )
      .limit(1),
  ]);
  if (!agents[0]) {
    return noStore({ error: "请先绑定 VPS 实时监控" }, { status: 409 });
  }
  if (!profiles[0]) {
    return noStore(
      { error: "请先填写 DataImpulse 代理连接信息" },
      { status: 409 },
    );
  }

  await expireStaleJobs(user.id);
  const active = await getDb()
    .select()
    .from(proxyCheckJobs)
    .where(
      and(
        eq(proxyCheckJobs.ownerId, user.id),
        eq(proxyCheckJobs.mode, "country"),
        inArray(proxyCheckJobs.status, ["pending", "running"]),
      ),
    )
    .orderBy(desc(proxyCheckJobs.createdAt))
    .limit(1);
  if (active[0]) {
    const activeConfig = parseCountryProbeConfig(
      parseCountryProbeStoredJson(active[0].resultJson),
    );
    const sameCountries =
      activeConfig?.countries.join(",") === config.countries.join(",");
    if (sameCountries) {
      return noStore({ job: publicJob(active[0]), cached: true });
    }
    return noStore(
      {
        error: "已有十国出口体检在后台运行，请完成后再发起新任务",
        job: publicJob(active[0]),
      },
      { status: 409 },
    );
  }

  const now = new Date().toISOString();
  const job = {
    id: `country_${crypto.randomUUID().replaceAll("-", "")}`,
    ownerId: user.id,
    vpsId: agents[0].vpsId,
    providerId: "dataimpulse",
    mode: "country",
    status: "pending",
    resultJson: JSON.stringify(config),
    error: "",
    bytesUsed: 0,
    createdAt: now,
    startedAt: null,
    completedAt: null,
  };
  await getDb().insert(proxyCheckJobs).values(job);
  return noStore({ job: publicJob(job) }, { status: 202 });
}

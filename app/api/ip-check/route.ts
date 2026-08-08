import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { proxyCheckJobs } from "../../../db/schema";
import { lookupIpIntelligence } from "../../ip-intelligence";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

type CloudflareRequest = Request & {
  cf?: {
    asn?: number;
    asOrganization?: string;
    country?: string;
    region?: string;
    city?: string;
    timezone?: string;
  };
};

function validIp(value: string) {
  if (!value || value.length > 64 || !/^[0-9a-f:.]+$/i.test(value)) {
    return false;
  }
  if (value.includes(":")) return /^[0-9a-f:]+$/i.test(value);
  const parts = value.split(".");
  return (
    parts.length === 4 &&
    parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
  );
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

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });

  const url = new URL(request.url);
  const requestedIp = (url.searchParams.get("ip") ?? "").trim();
  const currentIp =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("cf-connecting-ipv6") ??
    "";
  const ip = requestedIp || currentIp;
  if (!validIp(ip)) {
    return noStore(
      { error: requestedIp ? "IP 地址格式不正确" : "暂时无法读取当前网络 IP" },
      { status: 400 },
    );
  }

  const now = new Date().toISOString();
  const providerId = requestedIp ? "manual-ip" : "current-network";
  const job = {
    id: `check_${crypto.randomUUID().replaceAll("-", "")}`,
    ownerId: user.id,
    vpsId: "web",
    providerId,
    mode: requestedIp ? "manual" : "current",
    status: "running",
    resultJson: "",
    error: "",
    bytesUsed: 0,
    createdAt: now,
    startedAt: now,
    completedAt: null,
  };
  await getDb().insert(proxyCheckJobs).values(job);

  const cf = (request as CloudflareRequest).cf;
  try {
    const result = await lookupIpIntelligence(ip, {
      countryCode: requestedIp ? "" : cf?.country,
      region: requestedIp ? "" : cf?.region,
      city: requestedIp ? "" : cf?.city,
      timezone: requestedIp ? "" : cf?.timezone,
      asn:
        !requestedIp && typeof cf?.asn === "number" ? `AS${cf.asn}` : "",
      organization: requestedIp ? "" : cf?.asOrganization,
    });
    const completedAt = new Date().toISOString();
    await getDb()
      .update(proxyCheckJobs)
      .set({
        status: "succeeded",
        resultJson: JSON.stringify(result),
        completedAt,
      })
      .where(eq(proxyCheckJobs.id, job.id));
    return noStore({
      result,
      target: requestedIp ? "custom" : "current",
      job: {
        ...job,
        status: "succeeded",
        result,
        completedAt,
      },
    });
  } catch {
    const completedAt = new Date().toISOString();
    const error = "多数据源暂时无法完成检测";
    await getDb()
      .update(proxyCheckJobs)
      .set({ status: "failed", error, completedAt })
      .where(eq(proxyCheckJobs.id, job.id));
    return noStore(
      {
        error,
        job: { ...job, status: "failed", error, completedAt },
      },
      { status: 502 },
    );
  }
}

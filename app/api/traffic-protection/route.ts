import { and, count, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { trafficProtectionPolicies } from "../../../db/schema";
import { readJsonBody, sameOriginMutation } from "../api-security";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

const MODES = new Set(["guarded", "standard", "observe"]);

type PolicyInput = {
  resourceId?: unknown;
  mode?: unknown;
  enabled?: unknown;
  sessionLimitMb?: unknown;
  dailyLimitMb?: unknown;
  packageLimitMb?: unknown;
  warningThresholds?: unknown;
  hardStop?: unknown;
};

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

function textValue(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function optionalLimit(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 1_000_000_000
  ) {
    return undefined;
  }
  return value;
}

function parseThresholds(value: unknown) {
  const candidates = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(",")
      : [];
  const thresholds = [
    ...new Set(
      candidates
        .map((item) =>
          typeof item === "number" ? item : Number.parseInt(String(item), 10),
        )
        .filter(
          (item) => Number.isSafeInteger(item) && item >= 1 && item <= 99,
        ),
    ),
  ]
    .sort((left, right) => left - right)
    .slice(0, 5);
  return thresholds.length > 0 ? thresholds.join(",") : "50,80,95";
}

function serializePolicy(
  policy: typeof trafficProtectionPolicies.$inferSelect,
) {
  return {
    ...policy,
    warningThresholds: policy.warningThresholds
      .split(",")
      .map((item) => Number.parseInt(item, 10))
      .filter((item) => Number.isSafeInteger(item)),
  };
}

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });

  const resourceId = textValue(
    new URL(request.url).searchParams.get("resourceId"),
    80,
  );
  const policies = await getDb()
    .select()
    .from(trafficProtectionPolicies)
    .where(
      resourceId
        ? and(
            eq(trafficProtectionPolicies.ownerId, user.id),
            eq(trafficProtectionPolicies.resourceId, resourceId),
          )
        : eq(trafficProtectionPolicies.ownerId, user.id),
    );

  return noStore({ policies: policies.map(serializePolicy) });
}

export async function PUT(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  if (!sameOriginMutation(request)) {
    return noStore({ error: "请求来源不正确" }, { status: 403 });
  }

  const parsedBody = await readJsonBody<PolicyInput>(request, 8 * 1024);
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

  const resourceId = textValue(input.resourceId, 80);
  const mode = textValue(input.mode, 24) || "guarded";
  const sessionLimitMb = optionalLimit(input.sessionLimitMb);
  const dailyLimitMb = optionalLimit(input.dailyLimitMb);
  const packageLimitMb = optionalLimit(input.packageLimitMb);
  if (
    !resourceId ||
    !MODES.has(mode) ||
    sessionLimitMb === undefined ||
    dailyLimitMb === undefined ||
    packageLimitMb === undefined
  ) {
    return noStore(
      { error: "请检查资源、保护模式和流量上限" },
      { status: 400 },
    );
  }

  const existing = await getDb()
    .select()
    .from(trafficProtectionPolicies)
    .where(
      and(
        eq(trafficProtectionPolicies.ownerId, user.id),
        eq(trafficProtectionPolicies.resourceId, resourceId),
      ),
    )
    .limit(1);
  const now = new Date().toISOString();
  const values = {
    mode,
    enabled: input.enabled !== false,
    sessionLimitMb,
    dailyLimitMb,
    packageLimitMb,
    warningThresholds: parseThresholds(input.warningThresholds),
    hardStop: input.hardStop !== false,
    updatedAt: now,
  };

  if (existing[0]) {
    await getDb()
      .update(trafficProtectionPolicies)
      .set(values)
      .where(
        and(
          eq(trafficProtectionPolicies.id, existing[0].id),
          eq(trafficProtectionPolicies.ownerId, user.id),
        ),
      );
  } else {
    const totals = await getDb()
      .select({ value: count() })
      .from(trafficProtectionPolicies)
      .where(eq(trafficProtectionPolicies.ownerId, user.id));
    if ((totals[0]?.value ?? 0) >= 500) {
      return noStore(
        { error: "保护策略已达到安全上限" },
        { status: 409 },
      );
    }
    await getDb()
      .insert(trafficProtectionPolicies)
      .values({
        id: `guard_${crypto.randomUUID()}`,
        ownerId: user.id,
        resourceId,
        ...values,
      });
  }

  const saved = await getDb()
    .select()
    .from(trafficProtectionPolicies)
    .where(
      and(
        eq(trafficProtectionPolicies.ownerId, user.id),
        eq(trafficProtectionPolicies.resourceId, resourceId),
      ),
    )
    .limit(1);
  return noStore({ policy: serializePolicy(saved[0]) });
}

export async function DELETE(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  if (!sameOriginMutation(request)) {
    return noStore({ error: "请求来源不正确" }, { status: 403 });
  }

  const resourceId = textValue(
    new URL(request.url).searchParams.get("resourceId"),
    80,
  );
  if (!resourceId) {
    return noStore({ error: "缺少资源编号" }, { status: 400 });
  }

  await getDb()
    .delete(trafficProtectionPolicies)
    .where(
      and(
        eq(trafficProtectionPolicies.ownerId, user.id),
        eq(trafficProtectionPolicies.resourceId, resourceId),
      ),
    );
  return noStore({ ok: true, resourceId });
}

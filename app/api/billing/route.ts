import { and, count, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { billingEntries } from "../../../db/schema";
import { readJsonBody, sameOriginMutation } from "../api-security";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

const CATEGORIES = new Set([
  "residential",
  "isp",
  "vps",
  "vpn",
  "subscription",
]);

type BillingInput = {
  id?: unknown;
  resourceId?: unknown;
  category?: unknown;
  provider?: unknown;
  productName?: unknown;
  amountMinor?: unknown;
  currency?: unknown;
  trafficMb?: unknown;
  billingCycle?: unknown;
  paymentMethod?: unknown;
  purchasedAt?: unknown;
  startsAt?: unknown;
  expiresAt?: unknown;
  autoRenew?: unknown;
  note?: unknown;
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

function integerValue(
  value: unknown,
  { min = 0, max = 1_000_000_000_000 }: { min?: number; max?: number } = {},
) {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return null;
  return value >= min && value <= max ? value : null;
}

function optionalInteger(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  return integerValue(value);
}

function optionalIsoDate(value: unknown) {
  const raw = textValue(value, 64);
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function requiredIsoDate(value: unknown, fallback: string) {
  if (value === null || value === undefined || value === "") return fallback;
  return optionalIsoDate(value);
}

function parseInput(input: BillingInput, ownerId: string, id: string) {
  const category = textValue(input.category, 32);
  const productName = textValue(input.productName, 120);
  const amountMinor = integerValue(input.amountMinor);
  const currency = textValue(input.currency, 3).toUpperCase();
  const now = new Date().toISOString();
  const purchasedAt = requiredIsoDate(input.purchasedAt, now);

  if (
    !CATEGORIES.has(category) ||
    !productName ||
    amountMinor === null ||
    !/^[A-Z]{3}$/.test(currency) ||
    !purchasedAt
  ) {
    return null;
  }

  return {
    id,
    ownerId,
    resourceId: textValue(input.resourceId, 80),
    category,
    provider: textValue(input.provider, 100),
    productName,
    amountMinor,
    currency,
    trafficMb: optionalInteger(input.trafficMb),
    billingCycle: textValue(input.billingCycle, 40) || "one_time",
    paymentMethod: textValue(input.paymentMethod, 100),
    purchasedAt,
    startsAt: optionalIsoDate(input.startsAt),
    expiresAt: optionalIsoDate(input.expiresAt),
    autoRenew: input.autoRenew === true,
    note: textValue(input.note, 1000),
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });

  const includeArchived =
    new URL(request.url).searchParams.get("includeArchived") === "true";
  const where = includeArchived
    ? eq(billingEntries.ownerId, user.id)
    : and(
        eq(billingEntries.ownerId, user.id),
        isNull(billingEntries.archivedAt),
      );
  const entries = await getDb()
    .select()
    .from(billingEntries)
    .where(where)
    .orderBy(desc(billingEntries.purchasedAt));

  return noStore({ entries });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  if (!sameOriginMutation(request)) {
    return noStore({ error: "请求来源不正确" }, { status: 403 });
  }

  const parsedBody = await readJsonBody<BillingInput>(request, 16 * 1024);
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

  const entry = parseInput(
    input,
    user.id,
    `bill_${crypto.randomUUID()}`,
  );
  if (!entry) {
    return noStore(
      { error: "请检查分类、名称、金额、币种和日期" },
      { status: 400 },
    );
  }

  const totals = await getDb()
    .select({ value: count() })
    .from(billingEntries)
    .where(eq(billingEntries.ownerId, user.id));
  if ((totals[0]?.value ?? 0) >= 5_000) {
    return noStore(
      { error: "账单记录已达到 5000 条安全上限，请联系管理员清理历史数据" },
      { status: 409 },
    );
  }

  await getDb().insert(billingEntries).values(entry);
  return noStore({ entry }, { status: 201 });
}

export async function PUT(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  if (!sameOriginMutation(request)) {
    return noStore({ error: "请求来源不正确" }, { status: 403 });
  }

  const parsedBody = await readJsonBody<BillingInput>(request, 16 * 1024);
  if (!parsedBody.ok) {
    return noStore(
      { error: parsedBody.error },
      { status: parsedBody.status },
    );
  }
  const input = parsedBody.value;
  const id = textValue(input?.id, 80);
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    !/^bill_[a-z0-9-]+$/i.test(id)
  ) {
    return noStore({ error: "账单编号不正确" }, { status: 400 });
  }

  const existing = await getDb()
    .select()
    .from(billingEntries)
    .where(
      and(eq(billingEntries.id, id), eq(billingEntries.ownerId, user.id)),
    )
    .limit(1);
  if (!existing[0]) {
    return noStore({ error: "没有找到这笔账单" }, { status: 404 });
  }

  const parsed = parseInput(input, user.id, id);
  if (!parsed) {
    return noStore(
      { error: "请检查分类、名称、金额、币种和日期" },
      { status: 400 },
    );
  }
  const entry = {
    ...parsed,
    archivedAt: existing[0].archivedAt,
    createdAt: existing[0].createdAt,
  };

  await getDb()
    .update(billingEntries)
    .set({
      resourceId: entry.resourceId,
      category: entry.category,
      provider: entry.provider,
      productName: entry.productName,
      amountMinor: entry.amountMinor,
      currency: entry.currency,
      trafficMb: entry.trafficMb,
      billingCycle: entry.billingCycle,
      paymentMethod: entry.paymentMethod,
      purchasedAt: entry.purchasedAt,
      startsAt: entry.startsAt,
      expiresAt: entry.expiresAt,
      autoRenew: entry.autoRenew,
      note: entry.note,
      updatedAt: entry.updatedAt,
    })
    .where(
      and(eq(billingEntries.id, id), eq(billingEntries.ownerId, user.id)),
    );

  return noStore({ entry });
}

export async function PATCH(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  if (!sameOriginMutation(request)) {
    return noStore({ error: "请求来源不正确" }, { status: 403 });
  }

  const parsedBody = await readJsonBody<{
    id?: unknown;
    archived?: unknown;
  }>(request, 4 * 1024);
  if (!parsedBody.ok) {
    return noStore(
      { error: parsedBody.error },
      { status: parsedBody.status },
    );
  }
  const input = parsedBody.value;
  const id = textValue(input?.id, 80);
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    !/^bill_[a-z0-9-]+$/i.test(id) ||
    typeof input?.archived !== "boolean"
  ) {
    return noStore({ error: "账单操作不正确" }, { status: 400 });
  }

  const archivedAt = input.archived ? new Date().toISOString() : null;
  await getDb()
    .update(billingEntries)
    .set({ archivedAt, updatedAt: new Date().toISOString() })
    .where(
      and(eq(billingEntries.id, id), eq(billingEntries.ownerId, user.id)),
    );

  return noStore({ ok: true, id, archivedAt });
}

export async function DELETE(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  if (!sameOriginMutation(request)) {
    return noStore({ error: "请求来源不正确" }, { status: 403 });
  }

  const id = textValue(new URL(request.url).searchParams.get("id"), 80);
  if (!/^bill_[a-z0-9-]+$/i.test(id)) {
    return noStore({ error: "账单编号不正确" }, { status: 400 });
  }

  const archivedAt = new Date().toISOString();
  await getDb()
    .update(billingEntries)
    .set({ archivedAt, updatedAt: archivedAt })
    .where(
      and(eq(billingEntries.id, id), eq(billingEntries.ownerId, user.id)),
    );
  return noStore({ ok: true, id, archivedAt });
}

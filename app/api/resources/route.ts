import { and, asc, count, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { connectionImports, resourceArchives, resourceItems } from "../../../db/schema";
import { getSessionUser, type SessionUser } from "../../session";

export const dynamic = "force-dynamic";

const CATEGORIES = new Set([
  "residential",
  "isp",
  "vps",
  "vpn",
  "subscription",
]);

const BUILT_INS: Record<string, { category: string; name: string }> = {
  kookeey: { category: "residential", name: "Kookeey" },
  dataimpulse: { category: "residential", name: "DataImpulse" },
  isp: { category: "isp", name: "Proxy-Seller ISP" },
  vps: { category: "vps", name: "TXwd · LA Ryzen" },
  cloudflare: { category: "subscription", name: "Cloudflare R2" },
};

type ResourceInput = {
  id?: unknown;
  category?: unknown;
  name?: unknown;
  provider?: unknown;
  typeLabel?: unknown;
  status?: unknown;
  primaryLabel?: unknown;
  primaryValue?: unknown;
  secondaryLabel?: unknown;
  secondaryValue?: unknown;
  priceLabel?: unknown;
  purchaseUrl?: unknown;
  note?: unknown;
};

function textValue(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function safeUrl(value: unknown) {
  const raw = textValue(value, 500);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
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

async function authorized() {
  return getSessionUser();
}

async function visibleBuiltInCount(category: string, user: SessionUser) {
  const archived = await getDb()
    .select()
    .from(resourceArchives)
    .where(eq(resourceArchives.ownerId, user.id));
  const archivedIds = new Set(archived.map((item) => item.resourceId));
  return Object.entries(BUILT_INS).filter(
    ([id, item]) =>
      item.category === category &&
      !archivedIds.has(id) &&
      (user.role === "owner" || id === "vps"),
  ).length;
}

function parseInput(input: ResourceInput, id: string, ownerId: string) {
  const category = textValue(input.category, 32);
  const name = textValue(input.name, 100);
  if (!CATEGORIES.has(category) || !name) return null;
  const now = new Date().toISOString();
  return {
    id,
    ownerId,
    category,
    name,
    provider: textValue(input.provider, 100),
    typeLabel: textValue(input.typeLabel, 100),
    status: textValue(input.status, 32) || "active",
    primaryLabel: textValue(input.primaryLabel, 60),
    primaryValue: textValue(input.primaryValue, 160),
    secondaryLabel: textValue(input.secondaryLabel, 60),
    secondaryValue: textValue(input.secondaryValue, 160),
    priceLabel: textValue(input.priceLabel, 100),
    purchaseUrl: safeUrl(input.purchaseUrl),
    note: textValue(input.note, 1000),
    createdAt: now,
    updatedAt: now,
  };
}

export async function GET() {
  const user = await authorized();
  if (!user) {
    return noStore({ error: "请先登录" }, { status: 401 });
  }

  const [items, archived] = await Promise.all([
    getDb()
      .select()
      .from(resourceItems)
      .where(eq(resourceItems.ownerId, user.id))
      .orderBy(asc(resourceItems.createdAt)),
    getDb()
      .select()
      .from(resourceArchives)
      .where(eq(resourceArchives.ownerId, user.id)),
  ]);
  return noStore({
    items,
    archivedBuiltIns: archived.map((item) => item.resourceId),
  });
}

export async function POST(request: Request) {
  const user = await authorized();
  if (!user) {
    return noStore({ error: "请先登录" }, { status: 401 });
  }

  const input = (await request.json().catch(() => null)) as ResourceInput | null;
  if (!input) return noStore({ error: "内容格式不正确" }, { status: 400 });
  const id = `custom_${crypto.randomUUID()}`;
  const item = parseInput(input, id, user.id);
  if (!item) return noStore({ error: "请填写分类和名称" }, { status: 400 });

  const rows = await getDb()
    .select({ value: count() })
    .from(resourceItems)
    .where(
      and(
        eq(resourceItems.ownerId, user.id),
        eq(resourceItems.category, item.category),
      ),
    );
  const current =
    (rows[0]?.value ?? 0) + (await visibleBuiltInCount(item.category, user));
  if (current >= 99) {
    return noStore({ error: "这个分类已经达到 99 项" }, { status: 409 });
  }

  await getDb().insert(resourceItems).values(item);
  return noStore({ item }, { status: 201 });
}

export async function PUT(request: Request) {
  const user = await authorized();
  if (!user) {
    return noStore({ error: "请先登录" }, { status: 401 });
  }

  const input = (await request.json().catch(() => null)) as ResourceInput | null;
  const id = textValue(input?.id, 80);
  if (!input || !/^custom_[a-z0-9-]+$/i.test(id)) {
    return noStore({ error: "项目编号不正确" }, { status: 400 });
  }
  const item = parseInput(input, id, user.id);
  if (!item) return noStore({ error: "请填写分类和名称" }, { status: 400 });

  const db = getDb();
  const existing = await db
    .select({ category: resourceItems.category })
    .from(resourceItems)
    .where(
      and(eq(resourceItems.id, id), eq(resourceItems.ownerId, user.id)),
    )
    .limit(1);
  if (!existing[0]) {
    return noStore({ error: "没有找到这个项目" }, { status: 404 });
  }
  if (existing[0].category !== item.category) {
    const rows = await db
      .select({ value: count() })
      .from(resourceItems)
      .where(
        and(
          eq(resourceItems.ownerId, user.id),
          eq(resourceItems.category, item.category),
        ),
      );
    const current =
      (rows[0]?.value ?? 0) +
      (await visibleBuiltInCount(item.category, user));
    if (current >= 99) {
      return noStore({ error: "这个分类已经达到 99 项" }, { status: 409 });
    }
  }

  await db
    .update(resourceItems)
    .set({
      category: item.category,
      name: item.name,
      provider: item.provider,
      typeLabel: item.typeLabel,
      status: item.status,
      primaryLabel: item.primaryLabel,
      primaryValue: item.primaryValue,
      secondaryLabel: item.secondaryLabel,
      secondaryValue: item.secondaryValue,
      priceLabel: item.priceLabel,
      purchaseUrl: item.purchaseUrl,
      note: item.note,
      updatedAt: item.updatedAt,
    })
    .where(
      and(eq(resourceItems.id, id), eq(resourceItems.ownerId, user.id)),
    );
  return noStore({ item });
}

export async function DELETE(request: Request) {
  const user = await authorized();
  if (!user) {
    return noStore({ error: "请先登录" }, { status: 401 });
  }

  const id = textValue(new URL(request.url).searchParams.get("id"), 80);
  if (!/^custom_[a-z0-9-]+$/i.test(id)) {
    return noStore({ error: "项目编号不正确" }, { status: 400 });
  }
  await getDb()
    .delete(resourceItems)
    .where(
      and(eq(resourceItems.id, id), eq(resourceItems.ownerId, user.id)),
    );
  await getDb()
    .delete(connectionImports)
    .where(
      and(
        eq(connectionImports.resourceId, id),
        eq(connectionImports.ownerId, user.id),
      ),
    );
  return noStore({ ok: true });
}

export async function PATCH(request: Request) {
  const user = await authorized();
  if (!user) {
    return noStore({ error: "请先登录" }, { status: 401 });
  }

  const input = (await request.json().catch(() => null)) as {
    resourceId?: unknown;
    archived?: unknown;
  } | null;
  const resourceId = textValue(input?.resourceId, 32);
  if (!BUILT_INS[resourceId] || typeof input?.archived !== "boolean") {
    return noStore({ error: "预置项目编号不正确" }, { status: 400 });
  }
  if (user.role !== "owner" && resourceId !== "vps") {
    return noStore({ error: "当前账号没有预置项目" }, { status: 403 });
  }

  if (input.archived) {
    await getDb()
      .insert(resourceArchives)
      .values({
        id: `${user.id}:${resourceId}`,
        ownerId: user.id,
        resourceId,
        archivedAt: new Date().toISOString(),
      })
      .onConflictDoNothing();
  } else {
    await getDb()
      .delete(resourceArchives)
      .where(
        and(
          eq(resourceArchives.ownerId, user.id),
          eq(resourceArchives.resourceId, resourceId),
        ),
      );
  }

  return noStore({
    ok: true,
    resourceId,
    archived: input.archived,
  });
}

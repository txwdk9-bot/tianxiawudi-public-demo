import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { resourceRecords } from "../../../db/schema";
import { decryptSecret, encryptSecret } from "../../crypto-secrets";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

const BUILT_IN_IDS = new Set([
  "kookeey",
  "dataimpulse",
  "isp",
  "vps",
  "vpn",
  "cloudflare",
]);

function validResourceId(value: string) {
  return BUILT_IN_IDS.has(value) || /^custom_[a-z0-9-]+$/i.test(value);
}

type RecordInput = {
  resourceId?: unknown;
  note?: unknown;
  account?: unknown;
  password?: unknown;
  subscriptionAccount?: unknown;
  paymentMethod?: unknown;
  subscriptionCycle?: unknown;
  isLongTerm?: unknown;
  autoRenew?: unknown;
};

function textValue(value: unknown, maxLength: number) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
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
  if (!user) {
    return noStore({ error: "请先登录" }, { status: 401 });
  }

  const resourceId = new URL(request.url).searchParams.get("id") ?? "";
  if (!validResourceId(resourceId)) {
    return noStore({ error: "资源编号不正确" }, { status: 400 });
  }

  const rows = await getDb()
    .select()
    .from(resourceRecords)
    .where(
      and(
        eq(resourceRecords.ownerId, user.id),
        eq(resourceRecords.resourceId, resourceId),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return noStore({ record: null });

  return noStore({
    record: {
      resourceId: row.resourceId,
      note: row.note,
      account: await decryptSecret(row.accountEncrypted),
      subscriptionAccount: row.subscriptionAccount,
      paymentMethod: row.paymentMethod,
      subscriptionCycle: row.subscriptionCycle,
      isLongTerm: row.isLongTerm,
      autoRenew: row.autoRenew,
      updatedAt: row.updatedAt,
    },
  });
}

export async function PUT(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return noStore({ error: "请先登录" }, { status: 401 });
  }

  const input = (await request.json().catch(() => null)) as RecordInput | null;
  const resourceId = textValue(input?.resourceId, 80);
  if (!validResourceId(resourceId)) {
    return noStore({ error: "资源编号不正确" }, { status: 400 });
  }

  const account = textValue(input?.account, 300);
  const password = textValue(input?.password, 500);
  const record = {
    id: `${user.id}:${resourceId}`,
    ownerId: user.id,
    resourceId,
    note: textValue(input?.note, 1000),
    accountEncrypted: await encryptSecret(account),
    passwordEncrypted: await encryptSecret(password),
    subscriptionAccount: textValue(input?.subscriptionAccount, 160),
    paymentMethod: textValue(input?.paymentMethod, 100),
    subscriptionCycle: textValue(input?.subscriptionCycle, 80),
    isLongTerm: input?.isLongTerm === true,
    autoRenew: input?.autoRenew === true,
    updatedAt: new Date().toISOString(),
  };

  await getDb()
    .insert(resourceRecords)
    .values(record)
    .onConflictDoUpdate({
      target: resourceRecords.id,
      set: {
        note: record.note,
        accountEncrypted: record.accountEncrypted,
        passwordEncrypted: record.passwordEncrypted,
        subscriptionAccount: record.subscriptionAccount,
        paymentMethod: record.paymentMethod,
        subscriptionCycle: record.subscriptionCycle,
        isLongTerm: record.isLongTerm,
        autoRenew: record.autoRenew,
        updatedAt: record.updatedAt,
      },
    });

  return noStore({
    ok: true,
    record: {
      resourceId,
      note: record.note,
      account,
      subscriptionAccount: record.subscriptionAccount,
      paymentMethod: record.paymentMethod,
      subscriptionCycle: record.subscriptionCycle,
      isLongTerm: record.isLongTerm,
      autoRenew: record.autoRenew,
      updatedAt: record.updatedAt,
    },
  });
}

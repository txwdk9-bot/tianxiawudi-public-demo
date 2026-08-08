import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { resourceRecords } from "../../../db/schema";
import { decryptSecret } from "../../crypto-secrets";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

const SECRET_ENV = {
  kookeey: {
    account: "RESOURCE_KOOKEEY_ACCOUNT",
    password: "RESOURCE_KOOKEEY_PASSWORD",
  },
  dataimpulse: {
    account: "RESOURCE_DATAIMPULSE_ACCOUNT",
    password: "RESOURCE_DATAIMPULSE_PASSWORD",
  },
  isp: {
    account: "RESOURCE_ISP_ACCOUNT",
    password: "RESOURCE_ISP_PASSWORD",
  },
  vps: {
    account: "RESOURCE_VPS_ACCOUNT",
    password: "RESOURCE_VPS_PASSWORD",
  },
  vpn: {
    account: "RESOURCE_VPN_ACCOUNT",
    password: "RESOURCE_VPN_PASSWORD",
  },
} as const;

function validResourceId(value: string) {
  return value in SECRET_ENV || /^custom_[a-z0-9-]+$/i.test(value);
}

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  const url = new URL(request.url);
  const resourceId = url.searchParams.get("id") ?? "";
  const field = url.searchParams.get("field");
  if (!validResourceId(resourceId) || (field !== "account" && field !== "password")) {
    return NextResponse.json({ error: "参数不正确" }, { status: 400 });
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
  const encrypted =
    field === "account" ? row?.accountEncrypted : row?.passwordEncrypted;
  let value = encrypted ? await decryptSecret(encrypted) : "";

  if (!value && user.role === "owner" && resourceId in SECRET_ENV) {
    const resource = SECRET_ENV[resourceId as keyof typeof SECRET_ENV];
    value = process.env[resource[field]] ?? "";
  }

  return NextResponse.json(
    { value },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

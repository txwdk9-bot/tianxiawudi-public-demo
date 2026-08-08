import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { connectionImports, resourceItems } from "../../../db/schema";
import { decryptSecret, encryptSecret } from "../../crypto-secrets";
import { readJsonBody, sameOriginMutation } from "../api-security";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

const FORMATS = new Set([
  "http",
  "socks5h",
  "ssh",
  "wireguard",
  "openvpn",
  "vless",
  "vmess",
  "trojan",
  "shadowsocks",
  "shadowsocksr",
  "hysteria",
  "hysteria2",
  "tuic",
  "anytls",
  "shadowtls",
  "naive",
  "snell",
  "juicity",
  "mieru",
  "subscription",
]);

type ImportInput = {
  action?: unknown;
  resourceId?: unknown;
  format?: unknown;
  raw?: unknown;
};

function noStore(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, {
    ...init,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "Pragma": "no-cache",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      ...init?.headers,
    },
  });
}

function text(value: unknown, maximum: number) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, maximum)
    : "";
}

function validResourceId(value: string) {
  return /^custom_[a-z0-9-]+$/i.test(value);
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  const rows = await getDb()
    .select({ resourceId: connectionImports.resourceId, format: connectionImports.format, updatedAt: connectionImports.updatedAt })
    .from(connectionImports)
    .where(eq(connectionImports.ownerId, user.id));
  // Intentional metadata-only response: raw connection text is never returned
  // to browser JavaScript after its one-time import request.
  return noStore({ imports: rows });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  if (!sameOriginMutation(request)) {
    return noStore({ error: "导入请求来源不正确" }, { status: 403 });
  }
  const body = await readJsonBody<ImportInput>(request, 32 * 1024);
  if (!body.ok) return noStore({ error: body.error }, { status: body.status });
  const action = text(body.value.action, 24).toLowerCase();
  const resourceId = text(body.value.resourceId, 80);

  if (action === "export") {
    if (!validResourceId(resourceId)) {
      return noStore({ error: "节点编号不正确" }, { status: 400 });
    }
    const rows = await getDb()
      .select({
        format: connectionImports.format,
        payloadEncrypted: connectionImports.payloadEncrypted,
        updatedAt: connectionImports.updatedAt,
      })
      .from(connectionImports)
      .where(
        and(
          eq(connectionImports.resourceId, resourceId),
          eq(connectionImports.ownerId, user.id),
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) {
      return noStore({ error: "这个节点没有可分享的原始配置" }, { status: 404 });
    }
    const raw = await decryptSecret(row.payloadEncrypted);
    if (!raw) {
      return noStore({ error: "节点配置暂时无法解密" }, { status: 409 });
    }
    return noStore({
      resourceId,
      format: row.format,
      raw,
      updatedAt: row.updatedAt,
    });
  }

  const format = text(body.value.format, 32).toLowerCase();
  const raw = text(body.value.raw, 24 * 1024);
  if (!validResourceId(resourceId) || !FORMATS.has(format)) {
    return noStore({ error: "导入目标或协议不正确" }, { status: 400 });
  }
  if (!raw) return noStore({ error: "导入内容为空" }, { status: 400 });

  const resource = await getDb()
    .select({ id: resourceItems.id })
    .from(resourceItems)
    .where(and(eq(resourceItems.id, resourceId), eq(resourceItems.ownerId, user.id)))
    .limit(1);
  if (!resource[0]) return noStore({ error: "没有找到属于当前账号的节点" }, { status: 404 });

  const updatedAt = new Date().toISOString();
  const payloadEncrypted = await encryptSecret(raw);
  await getDb()
    .insert(connectionImports)
    .values({
      id: `${user.id}:${resourceId}`,
      ownerId: user.id,
      resourceId,
      format,
      payloadEncrypted,
      updatedAt,
    })
    .onConflictDoUpdate({
      target: connectionImports.id,
      set: {
        format,
        payloadEncrypted,
        updatedAt,
      },
    });
  return noStore({ ok: true, resourceId, format, updatedAt });
}

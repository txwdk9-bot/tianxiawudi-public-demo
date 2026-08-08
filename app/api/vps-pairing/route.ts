import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { vpsAgents, vpsTelemetry } from "../../../db/schema";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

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

function createToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  const token = createToken();
  const now = new Date().toISOString();
  const existing = await getDb()
    .select()
    .from(vpsAgents)
    .where(eq(vpsAgents.ownerId, user.id))
    .limit(1);
  const vpsId =
    existing[0]?.vpsId ??
    (user.role === "owner"
      ? "main"
      : `vps_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`);
  await getDb()
    .insert(vpsAgents)
    .values({
      vpsId,
      ownerId: user.id,
      tokenHash: await hashToken(token),
      createdAt: now,
      lastSeenAt: null,
    })
    .onConflictDoUpdate({
      target: vpsAgents.vpsId,
      set: {
        tokenHash: await hashToken(token),
        createdAt: now,
        lastSeenAt: null,
      },
    });

  const requestUrl = new URL(request.url);
  const appUrl = requestUrl.hostname.endsWith("demo.example.invalid")
    ? requestUrl.origin
    : "https://demo.example.invalid";
  const command = `curl -fsSL ${appUrl}/vps-agent.sh | sudo bash -s -- '${token}' '${appUrl}' '${vpsId}'`;

  return NextResponse.json(
    { command, vpsId, createdAt: now },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

export async function DELETE() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }
  const agents = await getDb()
    .select()
    .from(vpsAgents)
    .where(eq(vpsAgents.ownerId, user.id))
    .limit(1);
  const agent = agents[0];
  if (agent) {
    await getDb().batch([
      getDb()
        .delete(vpsTelemetry)
        .where(eq(vpsTelemetry.vpsId, agent.vpsId)),
      getDb().delete(vpsAgents).where(eq(vpsAgents.ownerId, user.id)),
    ]);
  }
  return NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

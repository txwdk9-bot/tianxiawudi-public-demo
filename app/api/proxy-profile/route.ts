import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "../../../db";
import { proxyProfiles } from "../../../db/schema";
import { decryptSecret, encryptSecret } from "../../crypto-secrets";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

const protocols = new Set(["http", "https", "socks5h"]);

type StoredProfile = {
  id: string;
  ownerId: string;
  providerId: string;
  protocol: string;
  host: string;
  port: number;
  usernameEncrypted: string;
  passwordEncrypted: string;
  sessionNote: string;
  updatedAt: string;
};

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function validTarget(value: string) {
  return /^[a-z0-9_-]{1,80}$/i.test(value);
}

function validHost(value: string) {
  return (
    value.length > 0 &&
    value.length <= 253 &&
    /^[a-z0-9.-]+$/i.test(value) &&
    !value.startsWith(".") &&
    !value.endsWith(".")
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

async function saveProfile(record: StoredProfile) {
  await getDb()
    .insert(proxyProfiles)
    .values(record)
    .onConflictDoUpdate({
      target: proxyProfiles.id,
      set: {
        protocol: record.protocol,
        host: record.host,
        port: record.port,
        usernameEncrypted: record.usernameEncrypted,
        passwordEncrypted: record.passwordEncrypted,
        sessionNote: record.sessionNote,
        updatedAt: record.updatedAt,
      },
    });
}

function suggestedProfile(providerId: string, allowServerCredentials: boolean) {
  if (providerId === "dataimpulse") {
    const username = allowServerCredentials
      ? text(process.env.DATAIMPULSE_LOGIN, 300)
      : "";
    const password = allowServerCredentials
      ? text(process.env.DATAIMPULSE_PASSWORD, 500)
      : "";
    return {
      providerId,
      protocol: "http",
      host: "gw.dataimpulse.com",
      port: 823,
      username,
      passwordConfigured: false,
      passwordAvailableForAutoConfigure: Boolean(password),
      autoConfigureAvailable: Boolean(username && password),
      sessionNote: allowServerCredentials
        ? "DataImpulse 默认住宅代理网关"
        : "DataImpulse 官方住宅代理网关；请填写你自己的连接账号",
    };
  }

  if (providerId === "kookeey") {
    const usernameAvailable = Boolean(
      allowServerCredentials
        ? text(process.env.KOOKEEY_PROXY_USERNAME, 300)
        : "",
    );
    const passwordAvailable = Boolean(
      allowServerCredentials
        ? text(process.env.KOOKEEY_PROXY_PASSWORD, 500)
        : "",
    );
    return {
      providerId,
      protocol: "http",
      host: "gate.kookeey.info",
      port: 1000,
      username: "",
      passwordConfigured: false,
      passwordAvailableForAutoConfigure: passwordAvailable,
      autoConfigureAvailable: usernameAvailable && passwordAvailable,
      sessionNote: allowServerCredentials
        ? "Kookeey 公开默认住宅代理网关"
        : "Kookeey 官方住宅代理网关；请填写你自己的连接账号",
    };
  }

  return null;
}

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  const providerId = new URL(request.url).searchParams.get("target") ?? "";
  if (!validTarget(providerId)) {
    return noStore({ error: "检测目标不正确" }, { status: 400 });
  }
  const rows = await getDb()
    .select()
    .from(proxyProfiles)
    .where(
      and(
        eq(proxyProfiles.ownerId, user.id),
        eq(proxyProfiles.providerId, providerId),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) {
    return noStore({
      profile: null,
      suggestedProfile: suggestedProfile(providerId, user.role === "owner"),
    });
  }
  return noStore({
    profile: {
      providerId,
      protocol: row.protocol,
      host: row.host,
      port: row.port,
      username: await decryptSecret(row.usernameEncrypted),
      passwordConfigured: Boolean(row.passwordEncrypted),
      sessionNote: row.sessionNote,
      updatedAt: row.updatedAt,
    },
    suggestedProfile: suggestedProfile(providerId, user.role === "owner"),
  });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  const input = (await request.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  const action = text(input?.action, 32);
  const providerId = text(input?.providerId ?? input?.target, 80);
  if (action !== "auto_configure") {
    return noStore({ error: "不支持的代理配置操作" }, { status: 400 });
  }
  if (user.role !== "owner") {
    return noStore(
      { error: "普通账号只能填写并保存自己的代理连接信息" },
      { status: 403 },
    );
  }
  if (!validTarget(providerId)) {
    return noStore({ error: "检测目标不正确" }, { status: 400 });
  }

  let host = "";
  let port = 0;
  let username = "";
  let password = "";
  let sessionNote = "";
  let requiredVariables: string[] = [];

  if (providerId === "dataimpulse") {
    host = "gw.dataimpulse.com";
    port = 823;
    username = text(process.env.DATAIMPULSE_LOGIN, 300);
    password = text(process.env.DATAIMPULSE_PASSWORD, 500);
    sessionNote = "DataImpulse 服务端自动配置";
    requiredVariables = [
      !username ? "DATAIMPULSE_LOGIN" : "",
      !password ? "DATAIMPULSE_PASSWORD" : "",
    ].filter(Boolean);
  } else if (providerId === "kookeey") {
    host = "gate.kookeey.info";
    port = 1000;
    username = text(process.env.KOOKEEY_PROXY_USERNAME, 300);
    password = text(process.env.KOOKEEY_PROXY_PASSWORD, 500);
    sessionNote = "Kookeey 服务端自动配置";
    requiredVariables = [
      !username ? "KOOKEEY_PROXY_USERNAME" : "",
      !password ? "KOOKEEY_PROXY_PASSWORD" : "",
    ].filter(Boolean);
  } else {
    return noStore(
      { error: "该资源暂不支持服务端自动配置" },
      { status: 400 },
    );
  }

  if (requiredVariables.length > 0) {
    return noStore(
      {
        error: `服务器尚未设置：${requiredVariables.join("、")}`,
        missing: requiredVariables,
      },
      { status: 409 },
    );
  }
  if (/[\r\n]/.test(username) || /[\r\n]/.test(password)) {
    return noStore(
      { error: "服务器中的代理账号或密码格式不正确" },
      { status: 500 },
    );
  }

  const record: StoredProfile = {
    id: `${user.id}:${providerId}`,
    ownerId: user.id,
    providerId,
    protocol: "http",
    host,
    port,
    usernameEncrypted: await encryptSecret(username),
    passwordEncrypted: await encryptSecret(password),
    sessionNote,
    updatedAt: new Date().toISOString(),
  };
  await saveProfile(record);
  return noStore({
    ok: true,
    autoConfigured: true,
    profile: {
      providerId,
      protocol: record.protocol,
      host,
      port,
      username,
      passwordConfigured: true,
      sessionNote,
      updatedAt: record.updatedAt,
    },
  });
}

export async function PUT(request: Request) {
  const user = await getSessionUser();
  if (!user) return noStore({ error: "请先登录" }, { status: 401 });
  const input = (await request.json().catch(() => null)) as
    | Record<string, unknown>
    | null;
  const providerId = text(input?.providerId, 80);
  const protocol = text(input?.protocol, 12);
  const host = text(input?.host, 253).toLowerCase();
  const port = Number(input?.port);
  const username = text(input?.username, 300);
  const password = text(input?.password, 500);
  if (!validTarget(providerId)) {
    return noStore({ error: "检测目标不正确" }, { status: 400 });
  }
  if (!protocols.has(protocol) || !validHost(host)) {
    return noStore({ error: "代理协议或网关地址不正确" }, { status: 400 });
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return noStore({ error: "代理端口不正确" }, { status: 400 });
  }
  if (/[\r\n]/.test(username) || /[\r\n]/.test(password)) {
    return noStore({ error: "账号或密码不能包含换行" }, { status: 400 });
  }

  const existingRows = await getDb()
    .select()
    .from(proxyProfiles)
    .where(
      and(
        eq(proxyProfiles.ownerId, user.id),
        eq(proxyProfiles.providerId, providerId),
      ),
    )
    .limit(1);
  const existing = existingRows[0];
  const record = {
    id: `${user.id}:${providerId}`,
    ownerId: user.id,
    providerId,
    protocol,
    host,
    port,
    usernameEncrypted: await encryptSecret(username),
    passwordEncrypted: password
      ? await encryptSecret(password)
      : (existing?.passwordEncrypted ?? ""),
    sessionNote: text(input?.sessionNote, 120),
    updatedAt: new Date().toISOString(),
  };
  await saveProfile(record);
  return noStore({
    ok: true,
    profile: {
      providerId,
      protocol,
      host,
      port,
      username,
      passwordConfigured: Boolean(record.passwordEncrypted),
      sessionNote: record.sessionNote,
      updatedAt: record.updatedAt,
    },
  });
}

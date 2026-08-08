import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { getDb } from "../db";
import { users } from "../db/schema";

const COOKIE_NAME = "proxy_pulse_session";
const SESSION_SECONDS = 60 * 60 * 12;
const REMEMBER_SESSION_SECONDS = 60 * 60 * 24 * 90;
const PASSWORD_ITERATIONS = 100_000;

export const ownerUserId = "owner_txwd";

function localPhonePreviewEnabled() {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.TXWD_PHONE_DEV === "1"
  );
}

export type SessionUser = {
  id: string;
  username: string;
  role: "owner" | "user";
};

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function fromBase64Url(value: string) {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function sign(value: string) {
  const secret = process.env.APP_SESSION_SECRET;
  if (!secret) return "";

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return toBase64Url(new Uint8Array(signature));
}

async function safeEqual(left: string, right: string) {
  const encoder = new TextEncoder();
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right)),
  ]);
  const a = new Uint8Array(leftHash);
  const b = new Uint8Array(rightHash);
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    difference |= (a[index % a.length] ?? 0) ^ (b[index % b.length] ?? 0);
  }
  return difference === 0;
}

function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

export function usernameIsValid(value: string) {
  return /^[a-z0-9][a-z0-9_-]{2,23}$/.test(normalizeUsername(value));
}

export function passwordIsValid(value: string) {
  return value.length >= 8 && value.length <= 128;
}

async function derivePassword(password: string, salt: Uint8Array) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: new Uint8Array(salt),
      iterations: PASSWORD_ITERATIONS,
    },
    key,
    256,
  );
  return toBase64Url(new Uint8Array(bits));
}

async function createPasswordRecord(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return {
    passwordSalt: toBase64Url(salt),
    passwordHash: await derivePassword(password, salt),
  };
}

async function verifyPassword(
  password: string,
  passwordSalt: string,
  passwordHash: string,
) {
  if (!passwordSalt || !passwordHash) return false;
  const actual = await derivePassword(password, fromBase64Url(passwordSalt));
  return safeEqual(actual, passwordHash);
}

async function saveOwnerAccount(username: string, password: string) {
  const now = new Date().toISOString();
  const passwordRecord = await createPasswordRecord(password);
  await getDb()
    .insert(users)
    .values({
      id: ownerUserId,
      username,
      ...passwordRecord,
      role: "owner",
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        username,
        ...passwordRecord,
        role: "owner",
        updatedAt: now,
      },
    });
  return { id: ownerUserId, username, role: "owner" as const };
}

export async function authenticateCredentials(
  usernameInput: string,
  password: string,
) {
  const username = normalizeUsername(usernameInput);
  const expectedUsername = normalizeUsername(
    process.env.APP_LOGIN_USERNAME ?? "",
  );
  const expectedPassword = process.env.APP_LOGIN_PASSWORD ?? "";

  if (
    expectedUsername &&
    expectedPassword &&
    (await safeEqual(username, expectedUsername)) &&
    (await safeEqual(password, expectedPassword))
  ) {
    return saveOwnerAccount(username, password);
  }

  const rows = await getDb()
    .select()
    .from(users)
    .where(eq(users.username, username))
    .limit(1);
  const user = rows[0];
  if (
    !user ||
    !(await verifyPassword(password, user.passwordSalt, user.passwordHash))
  ) {
    return null;
  }
  return {
    id: user.id,
    username: user.username,
    role: user.role === "owner" ? ("owner" as const) : ("user" as const),
  };
}

export async function createUserAccount(
  usernameInput: string,
  password: string,
) {
  const username = normalizeUsername(usernameInput);
  const ownerUsername = normalizeUsername(
    process.env.APP_LOGIN_USERNAME ?? "",
  );
  if (!usernameIsValid(username)) {
    return { error: "账号需为 3—24 位小写字母、数字、下划线或短横线" };
  }
  if (!passwordIsValid(password)) {
    return { error: "密码需为 8—128 位" };
  }
  if (username === ownerUsername || username === ownerUserId) {
    return { error: "这个账号名称不可使用" };
  }

  const now = new Date().toISOString();
  const user: SessionUser = {
    id: `user_${crypto.randomUUID()}`,
    username,
    role: "user",
  };
  const passwordRecord = await createPasswordRecord(password);
  try {
    await getDb()
      .insert(users)
      .values({
        ...user,
        ...passwordRecord,
        createdAt: now,
        updatedAt: now,
      });
  } catch {
    return { error: "这个账号已经存在，请直接登录" };
  }
  return { user };
}

export async function createSessionCookie(
  user: SessionUser,
  remember: boolean,
) {
  const lifetime = remember ? REMEMBER_SESSION_SECONDS : SESSION_SECONDS;
  const expires = Math.floor(Date.now() / 1000) + lifetime;
  const payload = `${user.id}.${expires}`;
  const signature = await sign(payload);
  return {
    name: COOKIE_NAME,
    value: `${payload}.${signature}`,
    options: {
      httpOnly: true,
      secure: true,
      sameSite: "lax" as const,
      path: "/",
      ...(remember ? { maxAge: lifetime } : {}),
    },
  };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const value = store.get(COOKIE_NAME)?.value;
  if (!value) return null;

  // Phone preview keeps real API authorization on the production Worker. The
  // local RSC renderer only needs to know that a session cookie exists; it
  // never verifies, decrypts, or persists production data locally.
  if (localPhonePreviewEnabled()) {
    return {
      id: ownerUserId,
      username: "本地预览",
      role: "owner",
    };
  }

  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [identity, expiresText, signature] = parts;
  const expires = Number(expiresText);
  if (!Number.isFinite(expires) || expires <= Math.floor(Date.now() / 1000)) {
    return null;
  }

  const expected = await sign(`${identity}.${expiresText}`);
  if (!expected || !(await safeEqual(signature, expected))) return null;

  const rows = await getDb()
    .select()
    .from(users)
    .where(eq(users.id, identity))
    .limit(1);
  const user = rows[0];
  if (user) {
    return {
      id: user.id,
      username: user.username,
      role: user.role === "owner" ? "owner" : "user",
    };
  }

  const ownerUsername = normalizeUsername(
    process.env.APP_LOGIN_USERNAME ?? "",
  );
  if (ownerUsername && (identity === ownerUsername || identity === ownerUserId)) {
    return { id: ownerUserId, username: ownerUsername, role: "owner" };
  }
  return null;
}

export async function hasValidSession() {
  return Boolean(await getSessionUser());
}

export const sessionCookieName = COOKIE_NAME;

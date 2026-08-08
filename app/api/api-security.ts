const encoder = new TextEncoder();

export type JsonBodyResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: 400 | 413 | 415; error: string };

export async function readJsonBody<T>(
  request: Request,
  maximumBytes: number,
): Promise<JsonBodyResult<T>> {
  const contentType = request.headers.get("content-type");
  if (
    contentType &&
    !/^application\/(?:[a-z0-9.+-]*\+)?json(?:\s*;|$)/i.test(contentType)
  ) {
    return {
      ok: false,
      status: 415,
      error: "请求内容必须使用 JSON 格式",
    };
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const declared = Number(contentLength);
    if (!Number.isSafeInteger(declared) || declared < 0) {
      return { ok: false, status: 400, error: "请求长度不正确" };
    }
    if (declared > maximumBytes) {
      return { ok: false, status: 413, error: "请求内容过大" };
    }
  }

  if (!request.body) {
    return { ok: false, status: 400, error: "请求内容为空" };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: "请求内容过大" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: "请求内容无法读取" };
  }

  if (total === 0) {
    return { ok: false, status: 400, error: "请求内容为空" };
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return {
      ok: true,
      value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(joined)),
    };
  } catch {
    return { ok: false, status: 400, error: "请求 JSON 格式不正确" };
  }
}

export async function readLimitedJsonResponse<T>(
  response: Response,
  maximumBytes: number,
): Promise<T | null> {
  const declaredText = response.headers.get("content-length");
  if (declaredText) {
    const declared = Number(declaredText);
    if (
      !Number.isSafeInteger(declared) ||
      declared < 0 ||
      declared > maximumBytes
    ) {
      await response.body?.cancel();
      return null;
    }
  }
  if (!response.body) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  if (total === 0) return null;
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(joined));
  } catch {
    return null;
  }
}

export function sameOriginMutation(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function bearerToken(request: Request, maximumLength = 256) {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer[ \t]+([^\s]+)[ \t]*$/i.exec(authorization);
  if (!match || match[1].length > maximumLength) return "";
  return match[1];
}

export async function constantTimeEqual(left: string, right: string) {
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right)),
  ]);
  const leftBytes = new Uint8Array(leftHash);
  const rightBytes = new Uint8Array(rightHash);
  let difference = 0;
  for (let index = 0; index < leftBytes.length; index += 1) {
    difference |= leftBytes[index] ^ rightBytes[index];
  }
  return difference === 0;
}

export function sanitizeSensitiveText(value: unknown, maximum = 360) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .replace(/\r?\n|\r/g, " ")
    .replace(
      /([a-z][a-z0-9+.-]*:\/\/)([^/\s@]{1,512})@/gi,
      "$1[已隐藏]@",
    )
    .replace(/\b(Basic|Bearer)\s+[a-z0-9._~+/=-]+/gi, "$1 [已隐藏]")
    .replace(
      /\b(password|passwd|proxy-user|authorization|token|secret|credential)\b\s*[=:]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1=[已隐藏]",
    )
    .trim()
    .slice(0, maximum);
}

const SENSITIVE_KEY =
  /^(?:password|passwd|passphrase|secret|token|authorization|credential|credentials|proxyAuth|proxyPassword)$/i;

export function sanitizeStructuredValue(
  value: unknown,
  depth = 0,
): unknown {
  if (depth > 12) return "[内容层级过深]";
  if (typeof value === "string") {
    return sanitizeSensitiveText(value, 8_000);
  }
  if (
    value === null ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, 512)
      .map((item) => sanitizeStructuredValue(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [rawKey, item] of Object.entries(value).slice(0, 512)) {
      const key = sanitizeSensitiveText(rawKey, 120);
      if (!key || key === "__proto__" || key === "constructor") continue;
      clean[key] = SENSITIVE_KEY.test(key)
        ? "[已隐藏]"
        : sanitizeStructuredValue(item, depth + 1);
    }
    return clean;
  }
  return null;
}

export function validProxyEndpoint(profile: {
  protocol: unknown;
  host: unknown;
  port: unknown;
  username?: unknown;
  password?: unknown;
}) {
  if (
    typeof profile.protocol !== "string" ||
    !["http", "https", "socks5h"].includes(profile.protocol)
  ) {
    return false;
  }
  if (
    typeof profile.host !== "string" ||
    profile.host.length < 1 ||
    profile.host.length > 253 ||
    !/^[a-z0-9.-]+$/i.test(profile.host) ||
    profile.host.startsWith(".") ||
    profile.host.endsWith(".") ||
    profile.host.includes("..")
  ) {
    return false;
  }
  if (
    typeof profile.port !== "number" ||
    !Number.isSafeInteger(profile.port) ||
    profile.port < 1 ||
    profile.port > 65_535
  ) {
    return false;
  }
  return ![profile.username, profile.password].some(
    (entry) =>
      typeof entry === "string" &&
      /[\u0000-\u001f\u007f]/.test(entry),
  );
}

export function validIpAddress(value: string) {
  if (!value || value.length > 64) return false;
  if (!value.includes(":")) {
    const parts = value.split(".");
    return (
      parts.length === 4 &&
      parts.every(
        (part) =>
          /^\d{1,3}$/.test(part) &&
          Number(part) >= 0 &&
          Number(part) <= 255,
      )
    );
  }
  if (!/^[0-9a-f:.]+$/i.test(value) || value.includes(":::")) return false;
  try {
    // URL parsing provides a strict, Worker-compatible IPv6 grammar check.
    return Boolean(new URL(`http://[${value}]/`).hostname);
  } catch {
    return false;
  }
}

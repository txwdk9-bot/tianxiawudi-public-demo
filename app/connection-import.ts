import type { ResourceCategory } from "./resource-editor-sheet";

export type NodeImportFormat =
  | "http"
  | "socks5h"
  | "ssh"
  | "wireguard"
  | "openvpn"
  | "vless"
  | "vmess"
  | "trojan"
  | "shadowsocks"
  | "shadowsocksr"
  | "hysteria"
  | "hysteria2"
  | "tuic"
  | "anytls"
  | "shadowtls"
  | "naive"
  | "snell"
  | "juicity"
  | "mieru"
  | "subscription";

export type ParsedNodeImport = {
  format: NodeImportFormat;
  suggestedCategory: ResourceCategory;
  name: string;
  provider: string;
  typeLabel: string;
  primaryLabel: string;
  primaryValue: string;
  secondaryLabel: string;
  secondaryValue: string;
  host: string;
  port: number | null;
  username: string;
  password: string;
  countryCode: string;
  nativeConnectable: boolean;
  residentialParameterControl: {
    countryCode: string;
    sticky: boolean;
    ttlMinutes: number | null;
  } | null;
  raw: string;
};

const MAX_IMPORT_CHARS = 24 * 1024;

function safeText(value: unknown, maximum = 180) {
  return typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, maximum)
    : "";
}

function decode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function safeHost(value: string) {
  return value.trim().replace(/^\[|\]$/g, "").toLowerCase();
}

function safePort(value: unknown) {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65_535 ? port : null;
}

function presentationLabel(value: string) {
  const cleaned = safeText(value, 120);
  if (!cleaned) return "";

  // Keep the real host untouched for the encrypted connection profile, but do
  // not make a route card look like a raw domain name.  This only removes a
  // final public suffix from the presentation label; subdomains remain useful
  // identifiers (for example, `us-gateway`).
  return cleaned
    .replace(/\.(?:com|net|org|io|co|cc|info|biz|app|dev|cloud|me|ai)(?:\.[a-z]{2})?$/i, "")
    .replace(/[._-]+$/g, "")
    .trim();
}

function titleFrom(host: string, label = "") {
  return presentationLabel(label) || presentationLabel(host) || "未命名节点";
}

function typeLabel(format: NodeImportFormat) {
  const labels: Record<NodeImportFormat, string> = {
    http: "HTTP 代理节点",
    socks5h: "SOCKS5 代理节点",
    ssh: "VPS · SSH",
    wireguard: "VPN · WireGuard",
    openvpn: "VPN · OpenVPN",
    vless: "VLESS 节点",
    vmess: "VMess 节点",
    trojan: "Trojan 节点",
    shadowsocks: "Shadowsocks 节点",
    shadowsocksr: "ShadowsocksR 节点",
    hysteria: "Hysteria 节点",
    hysteria2: "Hysteria 2 节点",
    tuic: "TUIC 节点",
    anytls: "AnyTLS 节点",
    shadowtls: "ShadowTLS 节点",
    naive: "NaiveProxy 节点",
    snell: "Snell 节点",
    juicity: "Juicity 节点",
    mieru: "Mieru 节点",
    subscription: "节点订阅链接",
  };
  return labels[format];
}

function categoryFor(format: NodeImportFormat): ResourceCategory {
  if (format === "ssh") return "vps";
  if (format === "http" || format === "socks5h") return "vpn";
  return "vpn";
}

function createCandidate(
  format: NodeImportFormat,
  raw: string,
  values: Partial<Omit<ParsedNodeImport, "format" | "raw" | "typeLabel" | "suggestedCategory" | "nativeConnectable">>,
): ParsedNodeImport {
  const host = safeHost(values.host ?? "");
  const port = values.port ?? null;
  const displayName = titleFrom(host, values.name ?? "");
  const nativeConnectable = format === "http" || format === "socks5h";
  const isVps = format === "ssh";
  const username = safeText(values.username, 300);
  const suppliedCountry = safeText(values.countryCode, 2).toUpperCase();
  const tokenCountry = /(?:^|[-_])geo[-_]?([A-Za-z]{2})(?:[-_]|$)/i.exec(username)?.[1] ?? "";
  const tokenSticky = /(?:^|[-_])sid[-_][A-Za-z0-9]+(?:[-_]|$)/i.test(username);
  const tokenTtl = /(?:^|[-_])ttl[-_](\d{1,4})(?:[-_]|$)/i.exec(username)?.[1] ?? "";
  const countryCode = (suppliedCountry || tokenCountry).toUpperCase();
  const residentialParameterControl = nativeConnectable && Boolean(tokenCountry || tokenTtl)
    ? {
        countryCode,
        sticky: tokenSticky,
        ttlMinutes: safePort(tokenTtl),
      }
    : null;
  return {
    format,
    raw,
    suggestedCategory: residentialParameterControl ? "residential" : categoryFor(format),
    name: displayName,
    provider: presentationLabel(safeText(values.provider, 100)) || presentationLabel(host),
    typeLabel: typeLabel(format),
    primaryLabel: isVps ? "服务器 IP" : nativeConnectable ? "代理网关" : "节点地址",
    primaryValue: host || "已加密保存的导入资料",
    secondaryLabel: isVps ? "SSH 端口" : "端口",
    secondaryValue: port ? String(port) : "待平台解析",
    host,
    port,
    username,
    password: safeText(values.password, 500),
    countryCode,
    nativeConnectable,
    residentialParameterControl,
  };
}

function parseEndpoint(raw: string, format: NodeImportFormat) {
  const url = new URL(raw);
  const protocol = format === "socks5h" ? "socks5h" : "http";
  const host = safeHost(url.hostname);
  if (!host) throw new Error("没有识别到节点地址");
  const port = safePort(url.port) ?? (protocol === "http" ? 80 : 1080);
  return createCandidate(format, raw, {
    name: decode(url.hash.slice(1)),
    provider: host,
    host,
    port,
    username: decode(url.username),
    password: decode(url.password),
    countryCode: url.searchParams.get("country") ?? "",
  });
}

function parseSsh(raw: string) {
  const url = new URL(raw);
  const host = safeHost(url.hostname);
  if (!host) throw new Error("SSH 链接缺少服务器地址");
  return createCandidate("ssh", raw, {
    name: decode(url.hash.slice(1)),
    provider: host,
    host,
    port: safePort(url.port) ?? 22,
    username: decode(url.username),
  });
}

function parseWireGuard(raw: string) {
  const endpoint = /^\s*Endpoint\s*=\s*([^\s:#]+)(?::(\d{1,5}))?\s*$/im.exec(raw);
  const name = /^\s*#\s*(.+)$/m.exec(raw)?.[1] ?? "WireGuard 节点";
  return createCandidate("wireguard", raw, {
    name,
    provider: "WireGuard",
    host: endpoint?.[1] ?? "",
    port: safePort(endpoint?.[2]),
  });
}

function parseOpenVpn(raw: string) {
  const remote = /^\s*remote\s+([^\s]+)(?:\s+(\d{1,5}))?/im.exec(raw);
  return createCandidate("openvpn", raw, {
    name: "OpenVPN 节点",
    provider: "OpenVPN",
    host: remote?.[1] ?? "",
    port: safePort(remote?.[2]),
  });
}

function decodeVmessPayload(raw: string) {
  try {
    const value = raw.replace(/^vmess:\/\//i, "").split("#", 1)[0];
    const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const input = parsed as Record<string, unknown>;
    return {
      name: safeText(input.ps ?? input.name, 120),
      host: safeText(input.add ?? input.host ?? input.server, 253),
      port: safePort(input.port),
    };
  } catch {
    return null;
  }
}

function parseModernNode(raw: string, format: NodeImportFormat) {
  if (format === "vmess") {
    const decoded = decodeVmessPayload(raw);
    if (decoded?.host) {
      return createCandidate(format, raw, {
        name: decoded.name,
        provider: decoded.host,
        host: decoded.host,
        port: decoded.port,
      });
    }
  }
  try {
    const url = new URL(raw);
    return createCandidate(format, raw, {
      name: decode(url.hash.slice(1)),
      provider: url.hostname,
      host: url.hostname,
      port: safePort(url.port),
      username: decode(url.username),
    });
  } catch {
    return createCandidate(format, raw, { name: typeLabel(format), provider: format });
  }
}

function parseVless(raw: string) {
  const url = new URL(raw);
  const host = safeHost(url.hostname);
  const port = safePort(url.port);
  const encryption = (url.searchParams.get("encryption") || "none").toLowerCase();
  const security = (url.searchParams.get("security") || "").toLowerCase();
  const transport = (url.searchParams.get("type") || url.searchParams.get("network") || "tcp").toLowerCase();
  const sni = url.searchParams.get("sni") || url.searchParams.get("serverName") || "";
  const publicKey = url.searchParams.get("pbk") || url.searchParams.get("publicKey") || url.searchParams.get("password") || "";
  const candidate = createCandidate("vless", raw, {
    name: decode(url.hash.slice(1)),
    provider: host,
    host,
    port,
    username: decode(url.username),
  });
  return {
    ...candidate,
    nativeConnectable: Boolean(
      host && port && encryption === "none" && security === "reality" &&
      (transport === "tcp" || transport === "raw") && sni && publicKey,
    ),
  };
}

function decodeBase64Text(value: string) {
  try {
    const compact = value.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
    if (!compact || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return "";
    const padded = compact.padEnd(Math.ceil(compact.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
    return new TextDecoder().decode(bytes).trim();
  } catch {
    return "";
  }
}

function parseShadowsocks(raw: string) {
  try {
    const parsed = new URL(raw);
    if (parsed.hostname) return parseModernNode(raw, "shadowsocks");
  } catch {
    // Legacy Shadowsocks puts a base64-encoded credential and endpoint directly
    // after ss://, so it is not necessarily a valid URL before decoding.
  }
  const value = raw.replace(/^ss:\/\//i, "").split("#", 1)[0];
  const decoded = decodeBase64Text(value);
  const endpoint = /(?:^[^@]+@)?([^:@\s]+):(\d{1,5})$/.exec(decoded);
  return createCandidate("shadowsocks", raw, {
    name: decode(raw.split("#").slice(1).join("#")),
    provider: endpoint?.[1] ?? "Shadowsocks",
    host: endpoint?.[1] ?? "",
    port: safePort(endpoint?.[2]),
  });
}

function parseShadowsocksR(raw: string) {
  const value = raw.replace(/^ssr:\/\//i, "").split("#", 1)[0];
  const decoded = decodeBase64Text(value);
  const endpoint = /^([^:/\s]+):(\d{1,5}):/.exec(decoded);
  return createCandidate("shadowsocksr", raw, {
    name: decode(raw.split("#").slice(1).join("#")),
    provider: endpoint?.[1] ?? "ShadowsocksR",
    host: endpoint?.[1] ?? "",
    port: safePort(endpoint?.[2]),
  });
}

function parseCurlProxy(raw: string) {
  const proxy = /--socks5h?\s+([^\s]+)/i.exec(raw)?.[1]
    ?? /--proxy\s+(?:socks5h?|https?):\/\/([^\s]+)/i.exec(raw)?.[1];
  const credentials = /(?:-U|--proxy-user)\s+["']?([^\s:"']+):([^\s"']+)/i.exec(raw);
  if (!proxy || !credentials) return null;
  const endpoint = /^([^:/\s]+):(\d{1,5})$/.exec(proxy);
  if (!endpoint) return null;
  return createCandidate(/socks/i.test(raw) ? "socks5h" : "http", raw, {
    provider: endpoint[1],
    host: endpoint[1],
    port: safePort(endpoint[2]),
    username: credentials[1],
    password: credentials[2],
  });
}

function parseCompactProxy(raw: string) {
  // Some residential portals copy their endpoint as
  // socks5://host:port:username:password rather than a standards URI.
  const compact = /^(https?|socks5h?|socks):\/\/([^:/\s]+):(\d{1,5}):([^:\s]+):(.+)$/i.exec(raw);
  if (!compact) return null;
  return createCandidate(/socks/i.test(compact[1]) ? "socks5h" : "http", raw, {
    provider: compact[2],
    host: compact[2],
    port: safePort(compact[3]),
    username: compact[4],
    password: compact[5],
  });
}

function parseOcrWrappedProxy(raw: string) {
  // Portal screenshots commonly wrap the generated value right through a
  // username token, for example `...-ttl-` on one line and `120:password` on
  // the next. Only join URL-safe continuation lines that immediately follow a
  // proxy URI; never flatten the full OCR page (which can contain labels and
  // unrelated text).
  const match = /(?:https?|socks5h?|socks):\/\/[^\s\r\n]+(?:\s*\r?\n\s*[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+){0,3}/i.exec(raw)?.[0];
  if (!match) return null;
  const compact = match.replace(/\s+/g, "");
  const parsedCompact = parseCompactProxy(compact);
  if (parsedCompact) return parsedCompact;
  try {
    const url = new URL(compact);
    if (!url.username || !url.password) return null;
    const scheme = url.protocol.replace(":", "").toLowerCase();
    return parseEndpoint(compact, /socks/i.test(scheme) ? "socks5h" : "http");
  } catch {
    return null;
  }
}

function parseLooseGeneratedProxy(raw: string) {
  // OCR can change full-width punctuation, lose the `socks5://` prefix, or
  // split every field with page-layout whitespace. Generated residential
  // values still have a strong shape: hostname : port : username : password.
  // Accept this fallback only when the surrounding text or username contains
  // a real proxy marker, so an arbitrary four-field line is never imported.
  const normalized = raw
    .replace(/[：﹕]/g, ":")
    .replace(/[／⁄]/g, "/")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, "");
  const match = /(?:(?:https?|socks5h?|socks):\/\/)?([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+):(\d{2,5}):([A-Za-z0-9._%=-]{3,}):([A-Za-z0-9._%=-]{3,})/i.exec(normalized);
  if (!match) return null;
  const username = match[3];
  const hasProxySignal = /s[o0]cks|https?:\/\//i.test(raw)
    || /(?:^|[-_])(?:geo|sid|ttl)[-_]/i.test(username);
  if (!hasProxySignal) return null;
  return createCandidate(/s[o0]cks/i.test(raw) ? "socks5h" : "http", raw, {
    provider: match[1],
    host: match[1],
    port: safePort(match[2]),
    username,
    password: match[4],
  });
}

function labelledValue(raw: string, names: string[]) {
  const expression = new RegExp(`(?:${names.join("|")})\\s*[:：]\\s*([^\\s]+)`, "i");
  return expression.exec(raw)?.[1] ?? "";
}

function parsePortalText(raw: string) {
  const hostPort = labelledValue(raw, ["主机端口", "代理地址", "endpoint", "host(?:\\s*port)?", "server"]);
  const standaloneHost = labelledValue(raw, ["域名", "主机", "host", "server"]);
  const standalonePort = labelledValue(raw, ["端口", "port"]);
  const endpoint = /^([^:/\s]+):(\d{1,5})$/.exec(hostPort);
  const host = endpoint?.[1] ?? standaloneHost;
  const port = safePort(endpoint?.[2] ?? standalonePort);
  const username = labelledValue(raw, ["用户名", "username", "user"]);
  const password = labelledValue(raw, ["密码", "password", "pass"]);
  if (!host || !port || !username || !password) return null;
  const protocolValue = labelledValue(raw, ["协议", "protocol"]);
  return createCandidate(/socks/i.test(protocolValue) ? "socks5h" : "http", raw, {
    provider: host,
    host,
    port,
    username,
    password,
    countryCode: /(?:-|_)geo(?:-|_)([A-Za-z]{2})(?:-|_|$)/i.exec(username)?.[1] ?? "",
  });
}

function parseConfigBundle(raw: string) {
  if (/^\s*\[Proxy\]/im.test(raw) || /^\s*proxies\s*:/im.test(raw) || /^\s*proxy-providers\s*:/im.test(raw)) {
    return createCandidate("subscription", raw, { name: "Mihomo / Clash 配置", provider: "Mihomo" });
  }
  if (/^\s*\[Interface\]/im.test(raw) && /^\s*\[Peer\]/im.test(raw)) return parseWireGuard(raw);
  if (/^\s*client\s*$/im.test(raw) && /^\s*remote\s+/im.test(raw)) return parseOpenVpn(raw);
  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const nodeLines = lines.filter((line) => /^(?:https?|socks5h?|ssr?|vmess|vless|trojan|hysteria2?|hy2|tuic|anytls|shadowtls|snell|juicity|mieru):\/\//i.test(line));
  if (nodeLines.length > 1) {
    return createCandidate("subscription", raw, {
      name: `节点合集 · ${nodeLines.length} 个节点`,
      provider: "导入节点合集",
    });
  }
  return null;
}

function parseSubscriptionEnvelope(raw: string, scheme: string) {
  // Several clients wrap a normal remote subscription URL in their own deep
  // link.  The wrapper itself is still useful: retain it encrypted as-is and
  // show a truthful, client-neutral subscription record instead of rejecting
  // a perfectly valid QR code.
  const clients: Record<string, string> = {
    clash: "Clash / Mihomo",
    mihomo: "Mihomo",
    surge: "Surge",
    "sing-box": "sing-box",
    quantumult: "Quantumult X",
    quantumultx: "Quantumult X",
    loon: "Loon",
    stash: "Stash",
    shadowrocket: "Shadowrocket",
    sub: "节点订阅",
    subscription: "节点订阅",
  };
  const provider = clients[scheme] ?? "节点订阅";
  let name = `${provider} 订阅`;
  try {
    const url = new URL(raw);
    const remote = url.searchParams.get("url")
      ?? url.searchParams.get("remote-resource")
      ?? url.searchParams.get("subscription");
    if (remote) {
      const endpoint = new URL(decode(remote));
      name = `${provider} · ${endpoint.hostname || "远程订阅"}`;
    }
  } catch {
    // The encrypted raw payload remains the source of truth; the preview does
    // not need to parse every third-party deep-link parameter to be safe.
  }
  return createCandidate("subscription", raw, { name, provider });
}

function parseJson(raw: string) {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("JSON 节点格式不正确");
  }
  const input = parsed as Record<string, unknown>;
  if (typeof input.uri === "string") return parseConnectionImport(input.uri);
  // sing-box exports normally place actual connection definitions in `outbounds`.
  // Keep selectors/direct routes out of the import result and use the first real
  // connection for the compact preview; the raw configuration remains encrypted.
  if (Array.isArray(input.outbounds)) {
    const outbound = input.outbounds.find((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const type = safeText((item as Record<string, unknown>).type, 32).toLowerCase();
      return !["", "direct", "block", "dns", "selector", "urltest"].includes(type);
    });
    if (outbound && typeof outbound === "object" && !Array.isArray(outbound)) {
      return parseJson(JSON.stringify(outbound));
    }
    return createCandidate("subscription", raw, {
      name: "sing-box 配置",
      provider: "sing-box",
    });
  }
  // Clash / Mihomo JSON exports are handled as a subscription bundle. A complete
  // provider file can contain many nodes and should not silently become one of them.
  if (Array.isArray(input.proxies) || input["proxy-providers"]) {
    return createCandidate("subscription", raw, {
      name: "Mihomo / Clash 配置",
      provider: "Mihomo",
    });
  }
  const formatValue = safeText(input.protocol ?? input.type, 32).toLowerCase();
  const rawFormat = formatValue === "socks" || formatValue === "socks5"
    ? "socks5h"
    : formatValue === "ss"
      ? "shadowsocks"
      : formatValue === "ssr"
        ? "shadowsocksr"
        : formatValue;
  const supported: NodeImportFormat[] = [
    "http", "socks5h", "ssh", "wireguard", "openvpn", "vless", "vmess", "trojan", "shadowsocks", "shadowsocksr",
    "hysteria", "hysteria2", "tuic", "anytls", "shadowtls", "naive", "snell", "juicity", "mieru",
  ];
  if (!supported.includes(rawFormat as NodeImportFormat)) {
    throw new Error("JSON 中没有可识别的节点协议");
  }
  const format = rawFormat as NodeImportFormat;
  return createCandidate(format, raw, {
    name: safeText(input.name ?? input.remarks ?? input.ps, 120),
    provider: safeText(input.provider, 100) || safeText(input.host ?? input.server ?? input.add, 253),
    host: safeText(input.host ?? input.server ?? input.add, 253),
    port: safePort(input.port),
    username: safeText(input.username ?? input.user, 300),
    password: safeText(input.password ?? input.pass, 500),
    countryCode: safeText(input.country ?? input.countryCode, 2),
  });
}

export function parseConnectionImport(value: string): ParsedNodeImport {
  const raw = value.trim();
  if (!raw) throw new Error("请粘贴节点链接、订阅链接或配置文本");
  if (raw.length > MAX_IMPORT_CHARS) throw new Error("导入内容过长，请使用不超过 24 KB 的单节点配置");
  const curl = parseCurlProxy(raw);
  if (curl) return curl;
  const ocrWrappedProxy = parseOcrWrappedProxy(raw);
  if (ocrWrappedProxy) return ocrWrappedProxy;
  const looseGeneratedProxy = parseLooseGeneratedProxy(raw);
  if (looseGeneratedProxy) return looseGeneratedProxy;
  const compact = parseCompactProxy(raw);
  if (compact) return compact;
  const portal = parsePortalText(raw);
  if (portal) return portal;
  const bundle = parseConfigBundle(raw);
  if (bundle) return bundle;
  if (raw.startsWith("{")) return parseJson(raw);

  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(raw)?.[1].toLowerCase() ?? "";
  if (scheme === "ssh") return parseSsh(raw);
  if (scheme === "http" || scheme === "https" || scheme === "socks" || scheme === "socks5" || scheme === "socks5h") {
    const url = new URL(raw);
    if (scheme === "https" && !url.port && !url.username && !url.password) {
      return createCandidate("subscription", raw, {
        name: decode(url.hash.slice(1)) || "节点订阅",
        provider: url.hostname,
        host: url.hostname,
      });
    }
    return parseEndpoint(raw, scheme === "http" || scheme === "https" ? "http" : "socks5h");
  }
  const formats: Record<string, NodeImportFormat> = {
    vless: "vless",
    vmess: "vmess",
    trojan: "trojan",
    ss: "shadowsocks",
    shadowsocks: "shadowsocks",
    ssr: "shadowsocksr",
    shadowsocksr: "shadowsocksr",
    hysteria: "hysteria",
    hysteria2: "hysteria2",
    hy2: "hysteria2",
    tuic: "tuic",
    anytls: "anytls",
    shadowtls: "shadowtls",
    naive: "naive",
    snell: "snell",
    juicity: "juicity",
    mieru: "mieru",
  };
  if (["clash", "mihomo", "surge", "sing-box", "quantumult", "quantumultx", "loon", "stash", "shadowrocket", "sub", "subscription"].includes(scheme)) {
    return parseSubscriptionEnvelope(raw, scheme);
  }
  if (scheme === "ss") return parseShadowsocks(raw);
  if (scheme === "ssr") return parseShadowsocksR(raw);
  if (scheme === "vless") return parseVless(raw);
  if (formats[scheme]) return parseModernNode(raw, formats[scheme]);

  // v2rayN and Clash-compatible subscriptions are frequently copied as a
  // base64 text bundle instead of a URL. Store it as a compact, opaque bundle.
  const decodedBundle = decodeBase64Text(raw);
  if (decodedBundle && decodedBundle !== raw) {
    const decoded = parseConfigBundle(decodedBundle);
    if (decoded) {
      return createCandidate("subscription", raw, {
        name: "Base64 节点订阅",
        provider: "订阅合集",
      });
    }
  }

  const authority = /^([^:@\s]+):([^@\s]*)@([^:\s]+):(\d{1,5})$/.exec(raw);
  if (authority) {
    return createCandidate("http", raw, {
      provider: authority[3], host: authority[3], port: safePort(authority[4]), username: authority[1], password: authority[2],
    });
  }
  const legacy = /^([^:\s]+):(\d{1,5}):([^:\s]+):(.+)$/.exec(raw);
  if (legacy) {
    return createCandidate("http", raw, {
      provider: legacy[1], host: legacy[1], port: safePort(legacy[2]), username: legacy[3], password: legacy[4],
    });
  }
  throw new Error("未识别格式。可直接扫码或粘贴 HTTP、SOCKS5、SSH、WireGuard、OpenVPN、VLESS、VMess、Trojan、SS/SSR、Hysteria、TUIC、AnyTLS、ShadowTLS、Naive、Snell、Juicity、Mieru 或订阅配置");
}

export function importCategoryLabel(category: ResourceCategory) {
  return ({ residential: "住宅 IP", isp: "ISP", vps: "VPS", vpn: "VPN", subscription: "长期订阅" })[category];
}

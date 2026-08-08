"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QrScanner from "qr-scanner";
import { normalizeNativeProxyStatus } from "./native-proxy-bridge";
import type {
  NativeActiveProfile,
  NativeProxyBridge,
  NativeTrafficSnapshot,
} from "./native-proxy-bridge";

export type NativeProxyOption = {
  id: string;
  label: string;
  provider: string;
  category: "residential" | "isp" | "vps" | "vpn";
};

type ProxyProfileResponse = {
  profile: {
    providerId: string;
    protocol: string;
    host: string;
    port: number;
    username: string;
    passwordConfigured: boolean;
    sessionNote: string;
    updatedAt: string;
  } | null;
  suggestedProfile: {
    providerId: string;
    protocol: string;
    host: string;
    port: number;
    username: string;
    passwordConfigured: boolean;
    sessionNote: string;
  } | null;
  error?: string;
};

type ProfileDraft = {
  displayName: string;
  protocol: "http" | "socks5h";
  host: string;
  port: string;
  username: string;
  password: string;
  countryCode: string;
  routingMode: "APP_ONLY" | "ALL_APPS";
  sessionLimitMb: string;
  dailyLimitMb: string;
  planLimitMb: string;
};

type ImportedProxyConfig = Partial<
  Pick<
    ProfileDraft,
    | "displayName"
    | "protocol"
    | "host"
    | "port"
    | "username"
    | "password"
    | "countryCode"
  >
>;

const EMPTY_DRAFT: ProfileDraft = {
  displayName: "",
  protocol: "http",
  host: "",
  port: "",
  username: "",
  password: "",
  countryCode: "",
  routingMode: "APP_ONLY",
  sessionLimitMb: "",
  dailyLimitMb: "",
  planLimitMb: "",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max = 160) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function profileProtocol(value: string): ProfileDraft["protocol"] {
  return value === "socks5h" ? "socks5h" : "http";
}

function importedProtocol(value: string): ProfileDraft["protocol"] {
  const normalized = value.trim().toLowerCase().replace(/:$/, "");
  if (normalized === "http" || normalized === "https") return "http";
  if (
    normalized === "socks" ||
    normalized === "socks5" ||
    normalized === "socks5h"
  ) {
    return "socks5h";
  }
  throw new Error(
    `二维码协议“${normalized || "未知"}”暂不支持；当前可导入 HTTP 与 SOCKS5`,
  );
}

function decodedCredential(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function safeImportedHost(value: string) {
  const host = value.trim().replace(/^\[|\]$/g, "").toLowerCase();
  if (
    !host ||
    host.length > 253 ||
    /[\s\u0000-\u001f\u007f/@?#]/.test(host)
  ) {
    throw new Error("二维码里的代理服务器地址不正确");
  }
  return host;
}

function safeImportedPort(value: unknown) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("二维码里的代理端口不正确");
  }
  return String(port);
}

function parseProxyQr(rawValue: string): ImportedProxyConfig {
  const raw = rawValue.trim();
  if (!raw || raw.length > 4_096) {
    throw new Error("二维码内容为空或过长");
  }

  if (raw.startsWith("{")) {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new Error("二维码里的 JSON 配置无法读取");
    }
    if (!isRecord(value)) throw new Error("二维码配置格式不正确");
    const host = text(value.host ?? value.server, 253);
    const port = value.port;
    return {
      displayName: text(value.name ?? value.remarks ?? value.label, 120),
      protocol: importedProtocol(
        text(value.protocol ?? value.type, 24) || "http",
      ),
      host: safeImportedHost(host),
      port: safeImportedPort(port),
      username: text(value.username ?? value.user, 300),
      password: text(value.password ?? value.pass, 500),
      countryCode: text(value.countryCode ?? value.country, 2).toUpperCase(),
    };
  }

  const scheme = raw.match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1] ?? "";
  if (scheme) {
    if (["vmess", "vless", "trojan", "ss", "ssr", "hysteria2"].includes(
      scheme.toLowerCase(),
    )) {
      throw new Error(
        `识别到 ${scheme.toUpperCase()} 节点；当前安全核心只支持 HTTP 与 SOCKS5`,
      );
    }
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new Error("二维码里的代理链接不完整");
    }
    const queryHost =
      url.searchParams.get("host") || url.searchParams.get("server");
    const queryPort = url.searchParams.get("port");
    if (queryHost && queryPort) {
      return {
        displayName:
          url.searchParams.get("name") || decodedCredential(url.hash.slice(1)),
        protocol: importedProtocol(
          url.searchParams.get("protocol") ||
            url.searchParams.get("type") ||
            "http",
        ),
        host: safeImportedHost(queryHost),
        port: safeImportedPort(queryPort),
        username:
          url.searchParams.get("username") || url.searchParams.get("user") || "",
        password:
          url.searchParams.get("password") || url.searchParams.get("pass") || "",
        countryCode: (url.searchParams.get("country") || "").slice(0, 2).toUpperCase(),
      };
    }
    const protocol = importedProtocol(scheme);
    return {
      displayName: decodedCredential(url.hash.slice(1)),
      protocol,
      host: safeImportedHost(url.hostname),
      port: safeImportedPort(
        url.port || (scheme.toLowerCase() === "https" ? 443 : protocol === "http" ? 80 : 1080),
      ),
      username: decodedCredential(url.username),
      password: decodedCredential(url.password),
    };
  }

  const authorityMatch = raw.match(/^([^:@\s]+):([^@\s]*)@([^:\s]+):(\d{1,5})$/);
  if (authorityMatch) {
    return {
      protocol: "http",
      username: authorityMatch[1],
      password: authorityMatch[2],
      host: safeImportedHost(authorityMatch[3]),
      port: safeImportedPort(authorityMatch[4]),
    };
  }

  const parts = raw.split(":");
  if (parts.length >= 4) {
    return {
      protocol: "http",
      host: safeImportedHost(parts[0]),
      port: safeImportedPort(parts[1]),
      username: parts[2],
      password: parts.slice(3).join(":"),
    };
  }
  throw new Error("未识别到 HTTP 或 SOCKS5 节点配置");
}

function bytesFromMb(value: string) {
  if (!value.trim()) return 0;
  const amount = Number(value);
  const bytes = Math.round(amount * 1024 * 1024);
  return Number.isFinite(amount) &&
    amount > 0 &&
    Number.isSafeInteger(bytes)
    ? bytes
    : null;
}

function mbFromBytes(bytes: number) {
  return bytes > 0 ? String(bytes / (1024 * 1024)) : "";
}

function profileMatchesOption(
  profile: NativeActiveProfile | null,
  providerId: string,
) {
  return Boolean(
    profile &&
      (profile.id === providerId || profile.id.endsWith(`_${providerId}`)),
  );
}

function exactBytes(bytes: number) {
  const exact = Math.max(0, Math.trunc(bytes)).toLocaleString("zh-CN");
  if (bytes >= 1024 ** 3) {
    return `${(bytes / 1024 ** 3).toFixed(3)} GB · ${exact} B`;
  }
  if (bytes >= 1024 ** 2) {
    return `${(bytes / 1024 ** 2).toFixed(2)} MB · ${exact} B`;
  }
  if (bytes >= 1024) {
    return `${(bytes / 1024).toFixed(2)} KB · ${exact} B`;
  }
  return `${exact} B`;
}

function trafficTotal(traffic: NativeTrafficSnapshot) {
  return traffic.sessionBytes || traffic.uploadBytes + traffic.downloadBytes;
}

export default function NativeProxyWidget({
  bridge,
  username,
  options,
  compact = false,
  onConnectionStarted,
}: {
  bridge: NativeProxyBridge;
  username: string;
  options: NativeProxyOption[];
  compact?: boolean;
  onConnectionStarted?: () => void;
}) {
  const firstId = options[0]?.id ?? "";
  const [selectedId, setSelectedId] = useState(firstId);
  const [draft, setDraft] = useState<ProfileDraft>(() => ({
    ...EMPTY_DRAFT,
    displayName: options[0]?.label ?? "",
  }));
  const [passwordConfigured, setPasswordConfigured] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [localPolicyReady, setLocalPolicyReady] = useState(false);
  const [busy, setBusy] = useState<
    "save" | "connect" | "disconnect" | "update" | ""
  >("");
  const [message, setMessage] = useState("");
  const [updateMessage, setUpdateMessage] = useState("");
  const [qrOpen, setQrOpen] = useState(false);
  const [qrMessage, setQrMessage] = useState("");
  const [qrReady, setQrReady] = useState(false);
  const requestVersion = useRef(0);
  const qrVideo = useRef<HTMLVideoElement | null>(null);
  const qrScanner = useRef<QrScanner | null>(null);
  const qrFileInput = useRef<HTMLInputElement | null>(null);
  const bridgeReady = bridge.ready;
  const bridgeConnected = bridge.status.state === "CONNECTED";
  const refreshNative = bridge.refresh;
  const sendNativeCommand = bridge.sendCommand;

  const activeId = options.some((option) => option.id === selectedId)
    ? selectedId
    : firstId;
  const selectedOption = useMemo(
    () => options.find((option) => option.id === activeId) ?? null,
    [activeId, options],
  );

  const updateDraft = useCallback(
    <K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) => {
      setDraft((current) => ({ ...current, [key]: value }));
    },
    [],
  );

  const applyQrPayload = useCallback((raw: string) => {
    try {
      const imported = parseProxyQr(raw);
      setDraft((current) => ({
        ...current,
        ...imported,
        displayName: imported.displayName || current.displayName,
        countryCode: imported.countryCode || current.countryCode,
      }));
      setQrReady(true);
      setQrMessage("");
      setMessage(
        `已识别 ${imported.protocol === "socks5h" ? "SOCKS5" : "HTTP"} 节点，点一次“导入并连接”即可安全写入`,
      );
      setQrOpen(false);
      try {
        navigator.vibrate?.(12);
      } catch {}
    } catch (error) {
      setQrMessage(
        error instanceof Error ? error.message : "二维码配置无法读取",
      );
    }
  }, []);

  useEffect(() => {
    if (!qrOpen || !qrVideo.current) return;
    const scanner = new QrScanner(
      qrVideo.current,
      (result) => applyQrPayload(result.data),
      {
        preferredCamera: "environment",
        maxScansPerSecond: 8,
        highlightScanRegion: true,
        highlightCodeOutline: true,
        returnDetailedScanResult: true,
        onDecodeError: (error) => {
          if (error === QrScanner.NO_QR_CODE_FOUND) return;
        },
      },
    );
    qrScanner.current = scanner;
    void scanner.start().catch(() => {
      setQrMessage("相机暂时不可用，可以改为从相册选择二维码");
    });
    return () => {
      scanner.destroy();
      if (qrScanner.current === scanner) qrScanner.current = null;
    };
  }, [applyQrPayload, qrOpen]);

  async function scanQrFile(file: File | null) {
    if (!file) return;
    setQrMessage("正在本机识别二维码…");
    try {
      const result = await QrScanner.scanImage(file, {
        returnDetailedScanResult: true,
        alsoTryWithoutScanRegion: true,
      });
      applyQrPayload(result.data);
    } catch {
      setQrMessage("这张图片中没有识别到清晰的二维码");
    } finally {
      if (qrFileInput.current) qrFileInput.current.value = "";
    }
  }

  useEffect(() => {
    if (!activeId && firstId) {
      window.queueMicrotask(() => setSelectedId(firstId));
    }
  }, [activeId, firstId]);

  useEffect(() => {
    if (!bridge.ready || !selectedOption) return;
    const version = ++requestVersion.current;
    const controller = new AbortController();
    window.queueMicrotask(() => {
      setLoadingProfile(true);
      setLocalPolicyReady(false);
      setMessage("");
      setPasswordConfigured(false);
      setDraft((current) => ({
        ...EMPTY_DRAFT,
        displayName: selectedOption.label,
        routingMode: current.routingMode,
      }));
    });

    void (async () => {
      try {
        const [response, nativeStatusValue] = await Promise.all([
          fetch(
            `/api/proxy-profile?target=${encodeURIComponent(selectedOption.id)}`,
            {
              cache: "no-store",
              credentials: "same-origin",
              signal: controller.signal,
            },
          ),
          sendNativeCommand<unknown>("get_status"),
        ]);
        const result = (await response.json().catch(() => ({}))) as
          ProxyProfileResponse;
        if (!response.ok) {
          throw new Error(result.error || "代理资料暂时无法读取");
        }
        if (version !== requestVersion.current) return;
        const cloudProfile = result.profile ?? result.suggestedProfile;
        const nativeStatus = normalizeNativeProxyStatus(nativeStatusValue);
        const nativeProfile = profileMatchesOption(
          nativeStatus.activeProfile,
          selectedOption.id,
        )
          ? nativeStatus.activeProfile
          : null;
        setPasswordConfigured(
          Boolean(
            result.profile?.passwordConfigured ||
              nativeProfile?.passwordConfigured,
          ),
        );
        setDraft({
          ...EMPTY_DRAFT,
          displayName: nativeProfile?.displayName || selectedOption.label,
          protocol: profileProtocol(
            cloudProfile?.protocol ?? nativeProfile?.protocol ?? "http",
          ),
          host: cloudProfile?.host || nativeProfile?.host || "",
          port: cloudProfile?.port
            ? String(cloudProfile.port)
            : nativeProfile?.port
              ? String(nativeProfile.port)
              : "",
          // Native status intentionally never returns login names.  A cloud profile may provide
          // a user-editable hint, but the encrypted Android profile remains write-only to JS.
          username: cloudProfile?.username || "",
          password: "",
          countryCode: nativeProfile?.countryCode || "",
          routingMode: nativeProfile?.routingMode || "APP_ONLY",
          sessionLimitMb: mbFromBytes(
            nativeProfile?.sessionByteLimit ?? 0,
          ),
          dailyLimitMb: mbFromBytes(nativeProfile?.dailyByteLimit ?? 0),
          planLimitMb: mbFromBytes(nativeProfile?.planByteLimit ?? 0),
        });
        setLocalPolicyReady(true);
      } catch (error: unknown) {
        if (controller.signal.aborted || version !== requestVersion.current) {
          return;
        }
        setMessage(
          error instanceof Error
            ? `${error.message}；为避免覆盖本机限额，暂时禁止保存`
            : "代理资料或本机保护规则暂时无法读取；为避免覆盖限额，暂时禁止保存",
        );
      } finally {
        if (
          !controller.signal.aborted &&
          version === requestVersion.current
        ) {
          setLoadingProfile(false);
        }
      }
    })();

    return () => controller.abort();
  }, [bridge.ready, selectedOption, sendNativeCommand]);

  useEffect(() => {
    if (!bridgeReady) return;
    let active = true;
    let running = false;
    const poll = async () => {
      if (!active || running) return;
      running = true;
      try {
        await refreshNative(activeId);
      } finally {
        running = false;
      }
    };
    void poll();
    const timer = window.setInterval(
      () => void poll(),
      bridgeConnected ? 2_500 : 10_000,
    );
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    activeId,
    bridgeConnected,
    bridgeReady,
    refreshNative,
  ]);

  async function saveProfile(connectAfterSave = false) {
    if (!selectedOption) return;
    if (!localPolicyReady) {
      setMessage("本机保护规则尚未读取完成，已阻止保存以避免覆盖现有限额");
      return;
    }
    const profileDraft = draft;
    const port = Number(profileDraft.port);
    const sessionByteLimit = bytesFromMb(profileDraft.sessionLimitMb);
    const dailyByteLimit = bytesFromMb(profileDraft.dailyLimitMb);
    const planByteLimit = bytesFromMb(profileDraft.planLimitMb);
    if (
      !profileDraft.host.trim() ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535
    ) {
      setMessage("请填写正确的代理网关和端口");
      return;
    }
    if (!profileDraft.password) {
      setMessage(
        passwordConfigured
          ? "云端密码不会回传；首次写入本机请重新输入代理密码"
          : "请输入代理密码，本页不会从服务器读取密码明文",
      );
      return;
    }
    if (
      sessionByteLimit === null ||
      dailyByteLimit === null ||
      planByteLimit === null
    ) {
      setMessage("流量上限请填写大于 0 的 MB 数字，或留空不限制");
      return;
    }

    setBusy("save");
    setMessage("");
    let stageId = "";
    try {
      const staged = await bridge.sendCommand<unknown>("stage_profile", {
        owner: username,
        providerId: selectedOption.id,
        displayName: profileDraft.displayName.trim() || selectedOption.label,
        provider: selectedOption.provider || selectedOption.label,
        protocol: profileDraft.protocol,
        host: profileDraft.host.trim().toLowerCase(),
        port,
        username: profileDraft.username.trim(),
        password: profileDraft.password,
        countryCode: profileDraft.countryCode.trim().toUpperCase(),
        routingMode: profileDraft.routingMode,
        sessionByteLimit,
        dailyByteLimit,
        planByteLimit,
      });
      stageId = isRecord(staged) ? text(staged.stageId, 160) : "";
      if (!stageId) throw new Error("本机未返回安全暂存编号");

      const response = await fetch("/api/proxy-profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          providerId: selectedOption.id,
          protocol: profileDraft.protocol,
          host: profileDraft.host.trim().toLowerCase(),
          port,
          username: profileDraft.username.trim(),
          password: profileDraft.password,
          sessionNote: "由天下无敌节点连接安全同步",
        }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) throw new Error(result.error || "云端资料保存失败");

      await bridge.sendCommand("commit_profile", { stageId });
      stageId = "";
      setPasswordConfigured(true);
      setQrReady(false);
      if (connectAfterSave) {
        if (bridge.capabilities?.vpnAvailable === true) {
          await bridge.sendCommand(
            "connect",
            { profileId: selectedOption.id },
            15_000,
          );
          setMessage("配置已导入，正在建立安全连接");
          onConnectionStarted?.();
        } else {
          setMessage(
            "配置已安全导入；当前安装包的代理隧道尚未开放，因此没有伪装成已连接",
          );
        }
      } else {
        setMessage("已安全写入本机，并同步不含明文展示的云端资料");
      }
      await bridge.refresh(selectedOption.id);
    } catch (error) {
      if (stageId) {
        await bridge
          .sendCommand("discard_profile", { stageId }, 2_000)
          .catch(() => undefined);
      }
      setMessage(error instanceof Error ? error.message : "代理配置保存失败");
    } finally {
      setDraft((current) => ({ ...current, password: "" }));
      setBusy("");
    }
  }

  async function toggleConnection() {
    if (!selectedOption || busy) return;
    const command = bridgeConnected ? "disconnect" : "connect";
    setBusy(command);
    setMessage("");
    try {
      await bridge.sendCommand(
        command,
        command === "connect" ? { profileId: selectedOption.id } : {},
        15_000,
      );
      setMessage(
        command === "connect"
          ? "连接请求已交给 App，状态会自动更新"
          : "当前节点已断开",
      );
      await bridge.refresh(selectedOption.id);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "节点连接操作失败",
      );
    } finally {
      setBusy("");
    }
  }

  async function checkUpdate() {
    setBusy("update");
    setUpdateMessage("");
    try {
      const result = await bridge.sendCommand<unknown>(
        "check_update",
        {},
        20_000,
      );
      if (!isRecord(result)) {
        setUpdateMessage("已完成更新检查");
      } else if (result.available === true) {
        setUpdateMessage(
          `发现新版本 ${text(result.versionName, 40) || text(result.version, 40) || ""}`.trim(),
        );
      } else {
        setUpdateMessage(
          text(result.message, 120) || "当前已经是最新版本",
        );
      }
    } catch (error) {
      setUpdateMessage(
        error instanceof Error ? error.message : "暂时无法检查更新",
      );
    } finally {
      setBusy("");
    }
  }

  if (bridge.availability !== "ready") {
    return (
      <section className="settings-group native-proxy-browser-note">
        <span className="settings-icon native" aria-hidden="true">天</span>
        <div>
          <strong>节点连接</strong>
          <small>
            {bridge.availability === "checking"
              ? "正在确认 App 安全通道…"
              : bridge.availability === "error"
                ? bridge.lastError || "本机安全通道暂不可用"
                : "请在“天下无敌”安卓 App 内配置和连接当前节点"}
          </small>
        </div>
      </section>
    );
  }

  const localTotal = trafficTotal(bridge.traffic);
  const localMeterAvailable = bridge.capabilities?.localTrafficAvailable === true;

  if (compact) {
    const localProfileConfigured = Boolean(
      selectedOption &&
        (profileMatchesOption(bridge.status.activeProfile, selectedOption.id) ||
          bridge.status.profileId === selectedOption.id ||
          bridge.status.profileId.endsWith(`_${selectedOption.id}`)),
    );
    const profileConfigured = bridgeConnected || localProfileConfigured;
    const protectionMode =
      draft.routingMode === "ALL_APPS" ? "全设备" : "仅指定应用";
    const sessionLimit = draft.sessionLimitMb
      ? `${draft.sessionLimitMb} MB`
      : "未设置";
    const dailyLimit = draft.dailyLimitMb
      ? `${draft.dailyLimitMb} MB`
      : "未设置";

    return (
      <section
        className="native-quick-control"
        aria-labelledby="native-quick-control-title"
      >
        <div
          className={`native-quick-status ${bridgeConnected ? "is-connected" : ""}`}
        >
          <span className="native-quick-orbit" aria-hidden="true"><i /></span>
          <div>
            <small id="native-quick-control-title">
              {bridge.status.state === "CONNECTING"
                ? "正在建立连接"
                : bridgeConnected
                  ? "安全连接运行中"
                  : profileConfigured
                    ? "节点已准备"
                    : "节点尚未配置"}
            </small>
            <strong>{selectedOption?.label || "选择一个代理节点"}</strong>
            <span>
              {profileConfigured
                ? `${protectionMode} · 本机安全存储`
                : "请扫码导入本机连接配置"}
            </span>
          </div>
          <button
            type="button"
            className={bridgeConnected ? "is-stop" : ""}
            onClick={() => {
              if (!profileConfigured) return;
              void toggleConnection();
            }}
            disabled={
              Boolean(busy) ||
              loadingProfile ||
              !selectedOption ||
              (!bridgeConnected &&
                profileConfigured &&
                bridge.capabilities?.vpnAvailable !== true) ||
              !profileConfigured
            }
          >
            {busy === "connect" || busy === "disconnect"
              ? "处理中"
              : bridgeConnected
                ? "断开"
                : profileConfigured
                  ? "连接"
                  : "未配置"}
          </button>
        </div>

        <div className="native-protection-overview">
          <header>
            <span className="native-protection-shield" aria-hidden="true">◇</span>
            <div>
              <strong>手机流量保护</strong>
              <small>
                {bridge.capabilities?.hardStopAvailable
                  ? "本机硬限额可执行"
                  : "保护规则已保存，硬断流待核心支持"}
              </small>
            </div>
            <b className={draft.routingMode === "APP_ONLY" ? "is-safe" : ""}>
              {protectionMode}
            </b>
          </header>
          <div>
            <span><small>单次上限</small><strong>{sessionLimit}</strong></span>
            <span><small>每日上限</small><strong>{dailyLimit}</strong></span>
            <span>
              <small>本次会话</small>
              <strong>
                {localMeterAvailable
                  ? exactBytes(localTotal).split(" · ")[0]
                  : "连接后计量"}
              </strong>
            </span>
          </div>
        </div>

        {(message || bridge.lastError || bridge.status.lastError) && (
          <p className="native-proxy-message" role="status">
            {message || bridge.lastError || bridge.status.lastError}
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      className={`settings-group native-proxy-widget ${compact ? "is-compact" : ""}`}
      aria-labelledby="native-proxy-title"
    >
      <header className="settings-group-heading native-proxy-heading">
        <span className="settings-icon native" aria-hidden="true">天</span>
        <div>
          <strong id="native-proxy-title">节点连接</strong>
          <small>
            {bridge.capabilities?.vpnAvailable
              ? bridge.capabilities.exactLocalBytes
                ? "系统 VPN 隧道与本机精确计量已就绪"
                : bridge.capabilities.localTrafficAvailable
                  ? "系统 VPN 隧道可用；实时显示出口隧道字节与流向"
                  : "系统 VPN 实验隧道可用；本机计量待设备支持"
              : "App 通信正常；正式版代理隧道暂未开放"}
          </small>
        </div>
        <span
          className={`native-channel-badge ${
            bridge.capabilities?.vpnAvailable ? "is-ready" : ""
          }`}
        >
          <i />
          本机
        </span>
      </header>

      <div
        className={`native-proxy-hero ${
          bridgeConnected ? "is-connected" : ""
        }`}
      >
        <span className="native-proxy-orbit" aria-hidden="true">
          <i />
        </span>
        <div>
          <small>
            {bridge.status.state === "CONNECTING"
              ? "正在建立安全隧道"
              : bridgeConnected
                ? "本机隧道运行中"
                : "本机隧道未连接"}
          </small>
          <strong>
            {bridge.status.displayName ||
              selectedOption?.label ||
              "选择一个代理"}
          </strong>
          <span>
            {bridgeConnected
              ? bridge.status.routingMode === "ALL_APPS"
                ? "全设备流量"
                : "仅指定应用"
              : "默认采用省流的指定应用模式"}
          </span>
        </div>
        <button
          type="button"
          className={bridgeConnected ? "is-stop" : ""}
          onClick={() =>
            void (qrReady ? saveProfile(true) : toggleConnection())
          }
          disabled={
            qrReady
              ? Boolean(busy) || loadingProfile || !localPolicyReady
              : Boolean(busy) ||
                !selectedOption ||
                (!bridgeConnected &&
                  bridge.capabilities?.vpnAvailable !== true)
          }
        >
          {busy === "save"
            ? "正在导入"
            : qrReady
              ? "导入并连接"
              : busy === "connect" || busy === "disconnect"
            ? "处理中"
            : bridgeConnected
              ? "断开"
              : "连接"}
        </button>
      </div>

      <div className="native-traffic-grid">
        <article>
          <span>
            本次会话
            {localMeterAvailable
              ? ` · ${bridge.traffic.measurementLabel || "出口隧道"}`
              : ""}
          </span>
          <strong>
            {localMeterAvailable
              ? exactBytes(localTotal)
              : "连接后显示"}
          </strong>
          <small>
            {localMeterAvailable
              ? `上行 ${exactBytes(bridge.traffic.uploadBytes)} · 下行 ${exactBytes(
                  bridge.traffic.downloadBytes,
                )}`
              : "使用安全的本机计量，不会开启可被其他 App 访问的本地 metrics 端口"}
          </small>
        </article>
        <article>
          <span>今日累计 · 本地计量</span>
          <strong>
            {localMeterAvailable
              ? exactBytes(bridge.traffic.todayBytes)
              : "等待连接"}
          </strong>
          <small>
            {bridge.capabilities?.exactLocalBytes
              ? "本地统计与服务商账单口径可能包含不同协议开销，请继续用首页余量交叉对照"
              : bridge.traffic.measurementNote ||
                "出口字节含加密与协议开销，不会伪装成服务商账单扣费"}
          </small>
        </article>
      </div>

      {bridge.capabilities?.flowObservationAvailable && (
        <section className="native-flow-summary" aria-label="出口流向">
          <header>
            <div>
              <strong>出口流向</strong>
              <small>
                {bridge.traffic.flowNote ||
                  "连接后在此显示 VPN 可观察到的应用与目标连接"}
              </small>
            </div>
            <span>{bridge.traffic.flowSummary.length ? "已观察" : "等待流量"}</span>
          </header>
          {bridge.traffic.flowSummary.length ? (
            <ol>
              {bridge.traffic.flowSummary.map((flow) => (
                <li
                  key={`${flow.application}-${flow.protocol}-${flow.destination}-${flow.port}`}
                >
                  <span>{flow.application}</span>
                  <small>{flow.protocol} · {flow.destination}:{flow.port}</small>
                  <b>{flow.observations} 次</b>
                </li>
              ))}
            </ol>
          ) : (
            <p>尚未观察到可归属的出口连接。</p>
          )}
        </section>
      )}

      {options.length === 0 ? (
        <div className="native-proxy-empty">
          请先在住宅代理、ISP、VPS 或 VPN 分类中添加一个代理资源。
        </div>
      ) : (
        <div className="native-profile-form" aria-busy={loadingProfile}>
          <div className="native-qr-import">
            <span className="native-qr-icon" aria-hidden="true">⌗</span>
            <span>
              <strong>扫码配置节点</strong>
              <small>二维码只在手机本机识别，不上传图片</small>
            </span>
            <button
              type="button"
              onClick={() => {
                setQrMessage("将节点二维码放入取景框");
                setQrOpen(true);
              }}
              disabled={Boolean(busy)}
            >
              扫一扫
            </button>
            <button
              type="button"
              className="is-secondary"
              onClick={() => qrFileInput.current?.click()}
              disabled={Boolean(busy)}
            >
              相册
            </button>
            <input
              ref={qrFileInput}
              type="file"
              accept="image/*"
              onChange={(event) =>
                void scanQrFile(event.target.files?.[0] ?? null)
              }
              tabIndex={-1}
              aria-hidden="true"
            />
          </div>
          {!qrOpen && qrMessage && (
            <p className="native-qr-message" role="status">{qrMessage}</p>
          )}

          {qrOpen && (
            <div className="native-qr-camera" role="dialog" aria-label="扫描节点二维码">
              <header>
                <span>
                  <strong>扫描节点二维码</strong>
                  <small>{qrMessage || "正在打开后置相机…"}</small>
                </span>
                <button
                  type="button"
                  onClick={() => setQrOpen(false)}
                  aria-label="关闭二维码扫描"
                >
                  ×
                </button>
              </header>
              <div className="native-qr-viewport">
                <video ref={qrVideo} muted playsInline />
                <span className="native-qr-frame" aria-hidden="true"><i /></span>
              </div>
              <footer>
                <button
                  type="button"
                  onClick={() => qrFileInput.current?.click()}
                >
                  从相册选择二维码
                </button>
                <small>支持 HTTP、HTTPS 与 SOCKS5 节点</small>
              </footer>
            </div>
          )}

          <details className="native-profile-advanced">
            <summary>
              <span>
                <strong>手动配置与流量保护</strong>
                <small>扫码无法识别时再展开填写</small>
              </span>
              <i aria-hidden="true">⌄</i>
            </summary>
            <div className="native-profile-advanced-body">
          <div className="native-profile-row is-wide">
            <label>
              <span>代理资源</span>
              <select
                value={activeId}
                onChange={(event) => setSelectedId(event.target.value)}
                disabled={Boolean(busy)}
              >
                {options.map((option) => (
                  <option value={option.id} key={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>显示名称</span>
              <input
                value={draft.displayName}
                onChange={(event) =>
                  updateDraft("displayName", event.target.value)
                }
                maxLength={120}
              />
            </label>
          </div>

          <div className="native-profile-row protocol-row">
            <label>
              <span>协议</span>
              <select
                value={draft.protocol}
                onChange={(event) =>
                  updateDraft(
                    "protocol",
                    profileProtocol(event.target.value),
                  )
                }
              >
                <option value="http">HTTP / HTTPS 流量</option>
                <option value="socks5h">SOCKS5H</option>
              </select>
            </label>
            <label>
              <span>国家代码（可选）</span>
              <input
                value={draft.countryCode}
                onChange={(event) =>
                  updateDraft(
                    "countryCode",
                    event.target.value.replace(/[^a-z]/gi, "").slice(0, 2),
                  )
                }
                placeholder="US"
                autoCapitalize="characters"
              />
            </label>
          </div>

          <div className="native-profile-row gateway-row">
            <label>
              <span>代理网关</span>
              <input
                value={draft.host}
                onChange={(event) => updateDraft("host", event.target.value)}
                inputMode="url"
                placeholder="gateway.example.com"
                autoCapitalize="none"
                spellCheck={false}
              />
            </label>
            <label>
              <span>端口</span>
              <input
                value={draft.port}
                onChange={(event) =>
                  updateDraft(
                    "port",
                    event.target.value.replace(/\D/g, "").slice(0, 5),
                  )
                }
                inputMode="numeric"
                placeholder="823"
              />
            </label>
          </div>

          <div className="native-profile-row is-wide">
            <label>
              <span>代理账号</span>
              <input
                value={draft.username}
                onChange={(event) =>
                  updateDraft("username", event.target.value)
                }
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
              />
            </label>
            <label>
              <span>代理密码</span>
              <input
                type="password"
                value={draft.password}
                onChange={(event) =>
                  updateDraft("password", event.target.value)
                }
                autoCapitalize="none"
                autoComplete="new-password"
                spellCheck={false}
                placeholder={
                  passwordConfigured
                    ? "云端已有记录，请为本机重新输入"
                    : "仅在保存时送入本机安全存储"
                }
              />
            </label>
          </div>

          {passwordConfigured && (
            <p className="native-password-note">
              云端只告诉 App“已有密码”，绝不会把密码明文下载回来；首次安装或换手机需要重新输入一次。
            </p>
          )}

          <div className="native-routing-picker">
            <button
              type="button"
              className={draft.routingMode === "APP_ONLY" ? "is-active" : ""}
              onClick={() => updateDraft("routingMode", "APP_ONLY")}
            >
              <strong>仅指定应用</strong>
              <span>默认省流，适合昂贵住宅代理</span>
            </button>
            <button
              type="button"
              className={draft.routingMode === "ALL_APPS" ? "is-active" : ""}
              onClick={() => {
                if (
                  window.confirm(
                    "全设备模式会让手机中其他应用也消耗代理流量。确定改为全设备吗？",
                  )
                ) {
                  updateDraft("routingMode", "ALL_APPS");
                }
              }}
            >
              <strong>全设备</strong>
              <span>可能快速消耗付费流量</span>
            </button>
          </div>

          {draft.routingMode === "ALL_APPS" && (
            <div className="native-all-apps-warning">
              {bridge.capabilities?.hardStopAvailable
                ? "全设备模式已选择。连接前请确认会话和每日流量上限。"
                : "全设备模式已选择，但当前实验核心无法执行硬流量上限，请勿用于昂贵流量。"}
            </div>
          )}

          <div className="native-limit-grid">
            <label>
              <span>单次上限</span>
              <div>
                <input
                  value={draft.sessionLimitMb}
                  onChange={(event) =>
                    updateDraft("sessionLimitMb", event.target.value)
                  }
                  inputMode="decimal"
                  placeholder="不限制"
                />
                <b>MB</b>
              </div>
            </label>
            <label>
              <span>每日上限</span>
              <div>
                <input
                  value={draft.dailyLimitMb}
                  onChange={(event) =>
                    updateDraft("dailyLimitMb", event.target.value)
                  }
                  inputMode="decimal"
                  placeholder="不限制"
                />
                <b>MB</b>
              </div>
            </label>
            <label>
              <span>套餐上限</span>
              <div>
                <input
                  value={draft.planLimitMb}
                  onChange={(event) =>
                    updateDraft("planLimitMb", event.target.value)
                  }
                  inputMode="decimal"
                  placeholder="不限制"
                />
                <b>MB</b>
              </div>
            </label>
          </div>

          {bridge.capabilities?.hardStopAvailable !== true && (
            <div className="native-all-apps-warning">
              三项限额会安全保存在本机，但当前实验核心不会执行自动断网；恢复硬限额前不会宣称已生效。
            </div>
          )}

          <button
            className="native-profile-save"
            type="button"
            onClick={() => void saveProfile()}
            disabled={Boolean(busy) || loadingProfile || !localPolicyReady}
          >
            {busy === "save" ? "正在安全写入…" : "保存到本机并同步云端"}
          </button>
            </div>
          </details>
        </div>
      )}

      {(message || bridge.lastError || bridge.status.lastError) && (
        <p className="native-proxy-message" role="status">
          {message || bridge.lastError || bridge.status.lastError}
        </p>
      )}

      <footer className="native-proxy-footer">
        <div>
          <span>
            本机核心{" "}
            {bridge.capabilities?.versionName
              ? `v${bridge.capabilities.versionName}`
              : "已连接"}
          </span>
          {updateMessage && <small>{updateMessage}</small>}
        </div>
        {bridge.capabilities?.updateCheckAvailable !== false && (
          <button
            type="button"
            onClick={() => void checkUpdate()}
            disabled={Boolean(busy)}
          >
            {busy === "update" ? "检查中…" : "检查更新"}
          </button>
        )}
      </footer>
    </section>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type JsonRecord = Record<string, unknown>;

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: number;
};

type NativeMessageEndpoint = {
  postMessage: (message: string) => void;
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  onmessageerror?: ((event: MessageEvent<unknown>) => void) | null;
  start?: () => void;
  close?: () => void;
};

declare global {
  interface Window {
    // Injected only by AndroidX WebKit for the exact trusted app origin. It is a
    // MessagePort-shaped fallback for WebViews that fail to transfer page ports.
    TianxiaNative?: NativeMessageEndpoint;
  }
}

export type NativeCapabilities = {
  vpnAvailable: boolean;
  hardStopPolicySync: boolean;
  exactLocalBytes: boolean;
  localTrafficAvailable: boolean;
  hardStopAvailable: boolean;
  secureProfileStorage: boolean;
  updateCheckAvailable: boolean;
  appRoutingAvailable: boolean;
  flowObservationAvailable: boolean;
  trafficMeterMode: "TUN_PAYLOAD_EXACT" | "RELAY_UID_ESTIMATED" | "UNAVAILABLE";
  versionName: string;
};

export type NativeFlowSummary = {
  application: string;
  protocol: string;
  destination: string;
  port: number;
  observations: number;
  lastObservedAt: number;
};

export type NativeActiveProfile = {
  id: string;
  displayName: string;
  provider: string;
  protocol: "http" | "socks5h" | "vless";
  host: string;
  port: number;
  passwordConfigured: boolean;
  countryCode: string;
  routingMode: "APP_ONLY" | "ALL_APPS";
  sessionByteLimit: number;
  dailyByteLimit: number;
  planByteLimit: number;
};

export type NativeProxyStatus = {
  connected: boolean;
  state: string;
  profileId: string;
  displayName: string;
  provider: string;
  routingMode: "APP_ONLY" | "ALL_APPS" | "";
  connectedAt: string;
  lastError: string;
  activeProfile: NativeActiveProfile | null;
};

export type NativeTrafficSnapshot = {
  profileId: string;
  uploadBytes: number;
  downloadBytes: number;
  sessionBytes: number;
  todayBytes: number;
  planBytes: number;
  updatedAt: string;
  exact: boolean;
  source: string;
  measurementMode: "TUN_PAYLOAD_EXACT" | "RELAY_UID_ESTIMATED" | "UNAVAILABLE";
  measurementLabel: string;
  measurementNote: string;
  flowNote: string;
  flowSummary: NativeFlowSummary[];
};

export type NativeProxyBridge = {
  availability: "checking" | "ready" | "unavailable" | "error";
  ready: boolean;
  capabilities: NativeCapabilities | null;
  status: NativeProxyStatus;
  traffic: NativeTrafficSnapshot;
  lastError: string;
  sendCommand: <T = unknown>(
    command: string,
    payload?: JsonRecord,
    timeoutMs?: number,
  ) => Promise<T>;
  refresh: (profileId?: string) => Promise<void>;
  prepareLogout: () => Promise<void>;
};

const EMPTY_STATUS: NativeProxyStatus = {
  connected: false,
  state: "DISCONNECTED",
  profileId: "",
  displayName: "",
  provider: "",
  routingMode: "",
  connectedAt: "",
  lastError: "",
  activeProfile: null,
};

const EMPTY_TRAFFIC: NativeTrafficSnapshot = {
  profileId: "",
  uploadBytes: 0,
  downloadBytes: 0,
  sessionBytes: 0,
  todayBytes: 0,
  planBytes: 0,
  updatedAt: "",
  exact: false,
  source: "",
  measurementMode: "UNAVAILABLE",
  measurementLabel: "",
  measurementNote: "",
  flowNote: "",
  flowSummary: [],
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRecord(value: unknown): JsonRecord | null {
  if (isRecord(value)) return value;
  if (typeof value !== "string" || value.length > 256_000) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function asText(value: unknown, max = 240) {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function asBytes(value: unknown): number | null {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : null;
}

function pickBytes(source: JsonRecord, keys: string[]) {
  for (const key of keys) {
    const value = asBytes(source[key]);
    if (value !== null) return value;
  }
  return null;
}

function normalizeCapabilities(value: unknown): NativeCapabilities {
  const source = isRecord(value) ? value : {};
  const exactLocalBytes =
    source.exactLocalBytes === true || source.exactTunnelTotals === true;
  return {
    vpnAvailable: source.vpnAvailable === true,
    hardStopPolicySync: source.hardStopPolicySync === true,
    exactLocalBytes,
    localTrafficAvailable: source.localTrafficAvailable === true,
    hardStopAvailable:
      source.hardStopAvailable === true && exactLocalBytes,
    secureProfileStorage:
      source.secureProfileStorage === true ||
      source.keystoreAvailable === true,
    updateCheckAvailable: source.updateCheckAvailable !== false,
    appRoutingAvailable:
      source.appRoutingAvailable === true ||
      source.perAppRoutingAvailable === true,
    flowObservationAvailable: source.flowObservationAvailable === true,
    trafficMeterMode:
      source.trafficMeterMode === "TUN_PAYLOAD_EXACT" ||
      source.trafficMeterMode === "RELAY_UID_ESTIMATED"
        ? source.trafficMeterMode
        : "UNAVAILABLE",
    versionName: asText(source.versionName ?? source.appVersion, 40),
  };
}

function normalizeFlowSummary(value: unknown): NativeFlowSummary[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!isRecord(item)) return [];
    const port = asBytes(item.port);
    const observations = asBytes(item.observations);
    const lastObservedAt = asBytes(item.lastObservedAt);
    const application = asText(item.application, 120);
    const destination = asText(item.destination, 80);
    if (
      !application ||
      !destination ||
      port === null ||
      port < 1 ||
      port > 65_535 ||
      observations === null ||
      lastObservedAt === null
    ) {
      return [];
    }
    return [{
      application,
      protocol: asText(item.protocol, 12) || "IP",
      destination,
      port,
      observations,
      lastObservedAt,
    }];
  }).slice(0, 8);
}

function normalizeActiveProfile(value: unknown): NativeActiveProfile | null {
  if (!isRecord(value)) return null;
  const id = asText(value.id, 100);
  const routingMode = asText(value.routingMode, 20);
  const port = asBytes(value.port);
  const sessionByteLimit = asBytes(value.sessionByteLimit);
  const dailyByteLimit = asBytes(value.dailyByteLimit);
  const planByteLimit = asBytes(value.planByteLimit);
  if (
    !id ||
    (routingMode !== "APP_ONLY" && routingMode !== "ALL_APPS") ||
    port === null ||
    port < 1 ||
    port > 65_535 ||
    sessionByteLimit === null ||
    dailyByteLimit === null ||
    planByteLimit === null
  ) {
    return null;
  }
  return {
    id,
    displayName: asText(value.displayName, 120),
    provider: asText(value.provider, 120),
    protocol:
      value.protocol === "socks5h"
        ? "socks5h"
        : value.protocol === "vless"
          ? "vless"
          : "http",
    host: asText(value.host, 253),
    port,
    passwordConfigured: value.passwordConfigured === true,
    countryCode: asText(value.countryCode, 2).toUpperCase(),
    routingMode,
    sessionByteLimit,
    dailyByteLimit,
    planByteLimit,
  };
}

export function normalizeNativeProxyStatus(
  value: unknown,
  previous: NativeProxyStatus = EMPTY_STATUS,
): NativeProxyStatus {
  const source = isRecord(value) ? value : {};
  const hasActiveProfile = Object.prototype.hasOwnProperty.call(
    source,
    "activeProfile",
  );
  const activeProfile = hasActiveProfile
    ? normalizeActiveProfile(source.activeProfile)
    : previous.activeProfile;
  const state = asText(source.state ?? source.status, 40).toUpperCase();
  const connected =
    source.connected === true ||
    state === "CONNECTED" ||
    state === "CONNECTING";
  const routingMode = asText(source.routingMode, 20);
  return {
    connected,
    state: state || (connected ? "CONNECTED" : "DISCONNECTED"),
    profileId:
      asText(source.profileId, 100) ||
      activeProfile?.id ||
      previous.profileId,
    displayName:
      asText(source.displayName, 120) ||
      activeProfile?.displayName ||
      previous.displayName,
    provider:
      asText(source.provider, 120) ||
      activeProfile?.provider ||
      previous.provider,
    routingMode:
      routingMode === "APP_ONLY" || routingMode === "ALL_APPS"
        ? routingMode
        : activeProfile?.routingMode || previous.routingMode,
    connectedAt: asText(source.connectedAt, 60) || previous.connectedAt,
    lastError:
      asText(source.lastError ?? source.error, 240) ||
      (state === "ERROR" ? asText(source.message, 240) : ""),
    activeProfile,
  };
}

function normalizeTraffic(
  value: unknown,
  previous: NativeTrafficSnapshot = EMPTY_TRAFFIC,
): NativeTrafficSnapshot {
  const outer = isRecord(value) ? value : {};
  const source = isRecord(outer.traffic) ? outer.traffic : outer;
  const uploadBytes = pickBytes(source, [
    "uploadBytes",
    "uplinkBytes",
    "txBytes",
    "sessionTxBytes",
  ]);
  const downloadBytes = pickBytes(source, [
    "downloadBytes",
    "downlinkBytes",
    "rxBytes",
    "sessionRxBytes",
  ]);
  const explicitSession = pickBytes(source, [
    "sessionBytes",
    "sessionTotalBytes",
    "totalBytes",
  ]);
  const todayBytes = pickBytes(source, ["todayBytes", "dailyBytes"]);
  const todayUploadBytes = pickBytes(source, ["todayTxBytes"]);
  const todayDownloadBytes = pickBytes(source, ["todayRxBytes"]);
  const hasSessionSides = uploadBytes !== null || downloadBytes !== null;
  const hasTodaySides =
    todayUploadBytes !== null || todayDownloadBytes !== null;
  const measurement = isRecord(source.measurement) ? source.measurement : {};
  const measurementMode =
    measurement.mode === "TUN_PAYLOAD_EXACT" ||
    measurement.mode === "RELAY_UID_ESTIMATED"
      ? measurement.mode
      : source.exact === true
        ? "TUN_PAYLOAD_EXACT"
        : source.source === "LOCAL_UID_RELAY_ESTIMATE"
          ? "RELAY_UID_ESTIMATED"
          : "UNAVAILABLE";
  return {
    profileId:
      asText(source.profileId ?? outer.profileId, 100) || previous.profileId,
    uploadBytes: uploadBytes ?? previous.uploadBytes,
    downloadBytes: downloadBytes ?? previous.downloadBytes,
    sessionBytes:
      explicitSession ??
      (hasSessionSides
        ? (uploadBytes ?? 0) + (downloadBytes ?? 0)
        : previous.sessionBytes),
    todayBytes:
      todayBytes ??
      (hasTodaySides
        ? (todayUploadBytes ?? 0) + (todayDownloadBytes ?? 0)
        : previous.todayBytes),
    planBytes:
      pickBytes(source, ["planBytes", "lifetimeBytes"]) ??
      previous.planBytes,
    updatedAt:
      asText(source.updatedAt ?? outer.updatedAt, 60) ||
      new Date().toISOString(),
    exact: source.exact === true,
    source: asText(source.source, 80) || previous.source,
    measurementMode,
    measurementLabel:
      asText(measurement.label, 80) || previous.measurementLabel,
    measurementNote:
      asText(measurement.note, 240) || previous.measurementNote,
    flowNote: asText(measurement.flowNote, 240) || previous.flowNote,
    flowSummary: normalizeFlowSummary(source.flowSummary),
  };
}

export function useNativeProxyBridge(username: string): NativeProxyBridge {
  const portRef = useRef<NativeMessageEndpoint | null>(null);
  const pendingRef = useRef(new Map<string, PendingRequest>());
  const sequenceRef = useRef(0);
  const usernameRef = useRef(username);
  const lastSessionRequestRef = useRef("");
  const [availability, setAvailability] = useState<
    NativeProxyBridge["availability"]
  >("checking");
  const [capabilities, setCapabilities] =
    useState<NativeCapabilities | null>(null);
  const [status, setStatus] = useState<NativeProxyStatus>(EMPTY_STATUS);
  const [traffic, setTraffic] =
    useState<NativeTrafficSnapshot>(EMPTY_TRAFFIC);
  const [lastError, setLastError] = useState("");

  useEffect(() => {
    usernameRef.current = username;
  }, [username]);

  const rejectPending = useCallback((message: string) => {
    for (const pending of pendingRef.current.values()) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error(message));
    }
    pendingRef.current.clear();
  }, []);

  const sendCommand = useCallback(
    <T = unknown>(
      command: string,
      payload: JsonRecord = {},
      timeoutMs = 8_000,
    ): Promise<T> => {
      const port = portRef.current;
      if (!port) {
        return Promise.reject(new Error("安卓本机通道尚未连接"));
      }
      const id = `web-${Date.now()}-${++sequenceRef.current}`;
      return new Promise<T>((resolve, reject) => {
        // Image selection intentionally involves an Android system chooser; it
        // needs more than the short command deadline but no other native action
        // should be allowed to wait indefinitely.
        const maximumTimeout = command === "scan_import_image" ? 120_000 : 30_000;
        const timer = window.setTimeout(() => {
          pendingRef.current.delete(id);
          reject(new Error("本机响应超时，请稍后重试"));
        }, Math.max(800, Math.min(timeoutMs, maximumTimeout)));
        pendingRef.current.set(id, {
          resolve: (value) => resolve(value as T),
          reject,
          timer,
        });
        try {
          port.postMessage(JSON.stringify({ id, command, payload }));
        } catch {
          window.clearTimeout(timer);
          pendingRef.current.delete(id);
          reject(new Error("本机通道已断开"));
        }
      });
    },
    [],
  );

  const refresh = useCallback(
    async (profileId = "") => {
      if (!portRef.current) return;
      const payload = profileId ? { profileId } : {};
      const [nextStatus, nextTraffic] = await Promise.allSettled([
        sendCommand("get_status"),
        sendCommand("get_traffic", payload),
      ]);
      if (nextStatus.status === "fulfilled") {
        setStatus((current) =>
          normalizeNativeProxyStatus(nextStatus.value, current),
        );
      }
      if (nextTraffic.status === "fulfilled") {
        setTraffic((current) => normalizeTraffic(nextTraffic.value, current));
      }
    },
    [sendCommand],
  );

  const prepareLogout = useCallback(async () => {
    if (!portRef.current) return;
    const deadline = 1_500;
    await sendCommand("disconnect", {}, deadline).catch(() => undefined);
    await sendCommand("session_changed", { username: "" }, deadline).catch(
      () => undefined,
    );
    setStatus(EMPTY_STATUS);
    setTraffic(EMPTY_TRAFFIC);
  }, [sendCommand]);

  useEffect(() => {
    const unavailableTimer = window.setTimeout(() => {
      if (!portRef.current) setAvailability("unavailable");
    }, 1_600);

    function handlePortMessage(event: MessageEvent<unknown>) {
      const message = parseRecord(event.data);
      if (!message) return;

      const responseId = asText(message.id, 100);
      if (responseId) {
        const pending = pendingRef.current.get(responseId);
        if (!pending) return;
        window.clearTimeout(pending.timer);
        pendingRef.current.delete(responseId);
        if (message.ok === true) {
          pending.resolve(message.result);
        } else {
          pending.reject(
            new Error(asText(message.error, 240) || "本机操作失败"),
          );
        }
        return;
      }

      if (message.event === "status") {
        setStatus((current) =>
          normalizeNativeProxyStatus(message.payload, current),
        );
      } else if (message.event === "traffic") {
        setTraffic((current) => normalizeTraffic(message.payload, current));
      }
    }

    function attachNativeEndpoint(port: NativeMessageEndpoint) {
      // Android re-offers the origin-bound port after the page has hydrated.  Replacing an older
      // channel is intentional: it fixes the race where onPageFinished happens before React has
      // subscribed, while retaining the same strict origin and trusted-event checks.
      if (portRef.current) {
        portRef.current.close?.();
        portRef.current = null;
        rejectPending("本机通道已刷新，请重试刚才的操作");
      }
      portRef.current = port;
      port.onmessage = handlePortMessage;
      port.onmessageerror = () => {
        port.close?.();
        portRef.current = null;
        rejectPending("本机消息格式不正确，连接已关闭");
        setAvailability("error");
        setLastError("安卓本机通道异常，请重新打开 App");
      };
      port.start?.();
      window.clearTimeout(unavailableTimer);
      setAvailability("ready");
      setLastError("");

      void (async () => {
        try {
          lastSessionRequestRef.current = usernameRef.current;
          await sendCommand("session_changed", {
            username: usernameRef.current,
          });
          const [nextCapabilities, nextStatus, nextTraffic] =
            await Promise.all([
              sendCommand("capabilities"),
              sendCommand("get_status"),
              sendCommand("get_traffic"),
            ]);
          setCapabilities(normalizeCapabilities(nextCapabilities));
          setStatus((current) =>
            normalizeNativeProxyStatus(nextStatus, current),
          );
          setTraffic((current) => normalizeTraffic(nextTraffic, current));
        } catch (error) {
          setLastError(
            error instanceof Error
              ? error.message
              : "节点连接状态暂时无法读取",
          );
        }
      })();
    }

    function acceptNativePort(event: MessageEvent<unknown>) {
      if (!event.isTrusted || event.ports.length !== 1) {
        return;
      }
      if (event.source !== null && event.source !== window) return;
      if (
        event.origin &&
        event.origin !== "null" &&
        event.origin !== window.location.origin
      ) {
        return;
      }
      const hello = parseRecord(event.data);
      if (
        hello?.type !== "tianxia-native-port" ||
        hello.version !== 1
      ) {
        return;
      }
      attachNativeEndpoint(event.ports[0]);
    }

    window.addEventListener("message", acceptNativePort);
    const compatEndpoint = window.TianxiaNative;
    if (compatEndpoint && typeof compatEndpoint.postMessage === "function") {
      attachNativeEndpoint(compatEndpoint);
    }
    return () => {
      window.clearTimeout(unavailableTimer);
      window.removeEventListener("message", acceptNativePort);
      rejectPending("页面已关闭");
      portRef.current?.close?.();
      portRef.current = null;
    };
  }, [rejectPending, sendCommand]);

  useEffect(() => {
    if (!portRef.current || availability !== "ready") return;
    if (lastSessionRequestRef.current === username) return;
    lastSessionRequestRef.current = username;
    void sendCommand("session_changed", { username }).catch((error) => {
      lastSessionRequestRef.current = "";
      setLastError(
        error instanceof Error ? error.message : "本机账号同步失败",
      );
    });
  }, [availability, sendCommand, username]);

  return {
    availability,
    ready: availability === "ready",
    capabilities,
    status,
    traffic,
    lastError,
    sendCommand,
    refresh,
    prepareLogout,
  };
}

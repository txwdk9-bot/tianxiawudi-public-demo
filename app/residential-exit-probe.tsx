"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

export type ResidentialProbeSnapshot = {
  ip?: string;
  locationZh?: string;
  country?: string;
  region?: string;
  city?: string;
  asn?: string;
  asnOwner?: string;
  organization?: string;
  company?: string;
  ownerCompanyRelation?: string;
  purityScore?: number;
  purityLabel?: string;
  riskAvailable?: boolean;
  ipType?: string;
  networkType?: string;
  nativeLabel?: string;
};

type ProbeResult = ResidentialProbeSnapshot;

type ProbeJob = {
  id: string;
  providerId: string;
  mode: "proxy" | "direct";
  status: "pending" | "running" | "succeeded" | "failed";
  result: ProbeResult | null;
  error: string;
  bytesUsed: number;
  completedAt: string | null;
};

function isExpectedJob(value: unknown, providerId: string): value is ProbeJob {
  if (!value || typeof value !== "object") return false;
  const job = value as Partial<ProbeJob>;
  return (
    typeof job.id === "string" &&
    job.providerId === providerId &&
    job.mode === "proxy" &&
    (job.status === "pending" ||
      job.status === "running" ||
      job.status === "succeeded" ||
      job.status === "failed")
  );
}

function locationLabel(result: ProbeResult) {
  if (result.locationZh) return result.locationZh;
  return [result.country, result.region, result.city].filter(Boolean).join(" · ");
}

function formatBytes(value: number) {
  if (value < 1024) return `${Math.max(0, value)} B`;
  return `${(value / 1024).toFixed(1)} KB`;
}

function timeLabel(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export default function ResidentialExitProbe({
  providerId,
  providerName,
  vpsConnected,
  vpsOnline,
  onResult,
}: {
  providerId: string;
  providerName: string;
  vpsConnected: boolean;
  vpsOnline: boolean;
  onResult?: (providerId: string, result: ResidentialProbeSnapshot) => void;
}) {
  const [job, setJob] = useState<ProbeJob | null>(null);
  const [starting, setStarting] = useState(false);
  const [open, setOpen] = useState(false);
  const [localError, setLocalError] = useState("");

  const acceptJob = useCallback(
    (value: unknown) => {
      if (!isExpectedJob(value, providerId)) return false;
      setJob(value);
      return true;
    },
    [providerId],
  );

  const activeJobId =
    job && (job.status === "pending" || job.status === "running")
      ? job.id
      : "";

  useEffect(() => {
    if (!activeJobId) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const response = await fetch(
          `/api/proxy-check?jobId=${encodeURIComponent(activeJobId)}`,
          {
            cache: "no-store",
            credentials: "same-origin",
          },
        );
        if (!response.ok || cancelled) return;
        const payload = (await response.json()) as { job?: unknown };
        if (!cancelled) acceptJob(payload.job);
      } catch {}
    };
    const timer = window.setInterval(() => void poll(), 2000);
    void poll();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [acceptJob, activeJobId]);

  const startProbe = useCallback(async () => {
    if (starting) return;
    setStarting(true);
    setLocalError("");
    setOpen(true);
    try {
      const response = await fetch("/api/proxy-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ target: providerId, mode: "proxy" }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        job?: unknown;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(payload.error || "住宅出口探测未能启动");
      }
      if (!acceptJob(payload.job)) {
        throw new Error("探测任务返回内容不完整");
      }
    } catch (error) {
      setLocalError(
        error instanceof Error ? error.message : "住宅出口探测暂时不可用",
      );
    } finally {
      setStarting(false);
    }
  }, [acceptJob, providerId, starting]);

  useEffect(() => {
    const handleConsoleProbeRequest = (event: Event) => {
      const detail = (event as CustomEvent<{ providerId?: string }>).detail;
      if (detail?.providerId !== providerId || starting || !vpsConnected) return;
      void startProbe();
    };
    window.addEventListener(
      "tianxia-residential-probe-request",
      handleConsoleProbeRequest,
    );
    return () =>
      window.removeEventListener(
        "tianxia-residential-probe-request",
        handleConsoleProbeRequest,
      );
  }, [providerId, startProbe, starting, vpsConnected]);

  const result =
    job?.status === "succeeded" && job.result?.ip ? job.result : null;
  const running =
    starting || job?.status === "pending" || job?.status === "running";
  const owner = result?.asnOwner || result?.organization || "暂无证据";
  const company = result?.company || "暂无证据";
  const relation = result?.ownerCompanyRelation || "证据不足，暂不判断";
  const riskText = useMemo(() => {
    if (!result) return "";
    if (result.riskAvailable === false) return "证据不足";
    if (typeof result.purityScore !== "number") {
      return result.purityLabel || "等待风险数据";
    }
    return `${result.purityScore} · ${result.purityLabel || "综合判断"}`;
  }, [result]);
  const compactPurity = useMemo(() => {
    if (!result) return "待探查";
    if (
      result.riskAvailable === false ||
      typeof result.purityScore !== "number"
    ) {
      return "证据不足";
    }
    if (result.purityScore >= 75) return "较纯净";
    if (result.purityScore >= 55) return "一般";
    return "风险较高";
  }, [result]);

  useEffect(() => {
    if (result) onResult?.(providerId, result);
  }, [onResult, providerId, result]);

  return (
    <section
      className={`residential-exit-probe ${open ? "is-open" : ""}`}
      aria-label={`${providerName} 本次住宅出口小探针`}
    >
      <div className="residential-probe-heading">
        <span className="residential-probe-orb" aria-hidden="true">
          <i />
        </span>
        <div>
          <strong>本次住宅出口</strong>
          <small>
            {running
              ? "VPS 正在低流量探查"
              : result
                ? `${result.ip} · ${timeLabel(job?.completedAt ?? null)}`
                : vpsConnected
                  ? vpsOnline
                    ? "尚未探查 · 单次约数 KB"
                    : "VPS 心跳中断，任务会等待服务器"
                  : "请先绑定 VPS 实时监控"}
          </small>
        </div>
        <button
          type="button"
          onClick={() => {
            if (result && !running) {
              setOpen((value) => !value);
              return;
            }
            void startProbe();
          }}
          disabled={running || !vpsConnected}
          aria-expanded={open}
        >
          {running ? "探查中…" : result ? (open ? "收起" : "查看") : "小探针"}
        </button>
      </div>

      <div className="residential-probe-quality" aria-label="住宅出口质量摘要">
        <span>
          <small>参考分</small>
          <strong>
            {result?.riskAvailable !== false &&
            typeof result?.purityScore === "number"
              ? result.purityScore
              : "—"}
          </strong>
        </span>
        <span>
          <small>纯净 IP</small>
          <strong>{compactPurity}</strong>
          <i>{result ? "基于本次探查证据" : "需要时手动启动小探针"}</i>
        </span>
      </div>

      {open && (
        <div className="residential-probe-body">
          {result ? (
            <>
              <div className="residential-probe-summary">
                <span>
                  <small>地区</small>
                  <strong>{locationLabel(result) || "暂无证据"}</strong>
                </span>
                <span>
                  <small>IP 属性</small>
                  <strong>
                    {result.ipType || result.networkType || "暂未识别"}
                    {result.nativeLabel ? ` · ${result.nativeLabel}` : ""}
                  </strong>
                </span>
                <span>
                  <small>ASN</small>
                  <strong>{result.asn || "暂无证据"}</strong>
                </span>
                <span>
                  <small>纯净度</small>
                  <strong>{riskText}</strong>
                </span>
              </div>
              <div className="residential-probe-ownership">
                <p>
                  <span>ASN 所有者</span>
                  <strong>{owner}</strong>
                </p>
                <p>
                  <span>企业</span>
                  <strong>{company}</strong>
                </p>
                <p>
                  <span>关系判断</span>
                  <strong>{relation}</strong>
                </p>
              </div>
              <footer>
                <span>本次代理流量 {formatBytes(job?.bytesUsed ?? 0)}</span>
                <button type="button" onClick={() => void startProbe()}>
                  重新探查
                </button>
              </footer>
            </>
          ) : (
            <p className="residential-probe-message">
              {localError ||
                job?.error ||
                (running
                  ? "任务已交给 VPS，在后台完成后会自动显示结果。"
                  : "只访问一次本站 IP 回显接口，不下载测速文件，也不消耗手机本地代理流量。")}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

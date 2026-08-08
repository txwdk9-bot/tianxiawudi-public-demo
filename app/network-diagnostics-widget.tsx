"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { IpDetectorTarget } from "./ip-detector-widget";

type DiagnosticStatus = "pending" | "running" | "succeeded" | "failed";
type DiagnosticKind = "speed" | "vps";
type SpeedMode = "quick" | "standard" | "accurate";
type VpsMode = "standard" | "deep";

type LatencyReport = {
  id?: string;
  name?: string;
  latencyMs?: number | null;
  jitterMs?: number | null;
  lossPercent?: number | null;
  successCount?: number;
  attemptCount?: number;
  error?: string;
};

type RouteReport = {
  id?: string;
  name?: string;
  target?: string;
  method?: string;
  durationMs?: number;
  output?: string;
};

type DiagnosticResult = {
  engine?: {
    name?: string;
    speedMethod?: string;
    routeMethod?: string;
    runsOn?: string;
  };
  connection?: {
    targetId?: string;
    mode?: string;
    kind?: string;
    testMode?: string;
  };
  speed?: {
    downloadMbps?: number | null;
    downloadPeakMbps?: number | null;
    uploadMbps?: number | null;
    uploadPeakMbps?: number | null;
    latencyMs?: number | null;
    jitterMs?: number | null;
    httpProbeLossPercent?: number | null;
    downloadSamplesMbps?: number[];
    uploadSamplesMbps?: number[];
    sampleErrors?: string[];
    method?: string;
  };
  latencyTargets?: LatencyReport[];
  system?: {
    system?: string;
    kernel?: string;
    architecture?: string;
    cpuModel?: string;
    cpuCores?: number;
    memoryGb?: number | null;
    diskTotalGb?: number | null;
    diskFreeGb?: number | null;
    virtualization?: string;
    hostname?: string;
  } | null;
  disk?: {
    testSizeMb?: number;
    sequentialWriteMbps?: number | null;
    sequentialReadMbps?: number | null;
    note?: string;
  } | null;
  routes?: RouteReport[];
  limitations?: string[];
  completedAt?: string;
};

type DiagnosticJob = {
  id: string;
  targetId: string;
  connectionMode: "direct" | "proxy";
  kind: DiagnosticKind;
  testMode: string;
  status: DiagnosticStatus;
  progress: number;
  stage: string;
  result: DiagnosticResult | null;
  error: string;
  bytesUsed: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

const SPEED_OPTIONS: Array<{
  value: SpeedMode;
  label: string;
  detail: string;
  traffic: string;
}> = [
  {
    value: "quick",
    label: "快速",
    detail: "1 轮上下行，适合随手检查",
    traffic: "约 5 MB",
  },
  {
    value: "standard",
    label: "标准",
    detail: "多次采样，平衡精度与耗时",
    traffic: "约 40 MB",
  },
  {
    value: "accurate",
    label: "精确",
    detail: "4 轮大文件采样，适合链式测速",
    traffic: "约 160 MB",
  },
];

const VPS_OPTIONS: Array<{
  value: VpsMode;
  label: string;
  detail: string;
  traffic: string;
}> = [
  {
    value: "standard",
    label: "线路体检",
    detail: "实际配置、延迟、上下行和去程路由",
    traffic: "约 40 MB",
  },
  {
    value: "deep",
    label: "深度基准",
    detail: "精确网络采样 + 256 MB 本地磁盘测试",
    traffic: "约 160 MB 网络流量",
  },
];

function formatMbps(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} Mbps`;
}

function formatMs(value: number | null | undefined) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "—";
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ms`;
}

function formatBytes(value: number) {
  if (!value) return "0 MB";
  const megabytes = value / 1024 ** 2;
  if (megabytes >= 1024) return `${(megabytes / 1024).toFixed(2)} GB`;
  return `${megabytes.toFixed(megabytes >= 100 ? 0 : 2)} MB`;
}

function formatTime(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function statusLabel(status: DiagnosticStatus) {
  if (status === "pending") return "排队中";
  if (status === "running") return "后台运行";
  if (status === "succeeded") return "已完成";
  return "失败";
}

export default function NetworkDiagnosticsWidget({
  categoryLabel,
  targets,
  vpsConnected,
  showVpsSuite,
}: {
  categoryLabel: string;
  targets: IpDetectorTarget[];
  vpsConnected: boolean;
  showVpsSuite: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [kind, setKind] = useState<DiagnosticKind>(
    showVpsSuite ? "vps" : "speed",
  );
  const [speedMode, setSpeedMode] = useState<SpeedMode>("quick");
  const [vpsMode, setVpsMode] = useState<VpsMode>("standard");
  const [targetId, setTargetId] = useState(targets[0]?.id ?? "");
  const [jobs, setJobs] = useState<DiagnosticJob[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [cardIndex, setCardIndex] = useState(0);
  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const requestedJobId = useRef<string | null>(null);
  const reportRef = useRef<HTMLDivElement | null>(null);
  const effectiveTargetId = targets.some((target) => target.id === targetId)
    ? targetId
    : targets[0]?.id ?? "";

  const visibleJobs = useMemo(() => {
    const ids = new Set(targets.map((target) => target.id));
    return jobs.filter((job) => ids.has(job.targetId)).slice(0, 8);
  }, [jobs, targets]);

  const effectiveCardIndex =
    visibleJobs.length === 0 ? 0 : Math.min(cardIndex, visibleJobs.length - 1);

  const hasActiveJobs = visibleJobs.some(
    (job) => job.status === "pending" || job.status === "running",
  );

  const loadJobs = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const response = await fetch(
        "/api/network-diagnostics?scope=recent",
        { cache: "no-store" },
      );
      const body = (await response.json().catch(() => null)) as
        | { jobs?: DiagnosticJob[]; error?: string }
        | null;
      if (!response.ok) throw new Error(body?.error || "无法读取诊断任务");
      setJobs(body?.jobs ?? []);
    } catch (error) {
      if (!silent) {
        setMessage(error instanceof Error ? error.message : "读取失败");
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadJobs(true), 0);
    return () => window.clearTimeout(timer);
  }, [loadJobs]);

  useEffect(() => {
    if (!hasActiveJobs) return;
    const timer = window.setInterval(() => void loadJobs(true), 3500);
    return () => window.clearInterval(timer);
  }, [hasActiveJobs, loadJobs]);

  useEffect(() => {
    const id = requestedJobId.current;
    if (!id) return;
    const index = visibleJobs.findIndex((job) => job.id === id);
    const job = index >= 0 ? visibleJobs[index] : null;
    if (!job || job.status === "pending" || job.status === "running") return;
    requestedJobId.current = null;
    setExpanded(true);
    setCardIndex(index);
    setMessage(
      job.status === "succeeded"
        ? "后台任务已完成，已打开最新报告"
        : "后台任务失败，错误详情已保留在报告中",
    );
    window.setTimeout(() => {
      reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }, [visibleJobs]);

  async function start() {
    const target = targets.find((item) => item.id === effectiveTargetId);
    if (!target) {
      setMessage("请先选择可检测的资源");
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const response = await fetch("/api/network-diagnostics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: target.id,
          connectionMode: target.mode,
          kind,
          testMode: kind === "vps" ? vpsMode : speedMode,
        }),
      });
      const body = (await response.json().catch(() => null)) as
        | { job?: DiagnosticJob; error?: string; reused?: boolean }
        | null;
      if (!response.ok || !body?.job) {
        throw new Error(body?.error || "诊断任务创建失败");
      }
      setMessage(
        body.reused
          ? "已有同类后台任务正在运行"
          : "任务已交给 VPS，离开本页也会继续",
      );
      requestedJobId.current = body.job.id;
      await loadJobs(true);
      setCardIndex(0);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "启动失败");
    } finally {
      setLoading(false);
    }
  }

  function moveCard(step: number) {
    if (visibleJobs.length < 2) return;
    setCardIndex(
      () =>
        (effectiveCardIndex + step + visibleJobs.length) % visibleJobs.length,
    );
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    pointerStart.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const start = pointerStart.current;
    pointerStart.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!start) return;
    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    if (Math.abs(x) < 48 || Math.abs(x) <= Math.abs(y) * 1.15) return;
    moveCard(x < 0 ? 1 : -1);
  }

  const selectedOptions = kind === "vps" ? VPS_OPTIONS : SPEED_OPTIONS;
  const selectedMode = kind === "vps" ? vpsMode : speedMode;
  const selectedOption = selectedOptions.find(
    (option) => option.value === selectedMode,
  );
  const selectedTarget = targets.find(
    (target) => target.id === effectiveTargetId,
  );

  return (
    <section
      className={`network-diagnostics glass-card ${
        expanded ? "is-expanded" : ""
      }`}
      aria-labelledby="network-diagnostics-title"
    >
      <button
        className="network-diagnostics-summary"
        type="button"
        onClick={() => setExpanded((current) => !current)}
        aria-expanded={expanded}
      >
        <span className="network-diagnostics-icon" aria-hidden="true">
          ≋
        </span>
        <span>
          <small>BACKGROUND LAB · {categoryLabel}</small>
          <strong id="network-diagnostics-title">
            {showVpsSuite ? "VPS 测速与线路" : "ISP 链式测速"}
          </strong>
          <em>VPS 后台运行 · 切换页面或锁屏不会中断</em>
        </span>
        <b>{hasActiveJobs ? "运行中" : expanded ? "收起" : "打开"}</b>
      </button>

      {expanded && (
        <div className="network-diagnostics-body">
          {showVpsSuite && (
            <div className="diagnostic-kind-switch" role="tablist">
              <button
                type="button"
                className={kind === "speed" ? "is-active" : ""}
                onClick={() => setKind("speed")}
              >
                网络测速
              </button>
              <button
                type="button"
                className={kind === "vps" ? "is-active" : ""}
                onClick={() => setKind("vps")}
              >
                VPS 线路与配置
              </button>
            </div>
          )}

          <div className="diagnostic-target-row">
            <label>
              <span>检测目标</span>
              <select
                value={effectiveTargetId}
                onChange={(event) => setTargetId(event.target.value)}
                disabled={kind === "vps"}
              >
                {targets.map((target) => (
                  <option value={target.id} key={target.id}>
                    {target.label}
                    {target.mode === "proxy" ? " · 代理链路" : " · VPS 直连"}
                  </option>
                ))}
              </select>
            </label>
            <span className="diagnostic-route-badge">
              {selectedTarget?.mode === "proxy"
                ? "VPS → 所选代理 → 测速点"
                : "VPS → 测速点"}
            </span>
          </div>

          <div className="diagnostic-mode-grid">
            {selectedOptions.map((option) => (
              <button
                type="button"
                key={option.value}
                className={
                  selectedMode === option.value ? "is-active" : ""
                }
                onClick={() => {
                  if (kind === "vps") {
                    setVpsMode(option.value as VpsMode);
                  } else {
                    setSpeedMode(option.value as SpeedMode);
                  }
                }}
              >
                <span>
                  <strong>{option.label}</strong>
                  <small>{option.traffic}</small>
                </span>
                <em>{option.detail}</em>
              </button>
            ))}
          </div>

          <div className="diagnostic-start-row">
            <div>
              <strong>{selectedOption?.label}模式</strong>
              <span>
                预计 {selectedOption?.traffic}；只有点击后才会消耗测试流量
              </span>
            </div>
            <button
              type="button"
              onClick={start}
              disabled={!vpsConnected || !selectedTarget || loading}
            >
              {loading ? "处理中…" : kind === "vps" ? "开始后台体检" : "开始后台测速"}
            </button>
          </div>

          {!vpsConnected && (
            <p className="diagnostic-message is-warning">
              请先绑定 VPS 实时监控，后台测速和线路报告才能运行。
            </p>
          )}
          {message && <p className="diagnostic-message">{message}</p>}

          {visibleJobs.length > 0 && (
            <div className="diagnostic-history" ref={reportRef}>
              <header>
                <div>
                  <strong>后台报告</strong>
                  <span>左右滑动查看历史任务</span>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => moveCard(-1)}
                    disabled={visibleJobs.length < 2}
                    aria-label="上一份诊断报告"
                  >
                    ‹
                  </button>
                  <b>
                    {effectiveCardIndex + 1}/{visibleJobs.length}
                  </b>
                  <button
                    type="button"
                    onClick={() => moveCard(1)}
                    disabled={visibleJobs.length < 2}
                    aria-label="下一份诊断报告"
                  >
                    ›
                  </button>
                </div>
              </header>
              <div
                className="diagnostic-card-stage"
                onPointerDown={handlePointerDown}
                onPointerUp={handlePointerUp}
                onPointerCancel={() => {
                  pointerStart.current = null;
                }}
              >
                {visibleJobs.map((job, index) => (
                  <DiagnosticReportCard
                    job={job}
                    key={job.id}
                    active={index === effectiveCardIndex}
                    targetLabel={
                      targets.find((target) => target.id === job.targetId)
                        ?.label ?? job.targetId
                    }
                  />
                ))}
              </div>
            </div>
          )}

          <p className="diagnostic-disclaimer">
            “线路”显示真实去程证据；没有足够证据时不会猜测 CN2、GIA、CMIN2
            等商业线路。速度低于套餐标称值也不会单次判定“虚标”。
          </p>
        </div>
      )}
    </section>
  );
}

function DiagnosticReportCard({
  job,
  active,
  targetLabel,
}: {
  job: DiagnosticJob;
  active: boolean;
  targetLabel: string;
}) {
  const speed = job.result?.speed;
  const system = job.result?.system;
  return (
    <article
      className={`diagnostic-report-card is-${job.status} ${
        active ? "is-active" : ""
      }`}
      aria-hidden={!active}
    >
      <header>
        <div>
          <span>
            {job.kind === "vps" ? "VPS 线路与配置" : "网络测速"} ·{" "}
            {targetLabel}
          </span>
          <strong>{statusLabel(job.status)}</strong>
        </div>
        <time>{formatTime(job.completedAt ?? job.createdAt)}</time>
      </header>

      {(job.status === "pending" || job.status === "running") && (
        <div className="diagnostic-progress">
          <span style={{ width: `${Math.max(3, job.progress)}%` }} />
          <div>
            <strong>{job.stage || "后台任务运行中"}</strong>
            <b>{job.progress}%</b>
          </div>
        </div>
      )}

      {job.status === "failed" && (
        <p className="diagnostic-error">{job.error || "诊断没有完成"}</p>
      )}

      {job.status === "succeeded" && speed && (
        <>
          <div className="diagnostic-score-grid">
            <div>
              <span>下载中位数</span>
              <strong>{formatMbps(speed.downloadMbps)}</strong>
              <small>峰值 {formatMbps(speed.downloadPeakMbps)}</small>
            </div>
            <div>
              <span>上传中位数</span>
              <strong>{formatMbps(speed.uploadMbps)}</strong>
              <small>峰值 {formatMbps(speed.uploadPeakMbps)}</small>
            </div>
            <div>
              <span>空载延迟</span>
              <strong>{formatMs(speed.latencyMs)}</strong>
              <small>抖动 {formatMs(speed.jitterMs)}</small>
            </div>
            <div>
              <span>HTTP 探测失联</span>
              <strong>
                {speed.httpProbeLossPercent === null ||
                speed.httpProbeLossPercent === undefined
                  ? "—"
                  : `${speed.httpProbeLossPercent.toFixed(1)}%`}
              </strong>
              <small>不等同 ICMP 丢包</small>
            </div>
          </div>

          {(job.result?.latencyTargets?.length ?? 0) > 0 && (
            <div className="diagnostic-latency-list">
              {job.result?.latencyTargets?.map((item) => (
                <span key={item.id || item.name}>
                  <strong>{item.name || "目标"}</strong>
                  <b>{formatMs(item.latencyMs)}</b>
                  <small>
                    抖动 {formatMs(item.jitterMs)} · 失联{" "}
                    {item.lossPercent ?? 0}%
                  </small>
                </span>
              ))}
            </div>
          )}

          {system && (
            <dl className="diagnostic-system-grid">
              <div>
                <dt>CPU</dt>
                <dd>
                  {system.cpuCores ?? "—"} 核 · {system.cpuModel || "暂无"}
                </dd>
              </div>
              <div>
                <dt>内存</dt>
                <dd>{system.memoryGb ?? "—"} GB</dd>
              </div>
              <div>
                <dt>硬盘</dt>
                <dd>
                  {system.diskTotalGb ?? "—"} GB · 可用{" "}
                  {system.diskFreeGb ?? "—"} GB
                </dd>
              </div>
              <div>
                <dt>虚拟化</dt>
                <dd>{system.virtualization || "暂无"}</dd>
              </div>
              <div className="is-wide">
                <dt>系统</dt>
                <dd>
                  {system.system || "暂无"} · {system.kernel || "暂无"}
                </dd>
              </div>
            </dl>
          )}

          {job.result?.disk && (
            <div className="diagnostic-disk">
              <span>
                <small>顺序写入</small>
                <strong>
                  {job.result.disk.sequentialWriteMbps ?? "—"} MB/s
                </strong>
              </span>
              <span>
                <small>顺序读取</small>
                <strong>
                  {job.result.disk.sequentialReadMbps ?? "—"} MB/s
                </strong>
              </span>
              <p>{job.result.disk.note}</p>
            </div>
          )}

          {(job.result?.routes?.length ?? 0) > 0 && (
            <div className="diagnostic-routes">
              <strong>去程线路证据</strong>
              {job.result?.routes?.map((route) => (
                <details key={route.id || route.name}>
                  <summary>
                    <span>
                      {route.name || "线路"} · {route.target}
                    </span>
                    <b>{route.method || "未知工具"}</b>
                  </summary>
                  <pre>{route.output || "没有返回路由信息"}</pre>
                </details>
              ))}
            </div>
          )}

          <footer>
            <span>实测流量 {formatBytes(job.bytesUsed)}</span>
            <span>
              {job.connectionMode === "proxy"
                ? "VPS → 代理 → Cloudflare"
                : "VPS → Cloudflare"}
            </span>
          </footer>
        </>
      )}
    </article>
  );
}

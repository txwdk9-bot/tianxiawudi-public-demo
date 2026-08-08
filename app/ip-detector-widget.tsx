"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import IpReportDeck, {
  type DetailedIpResult,
} from "./ip-report-deck";

export type IpDetectorTarget = {
  id: string;
  label: string;
  mode: "proxy" | "direct";
};

type IpResult = DetailedIpResult;

type Profile = {
  providerId: string;
  protocol: string;
  host: string;
  port: number;
  username: string;
  passwordConfigured: boolean;
  sessionNote: string;
};

type SuggestedProfile = {
  protocol: string;
  host: string;
  port: number;
  username?: string;
  sessionNote?: string;
  autoConfigureAvailable?: boolean;
};

type Job = {
  id: string;
  providerId: string;
  mode: string;
  status: "pending" | "running" | "succeeded" | "failed";
  result: IpResult | null;
  error: string;
  bytesUsed: number;
  createdAt: string;
  completedAt: string | null;
};

type JobMap = Record<string, Job>;
type ResultMap = Record<string, IpResult>;

const KNOWN_TARGET_LABELS: Record<string, string> = {
  kookeey: "Kookeey",
  dataimpulse: "DataImpulse",
  isp: "ISP 节点",
  vps: "VPS 出口",
  "current-network": "当前网络",
  "manual-ip": "指定 IP",
};

function measuredSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function formatLogTime(value: string | null) {
  if (!value) return "时间未知";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "时间未知";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export default function IpDetectorWidget({
  categoryLabel,
  currentLabel,
  targets,
  vpsConnected,
  onReportTargetRequest,
  currentOnly = false,
}: {
  categoryLabel: string;
  currentLabel: string;
  targets: IpDetectorTarget[];
  vpsConnected: boolean;
  onReportTargetRequest?: (targetId: string) => void;
  currentOnly?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState("current");
  const [manualIp, setManualIp] = useState("");
  const [jobs, setJobs] = useState<JobMap>({});
  const [recentJobs, setRecentJobs] = useState<Job[]>([]);
  const [results, setResults] = useState<ResultMap>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [completedNotice, setCompletedNotice] = useState<Job | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [suggestedProfile, setSuggestedProfile] =
    useState<SuggestedProfile | null>(null);
  const [autoConfigAvailable, setAutoConfigAvailable] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [protocol, setProtocol] = useState("http");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [sessionNote, setSessionNote] = useState("");
  const refreshSequence = useRef(0);
  const requestedJobIds = useRef(new Set<string>());
  const reportRef = useRef<HTMLDivElement | null>(null);

  const effectiveExpanded = currentOnly || expanded;
  const visibleSelected = currentOnly
    ? "current"
    : selected === "current" || targets.some((target) => target.id === selected)
      ? selected
      : "current";
  const selectedTarget = useMemo(
    () => targets.find((target) => target.id === visibleSelected) ?? null,
    [visibleSelected, targets],
  );
  const selectedRequiresPassword =
    selectedTarget?.id === "dataimpulse" || selectedTarget?.id === "kookeey";
  const profileReady = Boolean(
    profile && (!selectedRequiresPassword || profile.passwordConfigured),
  );
  const targetLabel =
    visibleSelected === "current"
      ? currentLabel
      : (selectedTarget?.label ?? categoryLabel);
  const activeResultKey = currentOnly
    ? "current-network"
    : visibleSelected === "current"
      ? manualIp.trim()
        ? "manual-ip"
        : "current-network"
      : visibleSelected;
  const activeJob = jobs[activeResultKey] ?? null;
  const storedResult =
    activeJob
      ? activeJob.status === "succeeded" && activeJob.result
        ? activeJob.result
        : null
      : (results[activeResultKey] ?? null);
  const result =
    !currentOnly &&
    activeResultKey === "manual-ip" &&
    manualIp.trim() &&
    storedResult?.ip.toLowerCase() !== manualIp.trim().toLowerCase()
      ? null
      : storedResult;
  const activeBackgroundJobs = Object.values(jobs).filter(
    (item) =>
      (item.status === "pending" || item.status === "running") &&
      (!currentOnly || item.providerId === "current-network"),
  );
  const relevantProviderIds = useMemo(
    () =>
      new Set(
        currentOnly
          ? ["current-network"]
          : [
              "current-network",
              "manual-ip",
              ...targets.map((target) => target.id),
            ],
      ),
    [currentOnly, targets],
  );
  const failedJobs = recentJobs.filter(
    (item) =>
      item.status === "failed" && relevantProviderIds.has(item.providerId),
  );
  const failedSources = (result?.sourceReports ?? []).filter(
    (item) => item.status !== "success",
  );

  const targetName = useCallback(
    (providerId: string) =>
      targets.find((target) => target.id === providerId)?.label ??
      KNOWN_TARGET_LABELS[providerId] ??
      providerId,
    [targets],
  );

  const scrollToReport = useCallback(() => {
    window.setTimeout(() => {
      reportRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 80);
  }, []);

  const showCompletedReport = useCallback(
    (job: Job) => {
      if (!job.result) return;
      if (currentOnly && job.providerId !== "current-network") return;
      if (job.providerId === "current-network") {
        setSelected("current");
        setManualIp("");
      } else if (job.providerId === "manual-ip") {
        setSelected("current");
        setManualIp(job.result.ip);
      } else {
        onReportTargetRequest?.(job.providerId);
        setSelected(job.providerId);
      }
      setResults((current) => ({
        ...current,
        [job.providerId]: job.result!,
      }));
      setExpanded(true);
      setCompletedNotice(null);
      setMessage(`${targetName(job.providerId)} 检测完成，已定位到最新报告`);
      scrollToReport();
    },
    [currentOnly, onReportTargetRequest, scrollToReport, targetName],
  );

  const refreshJobs = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    const response = await fetch("/api/proxy-check?scope=recent", {
      cache: "no-store",
      credentials: "same-origin",
    });
    const payload = (await response.json().catch(() => null)) as
      | { jobs?: Job[] }
      | null;
    if (
      sequence !== refreshSequence.current ||
      !response.ok ||
      !payload?.jobs
    ) {
      return;
    }
    setRecentJobs(payload.jobs);
    setJobs((current) => {
      const next = { ...current };
      for (const item of payload.jobs ?? []) {
        if (!next[item.providerId] || next[item.providerId].createdAt <= item.createdAt) {
          next[item.providerId] = item;
        }
      }
      return next;
    });
    setResults((current) => {
      const next = { ...current };
      const acceptedProviders = new Set<string>();
      for (const item of payload.jobs ?? []) {
        if (
          item.status === "succeeded" &&
          item.result &&
          !acceptedProviders.has(item.providerId)
        ) {
          next[item.providerId] = item.result;
          acceptedProviders.add(item.providerId);
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const completed = recentJobs.find(
      (item) =>
        requestedJobIds.current.has(item.id) &&
        (item.status === "succeeded" || item.status === "failed"),
    );
    if (!completed) return;
    requestedJobIds.current.delete(completed.id);
    if (completed.status === "failed") {
      setMessage(
        `${targetName(completed.providerId)} 检测失败，详情已记入错误日志`,
      );
      return;
    }
    setCompletedNotice(completed);
    const targetStillVisible = currentOnly
      ? completed.providerId === "current-network"
      : completed.providerId === activeResultKey ||
        targets.some((target) => target.id === completed.providerId);
    if (targetStillVisible && effectiveExpanded) {
      showCompletedReport(completed);
    }
  }, [
    activeResultKey,
    currentOnly,
    effectiveExpanded,
    recentJobs,
    showCompletedReport,
    targetName,
    targets,
  ]);

  useEffect(() => {
    if (visibleSelected === "current" || selectedTarget?.mode === "direct") {
      return;
    }
    const controller = new AbortController();
    fetch(`/api/proxy-profile?target=${encodeURIComponent(visibleSelected)}`, {
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((value) => {
        const payload = value as {
          profile?: Profile | null;
          suggestedProfile?: SuggestedProfile | null;
        } | null;
        const next = payload?.profile ?? null;
        const suggested = payload?.suggestedProfile ?? null;
        setProfile(next);
        setSuggestedProfile(suggested);
        setAutoConfigAvailable(Boolean(suggested?.autoConfigureAvailable));
        setProtocol(next?.protocol ?? suggested?.protocol ?? "http");
        setHost(next?.host ?? suggested?.host ?? "");
        setPort(
          next?.port
            ? String(next.port)
            : suggested?.port
              ? String(suggested.port)
              : "",
        );
        setUsername(next?.username ?? suggested?.username ?? "");
        setPassword("");
        setSessionNote(next?.sessionNote ?? suggested?.sessionNote ?? "");
      })
      .finally(() => setProfileLoading(false));
    return () => controller.abort();
  }, [visibleSelected, selectedTarget?.mode]);

  useEffect(() => {
    const openDetector = () => setExpanded(true);
    window.addEventListener("tianxia:open-ip-detector", openDetector);
    return () =>
      window.removeEventListener("tianxia:open-ip-detector", openDetector);
  }, []);

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    const schedule = async () => {
      await refreshJobs().catch(() => undefined);
      if (stopped) return;
      timer = window.setTimeout(
        schedule,
        document.visibilityState === "visible"
          ? activeBackgroundJobs.length > 0
            ? 3500
            : 45000
          : activeBackgroundJobs.length > 0
            ? 15000
            : 60000,
      );
    };
    const resume = () => {
      if (document.visibilityState === "visible") {
        refreshJobs().catch(() => undefined);
      }
    };
    schedule();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
    };
  }, [activeBackgroundJobs.length, refreshJobs]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 5500);
    return () => window.clearTimeout(timer);
  }, [message]);

  const jobStatusMessage =
    activeJob?.status === "pending" || activeJob?.status === "running"
      ? `${targetLabel} 检测已在后台运行，可切换页面`
      : activeJob?.status === "failed"
        ? activeJob.error || "检测失败，请检查连接信息"
        : activeJob?.status === "succeeded" && activeJob.result
          ? activeJob.bytesUsed > 0
            ? `检测完成，出口探测计量 ${measuredSize(activeJob.bytesUsed)}`
            : "检测完成，已生成一份综合报告"
          : "";
  const statusMessage = message || jobStatusMessage;

  async function saveProfile() {
    if (!selectedTarget || selectedTarget.mode !== "proxy") return false;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/proxy-profile", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId: selectedTarget.id,
          protocol,
          host,
          port: Number(port),
          username,
          password,
          sessionNote,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { profile?: Profile; error?: string }
        | null;
      if (!response.ok || !payload?.profile) {
        throw new Error(payload?.error || "连接信息保存失败");
      }
      setProfile(payload.profile);
      setPassword("");
      setMessage("连接信息已加密保存");
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "连接信息保存失败");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function autoConfigureProfile() {
    if (!selectedTarget || selectedTarget.mode !== "proxy") return;
    setBusy(true);
    setMessage("正在从服务端安全配置连接…");
    try {
      const response = await fetch("/api/proxy-profile", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "auto_configure",
          providerId: selectedTarget.id,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { profile?: Profile; error?: string }
        | null;
      if (!response.ok || !payload?.profile) {
        throw new Error(payload?.error || "自动配置失败");
      }
      setProfile(payload.profile);
      setProtocol(payload.profile.protocol);
      setHost(payload.profile.host);
      setPort(String(payload.profile.port));
      setUsername(payload.profile.username);
      setPassword("");
      setSessionNote(payload.profile.sessionNote);
      setMessage("代理连接已从服务端加密配置，可直接检测");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "自动配置失败");
    } finally {
      setBusy(false);
    }
  }

  async function runCurrentCheck() {
    const key =
      !currentOnly && manualIp.trim() ? "manual-ip" : "current-network";
    setBusy(true);
    setMessage("正在生成综合报告；切换页面不会丢失结果…");
    setCompletedNotice(null);
    setResults((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setJobs((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    try {
      const requestUrl =
        currentOnly || !manualIp.trim()
          ? "/api/ip-check"
          : `/api/ip-check?ip=${encodeURIComponent(manualIp.trim())}`;
      const response = await fetch(requestUrl, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const payload = (await response.json().catch(() => null)) as
        | { result?: IpResult; job?: Job; error?: string }
        | null;
      if (payload?.job) {
        setJobs((current) => ({ ...current, [key]: payload.job! }));
        setRecentJobs((current) => [
          payload.job!,
          ...current.filter((item) => item.id !== payload.job!.id),
        ]);
      }
      if (!response.ok || !payload?.result) {
        throw new Error(payload?.error || "暂时无法完成检测");
      }
      setResults((current) => ({ ...current, [key]: payload.result! }));
      setMessage("检测完成，已定位到下方最新报告");
      scrollToReport();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "暂时无法完成检测");
    } finally {
      setBusy(false);
    }
  }

  async function runVpsCheck() {
    if (!selectedTarget) return;
    if (!vpsConnected) {
      setMessage("请先在 VPS 页面绑定实时监控");
      return;
    }
    if (selectedTarget.mode === "proxy" && !profile) {
      setMessage("请先填写并保存代理连接信息");
      return;
    }
    if (
      selectedTarget.mode === "proxy" &&
      (selectedTarget.id === "dataimpulse" ||
        selectedTarget.id === "kookeey") &&
      !profile?.passwordConfigured
    ) {
      setMessage("连接密码尚未保存，请先点“一键安全配置”或填写密码后保存");
      return;
    }
    setBusy(true);
    setMessage("任务已交给 VPS 后台，切换页面或锁屏都不会中断");
    setCompletedNotice(null);
    setResults((current) => {
      const next = { ...current };
      delete next[selectedTarget.id];
      return next;
    });
    try {
      const response = await fetch("/api/proxy-check", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: selectedTarget.id,
          mode: selectedTarget.mode,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { job?: Job; error?: string }
        | null;
      if ((!response.ok && response.status !== 202) || !payload?.job) {
        throw new Error(payload?.error || "无法创建检测任务");
      }
      setJobs((current) => ({
        ...current,
        [payload.job!.providerId]: payload.job!,
      }));
      setRecentJobs((current) => [
        payload.job!,
        ...current.filter((item) => item.id !== payload.job!.id),
      ]);
      if (payload.job.status === "succeeded" && payload.job.result) {
        setResults((current) => ({
          ...current,
          [payload.job!.providerId]: payload.job!.result!,
        }));
        showCompletedReport(payload.job);
      } else {
        requestedJobIds.current.add(payload.job.id);
        setMessage("后台检测已开始，可去其他分类继续操作");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "无法创建检测任务");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={`ip-detector glass-panel ${
        effectiveExpanded ? "is-expanded" : ""
      }`}
      id="ip-detector"
      aria-labelledby="ip-detector-title"
    >
      <header className="ip-detector-summary">
        <span className="ip-detector-icon" aria-hidden="true">⌖</span>
        <div>
          <p>
            {currentOnly
              ? "IP INTELLIGENCE · CURRENT EXIT"
              : `IP INTELLIGENCE · ${categoryLabel}`}
          </p>
          <h2 id="ip-detector-title">
            {currentOnly ? "检测出口 IP" : "IP 检测与报告"}
          </h2>
          <small>
            {currentOnly
              ? result
                ? "当前浏览器出口 · 最新报告已生成"
                : "检测当前浏览器出口的地区、ASN 与参考纯净度"
              : expanded && result
                ? `${targetLabel} · 最新报告已生成`
                : "按需展开；收起不常驻 IP，提供 ASN 与参考纯净度"}
          </small>
        </div>
        {effectiveExpanded && result && !completedNotice && (
          <span
            className={`purity-chip ${
              result.riskAvailable !== false && result.purityScore >= 75
                ? "is-clean"
                : "is-warning"
            }`}
          >
            {result.riskAvailable === false
              ? "风险证据不足"
              : `${result.purityScore} · ${result.purityLabel}`}
          </span>
        )}
        {!currentOnly &&
        completedNotice?.status === "succeeded" &&
        completedNotice.result ? (
          <button
            type="button"
            className="completed-report-chip"
            onClick={() => showCompletedReport(completedNotice)}
          >
            查看新报告
          </button>
        ) : activeBackgroundJobs.length > 0 ? (
          <span className="background-job-chip">
            {activeBackgroundJobs.length} 项后台检测
          </span>
        ) : null}
        {!currentOnly && (
          <button
            type="button"
            className="ip-detector-toggle"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            aria-label={expanded ? "收起 IP 检测器" : "展开 IP 检测器"}
          >
            {expanded ? "−" : "+"}
          </button>
        )}
      </header>

      {effectiveExpanded && (
        <div className="ip-detector-body">
          {!currentOnly && (
            <div className="ip-target-tabs" aria-label="选择检测出口">
              <button
                type="button"
                className={visibleSelected === "current" ? "is-active" : ""}
                onClick={() => {
                  setSelected("current");
                  setProfile(null);
                  setProfileLoading(false);
                  setMessage("");
                }}
              >
                {currentLabel}
              </button>
              {targets.map((target) => (
                <button
                  type="button"
                  className={visibleSelected === target.id ? "is-active" : ""}
                  onClick={() => {
                    setSelected(target.id);
                    setProfile(null);
                    setProfileLoading(target.mode === "proxy");
                    setMessage("");
                  }}
                  key={target.id}
                >
                  {target.label}
                </button>
              ))}
            </div>
          )}

          {currentOnly ? (
            <div className="ip-current-controls is-current-only">
              <button type="button" onClick={runCurrentCheck} disabled={busy}>
                <span aria-hidden="true">⌖</span>
                {busy ? "检测中" : "检测当前出口 IP"}
              </button>
            </div>
          ) : visibleSelected === "current" ? (
            <div className="ip-current-controls">
              <label>
                <span>指定 IP（可留空）</span>
                <input
                  value={manualIp}
                  onChange={(event) => setManualIp(event.target.value)}
                  placeholder="留空检测当前手机、Wi-Fi 或 VPN"
                  inputMode="url"
                />
              </label>
              <button type="button" onClick={runCurrentCheck} disabled={busy}>
                <span aria-hidden="true">⌖</span>
                {busy ? "检测中" : "立即检测"}
              </button>
            </div>
          ) : selectedTarget?.mode === "proxy" ? (
            <div className="proxy-profile-form">
              <div className="proxy-profile-heading">
                <div>
                  <strong>{targetLabel}连接信息</strong>
                  <span>
                    {profileLoading
                      ? "正在读取…"
                      : profileReady
                        ? "连接信息已加密保存，可直接检测"
                        : profile
                          ? "连接账号已保存，但密码尚未配置"
                        : suggestedProfile
                          ? "已填入官方公开网关，请补齐或自动保存"
                          : "首次检测需要填写"}
                  </span>
                </div>
                <span className={profileReady ? "is-ready" : ""}>
                  {profileReady ? "已配置" : "待补全"}
                </span>
              </div>
              <div className="proxy-profile-grid">
                <label>
                  <span>协议</span>
                  <select
                    value={protocol}
                    onChange={(event) => setProtocol(event.target.value)}
                  >
                    <option value="http">HTTP</option>
                    <option value="https">HTTPS</option>
                    <option value="socks5h">SOCKS5</option>
                  </select>
                </label>
                <label className="is-wide">
                  <span>网关</span>
                  <input
                    value={host}
                    onChange={(event) => setHost(event.target.value)}
                    placeholder="gate.example.com"
                    autoCapitalize="none"
                  />
                </label>
                <label>
                  <span>端口</span>
                  <input
                    value={port}
                    onChange={(event) => setPort(event.target.value)}
                    placeholder="端口"
                    inputMode="numeric"
                  />
                </label>
                <label className="is-wide">
                  <span>代理用户名</span>
                  <input
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="包含 Session 参数时请完整填写"
                    autoComplete="off"
                  />
                </label>
                <label className="is-wide">
                  <span>代理密码</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={
                      profile?.passwordConfigured
                        ? "已安全保存；不修改请留空"
                        : "填写代理连接密码"
                    }
                    autoComplete="new-password"
                  />
                </label>
                <label className="is-wide">
                  <span>Session 备注</span>
                  <input
                    value={sessionNote}
                    onChange={(event) => setSessionNote(event.target.value)}
                    placeholder="例如固定 5 分钟、美国随机"
                  />
                </label>
              </div>
              <div className="proxy-profile-actions">
                {autoConfigAvailable && (
                  <button
                    type="button"
                    className="is-auto"
                    onClick={autoConfigureProfile}
                    disabled={busy}
                  >
                    一键安全配置
                  </button>
                )}
                <button type="button" onClick={saveProfile} disabled={busy}>
                  保存连接
                </button>
                <button
                  type="button"
                  className="is-primary"
                  onClick={runVpsCheck}
                  disabled={busy || profileLoading}
                >
                  {busy ? "等待 VPS…" : "用 VPS 检测出口"}
                </button>
              </div>
              <p>
                仅出口探测会经过该代理；响应硬限制 64 KB，超过即中止，
                总量保持在 1 MB 以下。ASN 与风险查询走服务器普通流量。
              </p>
            </div>
          ) : (
            <div className="vps-direct-check">
              <div>
                <strong>检测 VPS 公网出口</strong>
                <span>不使用住宅代理或 ISP 流量</span>
              </div>
              <button type="button" onClick={runVpsCheck} disabled={busy}>
                {busy ? "等待 VPS…" : "开始检测"}
              </button>
            </div>
          )}

          {statusMessage && (
            <p className="ip-detector-message" role="status">{statusMessage}</p>
          )}

          {!currentOnly &&
            completedNotice?.status === "succeeded" &&
            completedNotice.result && (
              <button
                type="button"
                className="report-ready-action"
                onClick={() => showCompletedReport(completedNotice)}
              >
                <span aria-hidden="true">✦</span>
                <span>
                  <strong>
                    {targetName(completedNotice.providerId)} 检测完成
                  </strong>
                  <small>点这里打开最新综合报告</small>
                </span>
                <b aria-hidden="true">→</b>
              </button>
            )}

          {result && (
            <div className="ip-report-result" ref={reportRef}>
              <header>
                <span>
                  <strong>{targetLabel}</strong>
                  <small>最新综合报告 · {formatLogTime(result.checkedAt)}</small>
                </span>
                <b>{result.ip}</b>
              </header>
              <IpReportDeck key={result.checkedAt} result={result} />
            </div>
          )}

          <details className="ip-error-log">
            <summary>
              <span>
                <strong>检测错误日志</strong>
                <small>任务失败与无法归类的数据来源</small>
              </span>
              <b>
                {failedJobs.length + failedSources.length > 0
                  ? `${failedJobs.length + failedSources.length} 条`
                  : "无异常"}
              </b>
              <i aria-hidden="true">⌄</i>
            </summary>
            <div className="ip-error-log-body">
              {failedJobs.map((job) => (
                <article key={job.id}>
                  <header>
                    <strong>{targetName(job.providerId)}</strong>
                    <time>{formatLogTime(job.completedAt ?? job.createdAt)}</time>
                  </header>
                  <p>{job.error || "检测任务未能完成"}</p>
                  <small>任务编号 {job.id.slice(-8)}</small>
                </article>
              ))}
              {failedSources.map((source, index) => (
                <article
                  key={`${source.sourceId ?? source.sourceName ?? "source"}-${index}`}
                >
                  <header>
                    <strong>
                      {source.sourceName || source.sourceId || "未分类来源"}
                    </strong>
                    <time>{formatLogTime(source.checkedAt ?? null)}</time>
                  </header>
                  <p>
                    {source.error ||
                      source.summary ||
                      "该来源暂不可用，不影响综合报告中的其他证据。"}
                  </p>
                  <small>
                    {source.status === "failed" ? "本次请求失败" : "尚未配置或无法分类"}
                  </small>
                </article>
              ))}
              {failedJobs.length === 0 && failedSources.length === 0 && (
                <p className="ip-error-log-empty">
                  最近检测没有任务级错误。单个数据来源暂时不可用时，也会记录在这里。
                </p>
              )}
            </div>
          </details>
        </div>
      )}
    </section>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type CountryProbeResult = {
  countryCode: string;
  status: "success" | "failed";
  targetMatched: boolean | null;
  ip: string;
  location: string;
  asn: string;
  asnOwner: string;
  company: string;
  ownerCompanyMatch: boolean | null;
  networkType: string;
  ipType: string;
  nativeLabel: string;
  riskScore: number | null;
  riskLabel: string;
  purityScore: number | null;
  purityLabel: string;
  confidenceScore: number | null;
  bytesUsed: number;
  attempts: number;
  checkedAt: string;
  error: string;
};

type CountryProbeStoredResult = {
  countries: CountryProbeResult[];
  summary: {
    requested: number;
    succeeded: number;
    failed: number;
    targetMatched: number;
    targetMismatch: number;
    lowRisk: number;
    mediumRisk: number;
    highRisk: number;
    totalBytesUsed: number;
    bestCountries: string[];
    headline: string;
  };
  budgetBytes: number;
  completedAt: string;
  budgetExceeded: boolean;
};

type CountryProbeJob = {
  id: string;
  status: "pending" | "running" | "succeeded" | "failed";
  countries: string[];
  result: CountryProbeStoredResult | null;
  error: string;
  bytesUsed: number;
  budgetBytes: number | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

const COUNTRIES = [
  { code: "US", name: "美国", flag: "🇺🇸" },
  { code: "GB", name: "英国", flag: "🇬🇧" },
  { code: "CA", name: "加拿大", flag: "🇨🇦" },
  { code: "DE", name: "德国", flag: "🇩🇪" },
  { code: "FR", name: "法国", flag: "🇫🇷" },
  { code: "NL", name: "荷兰", flag: "🇳🇱" },
  { code: "JP", name: "日本", flag: "🇯🇵" },
  { code: "SG", name: "新加坡", flag: "🇸🇬" },
  { code: "AU", name: "澳大利亚", flag: "🇦🇺" },
  { code: "BR", name: "巴西", flag: "🇧🇷" },
] as const;

function countryMeta(code: string) {
  return (
    COUNTRIES.find((country) => country.code === code) ?? {
      code,
      name: code,
      flag: "🌐",
    }
  );
}

function bytesLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(bytes >= 100 * 1024 ? 0 : 1)} KB`;
}

function riskTone(score: number | null) {
  if (score === null) return "unknown";
  if (score >= 67) return "high";
  if (score >= 34) return "medium";
  return "low";
}

export default function CountryProbeWidget({
  enabled,
  vpsConnected,
}: {
  enabled: boolean;
  vpsConnected: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [selectedCountries, setSelectedCountries] = useState<string[]>(
    COUNTRIES.map((country) => country.code),
  );
  const [job, setJob] = useState<CountryProbeJob | null>(null);
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState("");

  const loadLatest = useCallback(async () => {
    if (!enabled) return;
    const response = await fetch("/api/country-probe", {
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!response.ok) return;
    const payload = (await response.json()) as {
      job?: CountryProbeJob | null;
    };
    setJob(payload.job ?? null);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let timer = 0;
    const poll = async () => {
      await loadLatest().catch(() => undefined);
      if (stopped) return;
      const active = job?.status === "pending" || job?.status === "running";
      timer = window.setTimeout(poll, active ? 4000 : 45_000);
    };
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [enabled, job?.status, loadLatest]);

  const resultCountries = job?.result?.countries ?? [];
  const active = job?.status === "pending" || job?.status === "running";
  const progress = useMemo(() => {
    if (!job) return 0;
    if (job.status === "succeeded" || job.status === "failed") return 100;
    if (job.status === "running") return 42;
    return 16;
  }, [job]);

  async function startProbe() {
    if (selectedCountries.length === 0) {
      setMessage("请至少选择一个国家");
      return;
    }
    if (!vpsConnected) {
      setMessage("请先绑定并启动 VPS 监控代理");
      return;
    }
    setStarting(true);
    setMessage("");
    try {
      const response = await fetch("/api/country-probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          countries: selectedCountries,
          totalBudgetBytes: 512 * 1024,
          concurrency: 1,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        job?: CountryProbeJob;
        error?: string;
      };
      if (!response.ok || !payload.job) {
        throw new Error(payload.error || "体检任务创建失败");
      }
      setJob(payload.job);
      setExpanded(true);
      setMessage(
        payload.job.status === "running"
          ? "十国体检正在 VPS 后台运行"
          : "任务已交给 VPS，离开页面也会继续",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "暂时无法开始体检");
    } finally {
      setStarting(false);
    }
  }

  if (!enabled) return null;

  return (
    <section className="country-probe-widget glass-card">
      <button
        className="country-probe-summary"
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
      >
        <span className="country-probe-icon" aria-hidden="true">
          10
        </span>
        <span className="country-probe-copy">
          <small>DATAIMPULSE · LOW DATA</small>
          <strong>十国出口体检</strong>
          <em>
            {active
              ? "VPS 后台检测中，切换页面不会中断"
              : job?.result?.summary.headline ||
                "一次比较十个国家的出口地区、ASN 与风险"}
          </em>
        </span>
        <span className="country-probe-state">
          <strong>
            {active
              ? `${progress}%`
              : job?.result
                ? `${job.result.summary.succeeded}/${job.result.summary.requested}`
                : "≤ 0.5 MB"}
          </strong>
          <small>
            {active ? "后台运行" : job?.result ? "成功出口" : "总预算"}
          </small>
        </span>
        <i aria-hidden="true">{expanded ? "⌃" : "⌄"}</i>
      </button>

      {expanded && (
        <div className="country-probe-body">
          <div className="country-probe-budget">
            <span>
              <strong>不会切换当前代理</strong>
              <small>
                每个国家使用独立粘性会话，由 VPS 顺序发起轻量出口请求。
              </small>
            </span>
            <span>
              <strong>
                {bytesLabel(job?.bytesUsed ?? 0)}
                {" / "}
                {bytesLabel(job?.budgetBytes ?? 512 * 1024)}
              </strong>
              <small>任务流量</small>
            </span>
          </div>

          {!active && (
            <div className="country-selector">
              {COUNTRIES.map((country) => {
                const selected = selectedCountries.includes(country.code);
                return (
                  <button
                    type="button"
                    className={selected ? "is-selected" : ""}
                    aria-pressed={selected}
                    onClick={() =>
                      setSelectedCountries((current) =>
                        selected
                          ? current.filter((code) => code !== country.code)
                          : current.length < 10
                            ? [...current, country.code]
                            : current,
                      )
                    }
                    key={country.code}
                  >
                    <span aria-hidden="true">{country.flag}</span>
                    <strong>{country.name}</strong>
                    <small>{country.code}</small>
                  </button>
                );
              })}
            </div>
          )}

          {active && (
            <div className="country-probe-progress" role="status">
              <span style={{ width: `${progress}%` }} />
              <p>
                {job?.status === "pending"
                  ? "等待 VPS 领取任务…"
                  : "正在逐个建立国家出口并读取极小的 IP 回显…"}
              </p>
            </div>
          )}

          {job?.result && resultCountries.length > 0 && (
            <>
              <div className="country-probe-result-summary">
                <article>
                  <span>成功</span>
                  <strong>{job.result.summary.succeeded}</strong>
                </article>
                <article>
                  <span>地区匹配</span>
                  <strong>{job.result.summary.targetMatched}</strong>
                </article>
                <article>
                  <span>低风险</span>
                  <strong>{job.result.summary.lowRisk}</strong>
                </article>
                <article>
                  <span>失败</span>
                  <strong>{job.result.summary.failed}</strong>
                </article>
              </div>

              <div
                className="country-report-deck"
                aria-label="十国出口报告，横向滑动查看"
              >
                {resultCountries.map((result) => {
                  const country = countryMeta(result.countryCode);
                  return (
                    <article
                      className={`country-report-card is-${result.status}`}
                      key={result.countryCode}
                    >
                      <header>
                        <span aria-hidden="true">{country.flag}</span>
                        <div>
                          <strong>{country.name}</strong>
                          <small>
                            {result.status === "success"
                              ? result.targetMatched === false
                                ? "出口地区不匹配"
                                : "出口已完成"
                              : "检测失败"}
                          </small>
                        </div>
                        <b
                          className={`is-${riskTone(result.riskScore)}`}
                        >
                          {result.riskScore === null
                            ? "暂无"
                            : `${result.riskScore} · ${result.riskLabel}`}
                        </b>
                      </header>
                      {result.status === "success" ? (
                        <dl>
                          <div>
                            <dt>出口 IP</dt>
                            <dd>{result.ip || "暂无"}</dd>
                          </div>
                          <div>
                            <dt>位置</dt>
                            <dd>{result.location || "暂无"}</dd>
                          </div>
                          <div>
                            <dt>ASN</dt>
                            <dd>{result.asn || "暂无"}</dd>
                          </div>
                          <div>
                            <dt>ASN 所有者</dt>
                            <dd>{result.asnOwner || "暂无"}</dd>
                          </div>
                          <div>
                            <dt>企业</dt>
                            <dd>{result.company || "暂无"}</dd>
                          </div>
                          <div>
                            <dt>IP 类型</dt>
                            <dd>
                              {result.ipType ||
                                result.networkType ||
                                "证据不足"}
                            </dd>
                          </div>
                          <div>
                            <dt>原生属性</dt>
                            <dd>{result.nativeLabel || "证据不足"}</dd>
                          </div>
                          <div>
                            <dt>纯净度</dt>
                            <dd>
                              {result.purityScore === null
                                ? "暂无"
                                : `${result.purityScore} · ${result.purityLabel}`}
                            </dd>
                          </div>
                        </dl>
                      ) : (
                        <p className="country-report-error">
                          {result.error || "该国家本次没有返回有效出口"}
                        </p>
                      )}
                      <footer>
                        <span>{bytesLabel(result.bytesUsed)}</span>
                        <span>
                          置信度{" "}
                          {result.confidenceScore === null
                            ? "暂无"
                            : `${result.confidenceScore}%`}
                        </span>
                      </footer>
                    </article>
                  );
                })}
              </div>
            </>
          )}

          <div className="country-probe-actions">
            <button
              type="button"
              onClick={() => void startProbe()}
              disabled={starting || active || selectedCountries.length === 0}
            >
              {starting
                ? "正在创建…"
                : active
                  ? "体检正在后台运行"
                  : job?.result
                    ? "重新体检"
                    : "开始十国体检"}
            </button>
            <span>
              单次默认最多 512 KB，达到预算即停止；失败国家不阻塞其他国家。
            </span>
          </div>
          {(message || job?.error) && (
            <p className="country-probe-message" role="status">
              {message || job?.error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

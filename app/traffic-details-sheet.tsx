"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type ProviderTrafficLine = {
  id: string;
  name: string;
  usedGb: number;
  detectedGb: number;
  status: "live" | "snapshot" | "error";
};

type ResidentialTrafficDetails = {
  totalGb: number;
  updatedAt: string;
  hourlyBars: number[];
  daily: Array<{ date: string; usedGb: number }>;
  providers: ProviderTrafficLine[];
};

type VpsTrafficDetails = {
  connected: boolean;
  online: boolean;
  lastSeenAt: string | null;
  todayGb: number;
  todayRxGb: number;
  todayTxGb: number;
  planGb: number | null;
  hourlyBars: number[];
  daily: Array<{ date: string; usedGb: number }>;
  latest: {
    cpuPercent: number;
    memoryPercent: number;
    diskPercent: number;
    uptimeSeconds: number;
    recordedAt: string;
  } | null;
};

type BillingEntry = {
  id: string;
  resourceId: string;
  category: "residential" | "isp" | "vps" | "vpn" | "subscription";
  provider: string;
  productName: string;
  amountMinor: number;
  currency: string;
  trafficMb: number | null;
  billingCycle: string;
  purchasedAt: string;
};

export type TrafficDetailsKind = "residential" | "vps";

const FALLBACK_RATES: Record<
  string,
  { amountPerGb: number; currency: string; source: string }
> = {
  kookeey: {
    amountPerGb: 38,
    currency: "CNY",
    source: "当前 1 GB 套餐参考单价",
  },
  dataimpulse: {
    amountPerGb: 1,
    currency: "USD",
    source: "当前套餐参考单价",
  },
};

function formatTraffic(value: number) {
  const safe = Math.max(0, value);
  if (safe < 0.01) return `${(safe * 1024).toFixed(2)} MB`;
  return `${safe.toFixed(safe >= 10 ? 1 : 3)} GB`;
}

function formatTrafficCompact(value: number) {
  const safe = Math.max(0, value);
  if (safe < 0.001) return "0";
  if (safe < 0.01) {
    const megabytes = safe * 1024;
    return `${megabytes.toFixed(megabytes >= 10 ? 0 : 1)}M`;
  }
  return `${safe.toFixed(safe >= 10 ? 0 : 2)}G`;
}

function formatMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("zh-CN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function formatDateTime(value: string | null) {
  if (!value) return "尚未收到";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatDay(value: string | null) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return "今天";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date);
}

function formatUptime(seconds: number) {
  const days = Math.floor(Math.max(0, seconds) / 86_400);
  const hours = Math.floor((Math.max(0, seconds) % 86_400) / 3_600);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  return `${hours} 小时`;
}

function matchingBillingEntry(
  entries: BillingEntry[],
  provider: ProviderTrafficLine,
) {
  const providerName = provider.name.toLowerCase();
  return entries.find((entry) => {
    if (
      entry.category !== "residential" ||
      !entry.trafficMb ||
      entry.trafficMb <= 0
    ) {
      return false;
    }
    const searchable =
      `${entry.resourceId} ${entry.provider} ${entry.productName}`.toLowerCase();
    return searchable.includes(provider.id) || searchable.includes(providerName);
  });
}

function unitRate(entry: BillingEntry | undefined) {
  if (!entry?.trafficMb || entry.trafficMb <= 0) return null;
  return {
    amountPerGb: entry.amountMinor / 100 / (entry.trafficMb / 1024),
    currency: entry.currency,
    source: "账单中心记录的套餐均价",
  };
}

export default function TrafficDetailsSheet({
  kind,
  residential,
  vps,
  onClose,
  onOpenBilling,
}: {
  kind: TrafficDetailsKind | null;
  residential: ResidentialTrafficDetails;
  vps: VpsTrafficDetails;
  onClose: () => void;
  onOpenBilling: () => void;
}) {
  const [billingEntries, setBillingEntries] = useState<BillingEntry[]>([]);
  const [billingReady, setBillingReady] = useState(false);
  const [billingError, setBillingError] = useState(false);
  const [timelineCursor, setTimelineCursor] = useState<number | null>(null);
  const billingRequestVersion = useRef(0);

  useEffect(() => {
    if (!kind) return;
    const controller = new AbortController();
    const version = ++billingRequestVersion.current;
    window.queueMicrotask(() => {
      if (version !== billingRequestVersion.current) return;
      setBillingReady(false);
      setBillingError(false);
    });
    void (async () => {
      try {
        const response = await fetch("/api/billing", {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("billing");
        const result = (await response.json()) as {
          entries?: BillingEntry[];
        };
        if (
          controller.signal.aborted ||
          version !== billingRequestVersion.current
        ) {
          return;
        }
        setBillingEntries(result.entries ?? []);
      } catch {
        if (
          controller.signal.aborted ||
          version !== billingRequestVersion.current
        ) {
          return;
        }
        setBillingEntries([]);
        setBillingError(true);
      } finally {
        if (
          !controller.signal.aborted &&
          version === billingRequestVersion.current
        ) {
          setBillingReady(true);
        }
      }
    })();
    return () => controller.abort();
  }, [kind]);

  useEffect(() => {
    if (!kind) return;
    window.queueMicrotask(() => {
      setTimelineCursor(null);
    });
  }, [kind]);

  const vpsPlanEntry = useMemo(
    () =>
      billingEntries.find(
        (entry) =>
          entry.category === "vps" &&
          entry.trafficMb !== null &&
          entry.trafficMb > 0,
      ),
    [billingEntries],
  );

  const topUsage = useMemo(() => {
    if (kind === "vps") {
      return [
        { label: "服务器下载 RX", value: vps.todayRxGb, note: "网卡接收流量" },
        { label: "服务器上传 TX", value: vps.todayTxGb, note: "网卡发送流量" },
      ]
        .filter((item) => item.value > 0)
        .sort((left, right) => right.value - left.value)
        .slice(0, 3);
    }

    return residential.providers
      .flatMap((provider) => {
        const unclassified = Math.max(0, provider.usedGb - provider.detectedGb);
        return [
          {
            label: `${provider.name} · 其他增量`,
            value: unclassified,
            note: "服务商未提供网站明细",
          },
          {
            label: `${provider.name} · 应用内检测`,
            value: provider.detectedGb,
            note: "IP 检测与测速",
          },
        ];
      })
      .filter((item) => item.value > 0)
      .sort((left, right) => right.value - left.value)
      .slice(0, 3);
  }, [kind, residential.providers, vps.todayRxGb, vps.todayTxGb]);

  const totalForRanking = Math.max(
    0.000001,
    topUsage.reduce((total, item) => total + item.value, 0),
  );
  const hourlyBars = kind === "residential" ? residential.hourlyBars : vps.hourlyBars;
  const dailySeries = kind === "residential" ? residential.daily : vps.daily;
  const dailyMax = Math.max(...dailySeries.map((item) => item.usedGb), 0.000001);
  const dailyTotal = dailySeries.reduce((total, item) => total + item.usedGb, 0);
  const dailyPeak = dailySeries.reduce(
    (peak, item) => (item.usedGb > peak.usedGb ? item : peak),
    dailySeries[0] ?? { date: "—", usedGb: 0 },
  );
  const peakIndex = hourlyBars.reduce(
    (best, value, index, values) => (value > (values[best] ?? 0) ? index : best),
    0,
  );
  const peakLabel =
    (hourlyBars[peakIndex] ?? 0) > 0
      ? `${String(peakIndex * 2).padStart(2, "0")}:00–${String(
          peakIndex * 2 + 2,
        ).padStart(2, "0")}:00`
      : "暂无峰值";

  if (!kind) return null;

  return (
      <section
        className={`traffic-details-inline ${kind}`}
        data-card-effect={kind === "residential" ? "nebula" : "meteor"}
        id={`traffic-details-${kind}`}
        role="region"
        aria-labelledby="traffic-details-title"
      >
        <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
        <header className="traffic-details-header">
          <div>
            <p>{kind === "residential" ? "RESIDENTIAL TRAFFIC" : "VPS TRAFFIC"}</p>
            <h2 id="traffic-details-title">
              {kind === "residential" ? "住宅代理流量详情" : "VPS 流量与状态"}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="收起流量详情"
          >
            ×
          </button>
        </header>

        <article className="traffic-detail-hero">
          <header>
            <span>{formatDay(kind === "residential" ? residential.updatedAt : vps.lastSeenAt)}</span>
            <small>今日总览</small>
          </header>
          <div className="traffic-detail-amount">
            <strong>{formatTraffic(kind === "residential" ? residential.totalGb : vps.todayGb)}</strong>
            <p>{kind === "residential" ? "轮换住宅今日增量" : "VPS 网卡今日增量"}</p>
          </div>
          <div className="traffic-detail-metrics">
            <span><small>峰值时段</small><strong>{peakLabel}</strong></span>
            <span><small>最近同步</small><strong>{formatDateTime(kind === "residential" ? residential.updatedAt : vps.lastSeenAt)}</strong></span>
          </div>
          <div className="traffic-mini-timeline" aria-label="今日两小时流量分布，可点按查看时段">
            {hourlyBars.map((value, index) => {
              const max = Math.max(...hourlyBars, 0.000001);
              return (
                <button
                  type="button"
                  className={timelineCursor === index ? "is-selected" : ""}
                  key={index}
                  style={{ height: `${Math.max(7, (value / max) * 100)}%` }}
                  title={`${String(index * 2).padStart(2, "0")}:00 ${formatTraffic(value)}`}
                  aria-label={`${String(index * 2).padStart(2, "0")}:00 到 ${String(index * 2 + 2).padStart(2, "0")}:00，${formatTraffic(value)}`}
                  aria-pressed={timelineCursor === index}
                  onClick={() => {
                    setTimelineCursor(index);
                    try { navigator.vibrate?.(4); } catch {}
                  }}
                />
              );
            })}
          </div>
          {timelineCursor !== null && (
            <div className="traffic-detail-selection" role="status">
              <span><small>选中时段</small><strong>{String(timelineCursor * 2).padStart(2, "0")}:00–{String(timelineCursor * 2 + 2).padStart(2, "0")}:00</strong></span>
              <span><small>该时段</small><strong>{formatTraffic(hourlyBars[timelineCursor] ?? 0)}</strong></span>
              <span><small>今日合计</small><strong>{formatTraffic(kind === "residential" ? residential.totalGb : vps.todayGb)}</strong></span>
            </div>
          )}
        </article>

        <section className="traffic-detail-surface traffic-period-surface">
          <header>
            <span>近 7 天用量</span>
            <small>每天自动归档</small>
          </header>
          <div className="traffic-period-columns" aria-label="最近七天每日流量柱形统计">
            {dailySeries.map((item) => (
              <span key={item.date}>
                <i style={{ height: `${Math.max(7, (item.usedGb / dailyMax) * 100)}%` }} />
                <small>{item.date.slice(5).replace("-", "/")}</small>
                <strong title={formatTraffic(item.usedGb)}>{formatTrafficCompact(item.usedGb)}</strong>
              </span>
            ))}
          </div>
          <footer className="traffic-period-footer">
            <span>7 天合计<strong>{formatTraffic(dailyTotal)}</strong></span>
            <span>最高一天<strong>{dailyPeak.date.slice(5).replace("-", "/")} · {formatTraffic(dailyPeak.usedGb)}</strong></span>
          </footer>
          <p className="traffic-ranking-boundary">今天、昨天和更早记录都留在这里；缺少采样的日期显示为 0。</p>
        </section>

        <section className="traffic-detail-surface traffic-ranking-surface">
          <header>
            <span>主要消耗与费用</span>
            <small>前 {Math.min(3, topUsage.length)} 项</small>
          </header>
          {topUsage.length > 0 ? (
            <div className="traffic-ranking-list">
              {topUsage.map((item, index) => (
                <span key={item.label}>
                  <b>{index + 1}</b>
                  <i>
                    <strong>{item.label}</strong>
                    <small>{item.note}</small>
                    <em style={{ width: `${Math.max(4, (item.value / totalForRanking) * 100)}%` }} />
                  </i>
                  <strong>{formatTraffic(item.value)}</strong>
                </span>
              ))}
            </div>
          ) : (
            <div className="traffic-ranking-empty">
              <strong>今天暂无可统计增量</strong>
              <small>有新流量后会自动列出消耗最高的前三项</small>
            </div>
          )}
          {kind === "residential" ? (
            <div className="traffic-cost-strip">
              {residential.providers.map((provider) => {
                const bill = matchingBillingEntry(billingEntries, provider);
                const rate = unitRate(bill) ?? FALLBACK_RATES[provider.id];
                return <span key={provider.id}><small>{provider.name}</small><strong>{rate ? `约 ${formatMoney(provider.usedGb * rate.amountPerGb, rate.currency)}` : "待填写单价"}</strong></span>;
              })}
            </div>
          ) : (
            <div className="traffic-cost-strip">
              <span><small>监控状态</small><strong>{vps.online ? "在线" : vps.connected ? "上报中断" : "未绑定"}</strong></span>
              <span><small>运行时长</small><strong>{vps.latest ? formatUptime(vps.latest.uptimeSeconds) : "暂无"}</strong></span>
            </div>
          )}
          <button className="traffic-card-billing-link" type="button" onClick={onOpenBilling}>查看账单与成本 <span aria-hidden="true">›</span></button>
        </section>

        <details className="traffic-detail-disclosure">
          <summary>
            <span>
              <strong>
                {kind === "residential" ? "点击查看完整统计" : "点击查看完整监控"}
              </strong>
              <small>
                {kind === "residential"
                  ? `${residential.providers.length} 个服务商 · 费用估算与统计边界`
                  : "RX、TX、套餐参考与运行状态"}
              </small>
            </span>
            <i aria-hidden="true">⌄</i>
          </summary>
          <div className="traffic-details-expanded-body">
          {kind === "residential" ? (
            <>
            <section className="traffic-sheet-section">
              <header>
                <strong>按服务商</strong>
                <small>点击流量卡即可再次查看</small>
              </header>
              <div className="traffic-sheet-list">
                {residential.providers.map((provider) => {
                  const bill = matchingBillingEntry(billingEntries, provider);
                  const rate = unitRate(bill) ?? FALLBACK_RATES[provider.id];
                  const unclassified = Math.max(
                    0,
                    provider.usedGb - provider.detectedGb,
                  );
                  return (
                    <article key={provider.id}>
                      <div>
                        <span>
                          <i className={`traffic-source-dot ${provider.status}`} />
                          {provider.name}
                        </span>
                        <strong>{formatTraffic(provider.usedGb)}</strong>
                      </div>
                      <dl>
                        <div>
                          <dt>应用内可识别</dt>
                          <dd>{formatTraffic(provider.detectedGb)}</dd>
                        </div>
                        <div>
                          <dt>供应商其余增量</dt>
                          <dd>{formatTraffic(unclassified)}</dd>
                        </div>
                        <div>
                          <dt>约合金额</dt>
                          <dd>
                            {rate
                              ? `约 ${formatMoney(
                                  provider.usedGb * rate.amountPerGb,
                                  rate.currency,
                                )}`
                              : "暂无单价"}
                          </dd>
                        </div>
                      </dl>
                      <small>
                        {rate
                          ? `${rate.source}估算，不等于最终账单${
                              billingError ? "；账单同步暂时不可用" : ""
                            }`
                          : "在账单中心填写套餐金额和流量后可以估算"}
                      </small>
                    </article>
                  );
                })}
              </div>
            </section>

            <aside className="traffic-evidence-note">
              <strong>数据边界</strong>
              <p>
                总量来自服务商 API；“应用内可识别”只统计本应用发起的检测任务。
                其他差值无法还原到具体网站，不能当作逐应用精确账本。
              </p>
            </aside>
          </>
        ) : (
          <>
            <section className="traffic-direction-grid">
              <article>
                <span>下载 RX</span>
                <strong>{formatTraffic(vps.todayRxGb)}</strong>
              </article>
              <article>
                <span>上传 TX</span>
                <strong>{formatTraffic(vps.todayTxGb)}</strong>
              </article>
              <article>
                <span>套餐参考</span>
                <strong>{vps.planGb ? `${vps.planGb} GB` : "未设置"}</strong>
              </article>
              <article>
                <span>
                  {vpsPlanEntry?.billingCycle === "usage"
                    ? "预计按量费用"
                    : "每 GB 等效摊销"}
                </span>
                <strong>
                  {vpsPlanEntry?.trafficMb
                    ? `约 ${formatMoney(
                        vps.todayGb *
                          (vpsPlanEntry.amountMinor /
                            100 /
                            (vpsPlanEntry.trafficMb / 1024)),
                        vpsPlanEntry.currency,
                      )}`
                    : billingReady
                      ? "待填写账单"
                      : "读取中…"}
                </strong>
                <small>
                  {vpsPlanEntry
                    ? vpsPlanEntry.billingCycle === "usage"
                      ? "按账单中心记录的按量单价估算"
                      : "固定月租按套餐流量均摊，不是今日新增扣费"
                    : billingError
                      ? "账单暂时无法读取"
                      : "填写套餐金额与流量后显示"}
                </small>
              </article>
            </section>

            {vps.latest && (
              <section className="traffic-sheet-section">
                <header>
                  <strong>最近一次系统采样</strong>
                  <small>{formatDateTime(vps.latest.recordedAt)}</small>
                </header>
                <div className="traffic-vps-metrics">
                  <span>
                    CPU<strong>{vps.latest.cpuPercent.toFixed(1)}%</strong>
                  </span>
                  <span>
                    内存<strong>{vps.latest.memoryPercent.toFixed(1)}%</strong>
                  </span>
                  <span>
                    磁盘<strong>{vps.latest.diskPercent.toFixed(1)}%</strong>
                  </span>
                  <span>
                    运行时长<strong>{formatUptime(vps.latest.uptimeSeconds)}</strong>
                  </span>
                </div>
              </section>
            )}

            <aside className="traffic-evidence-note">
              <strong>数据边界</strong>
              <p>
                “在线”只表示监控代理近期成功上报，不等于 SSH、代理端口或业务进程全部正常。
                流量来自服务器网卡计数，也不等于服务商最终账单。
              </p>
            </aside>
          </>
        )}

            <button
              className="traffic-open-billing"
              type="button"
              onClick={onOpenBilling}
            >
              打开账单与成本中心
            </button>
          </div>
        </details>
      </section>
  );
}

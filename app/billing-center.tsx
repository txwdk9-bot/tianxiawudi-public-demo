"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type BillingCategory =
  | "residential"
  | "isp"
  | "vps"
  | "vpn"
  | "subscription";

type BillingEntry = {
  id: string;
  resourceId: string;
  category: BillingCategory;
  provider: string;
  productName: string;
  amountMinor: number;
  currency: string;
  trafficMb: number | null;
  billingCycle: string;
  paymentMethod: string;
  purchasedAt: string;
  startsAt: string | null;
  expiresAt: string | null;
  autoRenew: boolean;
  note: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type BillingDraft = {
  id: string;
  resourceId: string;
  category: BillingCategory;
  provider: string;
  productName: string;
  amount: string;
  currency: string;
  trafficGb: string;
  billingCycle: string;
  paymentMethod: string;
  purchasedAt: string;
  startsAt: string;
  expiresAt: string;
  autoRenew: boolean;
  note: string;
};

const CATEGORY_LABELS: Record<BillingCategory, string> = {
  residential: "住宅代理",
  isp: "ISP",
  vps: "VPS",
  vpn: "VPN",
  subscription: "长期订阅",
};

const CYCLE_LABELS: Record<string, string> = {
  one_time: "一次性",
  monthly: "每月",
  quarterly: "每季度",
  semiannual: "每半年",
  yearly: "每年",
  long_term: "长期",
  usage: "按量",
};

function todayInput() {
  const date = new Date();
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function emptyDraft(category: BillingCategory = "residential"): BillingDraft {
  return {
    id: "",
    resourceId: "",
    category,
    provider: "",
    productName: "",
    amount: "",
    currency: "USD",
    trafficGb: "",
    billingCycle: "one_time",
    paymentMethod: "",
    purchasedAt: todayInput(),
    startsAt: "",
    expiresAt: "",
    autoRenew: false,
    note: "",
  };
}

function inputDate(value: string | null) {
  return value ? value.slice(0, 10) : "";
}

function draftFromEntry(entry: BillingEntry): BillingDraft {
  return {
    id: entry.id,
    resourceId: entry.resourceId,
    category: entry.category,
    provider: entry.provider,
    productName: entry.productName,
    amount: (entry.amountMinor / 100).toFixed(2),
    currency: entry.currency,
    trafficGb:
      entry.trafficMb === null
        ? ""
        : (entry.trafficMb / 1024).toFixed(
            entry.trafficMb % 1024 === 0 ? 0 : 2,
          ),
    billingCycle: entry.billingCycle,
    paymentMethod: entry.paymentMethod,
    purchasedAt: inputDate(entry.purchasedAt),
    startsAt: inputDate(entry.startsAt),
    expiresAt: inputDate(entry.expiresAt),
    autoRenew: entry.autoRenew,
    note: entry.note,
  };
}

function formatMoney(amountMinor: number, currency: string) {
  try {
    return new Intl.NumberFormat("zh-CN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amountMinor / 100);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}

function formatDate(value: string | null) {
  if (!value) return "长期 / 未填写";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(value));
}

function axisDate(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return { year: "—", day: "—" };
  return {
    year: String(parsed.getFullYear()),
    day: `${String(parsed.getMonth() + 1).padStart(2, "0")}.${String(parsed.getDate()).padStart(2, "0")}`,
  };
}

function expiryState(value: string | null) {
  if (!value) return { label: "长期", tone: "long-term", days: null };
  const milliseconds = new Date(value).getTime() - Date.now();
  const days = Math.ceil(milliseconds / 86_400_000);
  if (days < 0) return { label: "已到期", tone: "expired", days };
  if (days <= 7) return { label: `${days} 天到期`, tone: "urgent", days };
  if (days <= 30) return { label: `${days} 天到期`, tone: "soon", days };
  return { label: `${days} 天`, tone: "normal", days };
}

function costPerGb(entry: BillingEntry) {
  if (!entry.trafficMb || entry.trafficMb <= 0) return null;
  return entry.amountMinor / 100 / (entry.trafficMb / 1024);
}

function payloadFromDraft(draft: BillingDraft) {
  const amount = Number.parseFloat(draft.amount);
  const trafficGb = draft.trafficGb
    ? Number.parseFloat(draft.trafficGb)
    : null;
  if (
    !draft.productName.trim() ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    (trafficGb !== null && (!Number.isFinite(trafficGb) || trafficGb <= 0))
  ) {
    return null;
  }
  return {
    id: draft.id || undefined,
    resourceId: draft.resourceId,
    category: draft.category,
    provider: draft.provider,
    productName: draft.productName,
    amountMinor: Math.round(amount * 100),
    currency: draft.currency,
    trafficMb: trafficGb === null ? null : Math.round(trafficGb * 1024),
    billingCycle: draft.billingCycle,
    paymentMethod: draft.paymentMethod,
    purchasedAt: draft.purchasedAt,
    startsAt: draft.startsAt || null,
    expiresAt: draft.expiresAt || null,
    autoRenew: draft.autoRenew,
    note: draft.note,
  };
}

export default function BillingCenter({
  open,
  embedded = false,
  initialCategory = "residential",
  onClose,
}: {
  open: boolean;
  embedded?: boolean;
  initialCategory?: BillingCategory;
  onClose: () => void;
}) {
  const [entries, setEntries] = useState<BillingEntry[]>([]);
  const [draft, setDraft] = useState<BillingDraft>(() =>
    emptyDraft(initialCategory),
  );
  const [editing, setEditing] = useState(false);
  const [viewing, setViewing] = useState<BillingEntry | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const loadEntries = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/billing", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("load");
      const result = (await response.json()) as { entries?: BillingEntry[] };
      setEntries(result.entries ?? []);
    } catch {
      setMessage("账单暂时无法同步，请稍后再试");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    window.queueMicrotask(() => {
      setDraft(emptyDraft(initialCategory));
      setEditing(false);
      setViewing(null);
      setMessage("");
      void loadEntries();
    });
  }, [initialCategory, loadEntries, open]);

  const summary = useMemo(() => {
    const currencies = new Map<string, number>();
    let expiring = 0;
    let trafficPurchases = 0;
    for (const entry of entries) {
      currencies.set(
        entry.currency,
        (currencies.get(entry.currency) ?? 0) + entry.amountMinor,
      );
      const state = expiryState(entry.expiresAt);
      if (state.days !== null && state.days >= 0 && state.days <= 30) {
        expiring += 1;
      }
      if (entry.trafficMb) trafficPurchases += 1;
    }
    return {
      totals: Array.from(currencies, ([currency, amountMinor]) =>
        formatMoney(amountMinor, currency),
      ),
      expiring,
      trafficPurchases,
    };
  }, [entries]);

  function updateDraft<K extends keyof BillingDraft>(
    key: K,
    value: BillingDraft[K],
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function startCreate() {
    setDraft(emptyDraft(initialCategory));
    setEditing(true);
    setViewing(null);
    setMessage("");
  }

  function startEdit(entry: BillingEntry) {
    setDraft(draftFromEntry(entry));
    setEditing(true);
    setViewing(null);
    setMessage("");
  }

  async function saveEntry() {
    const payload = payloadFromDraft(draft);
    if (!payload) {
      setMessage("请填写项目名称、正确金额和可选流量");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/billing", {
        method: draft.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      const result = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) throw new Error(result.error || "保存失败");
      await loadEntries();
      setEditing(false);
      setMessage(draft.id ? "账单已更新" : "账单已记入");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function archiveEntry(entry: BillingEntry) {
    if (!window.confirm(`确定移除“${entry.productName}”这笔记录吗？`)) return;
    try {
      const response = await fetch("/api/billing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ id: entry.id, archived: true }),
      });
      if (!response.ok) throw new Error("移除失败");
      await loadEntries();
      setMessage("记录已移入归档");
    } catch {
      setMessage("暂时无法移除，请稍后再试");
    }
  }

  if (!open) return null;

  const center = (
      <section
        className={`billing-center-sheet ${embedded ? "is-embedded" : ""}`}
        data-card-effect="bronze"
        role={embedded ? undefined : "dialog"}
        aria-modal={embedded ? undefined : true}
        aria-labelledby="billing-center-title"
      >
        <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
        <div className="sheet-handle" aria-hidden="true" />
        <header className="billing-center-header">
          <div>
            <p>BILLING &amp; COST</p>
            <h2 id="billing-center-title">账单与成本中心</h2>
            <span>购买、续费、付款方式与每 GB 实际成本</span>
          </div>
          {!embedded && (
            <button type="button" onClick={onClose} aria-label="关闭账单中心">
              ×
            </button>
          )}
        </header>

        {!editing && !viewing && (
          <>
            <div className="billing-summary-grid">
              <article className="billing-summary-card is-ledger">
                <span><small>LEDGER</small>累计记录</span>
                <strong>{entries.length}<em> 笔</em></strong>
                <p>所有网络资源与长期订阅</p>
              </article>
              <article className="billing-summary-card is-renewal">
                <span><small>RENEWAL</small>30 天内到期</span>
                <strong>{summary.expiring}<em> 项</em></strong>
                <p>建议提前检查是否续费</p>
              </article>
              <article className="billing-summary-card is-cost">
                <span><small>COST / GB</small>可计算流量成本</span>
                <strong>{summary.trafficPurchases}<em> 项</em></strong>
                <p>已填写套餐流量的记录</p>
              </article>
            </div>

            {summary.totals.length > 0 && (
              <div className="billing-total-strip">
                <span>按币种累计支出</span>
                <strong>{summary.totals.join(" · ")}</strong>
                <small>不同币种不强行换算，避免汇率误差</small>
              </div>
            )}

            <div className="billing-list-heading">
              <div>
                <small>YOUR LEDGER</small>
                <strong>购买与续费记录</strong>
                <span>{entries.length > 0 ? "点开单条记录可修改" : "第一笔账单会从这里开始沉淀"}</span>
              </div>
              <button type="button" onClick={startCreate}>
                ＋ 记一笔
              </button>
            </div>

            <div
              className="billing-entry-list"
              data-state={loading ? "loading" : entries.length > 0 ? "ready" : "empty"}
              aria-busy={loading}
            >
              {loading && entries.length === 0 ? (
                <p className="billing-empty">正在同步账单…</p>
              ) : entries.length === 0 ? (
                <button
                  className="billing-empty is-action"
                  type="button"
                  onClick={startCreate}
                >
                  <span className="billing-empty-orbit" aria-hidden="true"><i /><i /><i /></span>
                  <span className="billing-empty-copy">
                    <small>FIRST ENTRY</small>
                    <strong>从第一笔开始建立账本</strong>
                    <span>记录金额、套餐与续费日，后续就能查看成本与提醒。</span>
                    <em>＋ 记录第一笔账单</em>
                  </span>
                </button>
              ) : (
                entries.map((entry) => {
                  const expiry = expiryState(entry.expiresAt);
                  const perGb = costPerGb(entry);
                  const date = axisDate(entry.purchasedAt);
                  return (
                    <article className={`billing-entry is-${entry.category}`} key={entry.id}>
                      <span className="billing-entry-date" aria-hidden="true"><small>{date.year}</small><strong>{date.day}</strong></span>
                      <span className="billing-entry-node" aria-hidden="true"><i /></span>
                      <button
                        className="billing-entry-main"
                        type="button"
                        onClick={() => setViewing(entry)}
                      >
                        <span
                          className={`billing-category-mark ${entry.category}`}
                          aria-hidden="true"
                        >
                          {CATEGORY_LABELS[entry.category].slice(0, 1)}
                        </span>
                        <span className="billing-entry-copy">
                          <strong>{entry.productName}</strong>
                          <small>
                            {entry.provider || CATEGORY_LABELS[entry.category]}
                            {" · "}
                            {CYCLE_LABELS[entry.billingCycle] ??
                              entry.billingCycle}
                          </small>
                          <em>
                            {entry.paymentMethod || "付款方式未填写"}
                            {" · "}
                            {formatDate(entry.purchasedAt)}
                          </em>
                        </span>
                        <span className="billing-entry-value">
                          <strong>
                            {formatMoney(entry.amountMinor, entry.currency)}
                          </strong>
                          <small className={expiry.tone}>{expiry.label}</small>
                          {perGb !== null && (
                            <em>
                              {entry.currency} {perGb.toFixed(2)} / GB
                            </em>
                          )}
                        </span>
                      </button>
                      <button
                        className="billing-entry-archive"
                        type="button"
                        onClick={() => archiveEntry(entry)}
                        aria-label={`移除 ${entry.productName}`}
                      >
                        ×
                      </button>
                    </article>
                  );
                })
              )}
            </div>
          </>
        )}

        {!editing && viewing && (() => {
          const expiry = expiryState(viewing.expiresAt);
          const perGb = costPerGb(viewing);
          return (
            <section className="billing-detail-view" aria-label={`${viewing.productName} 账单详情`}>
              <header>
                <button type="button" onClick={() => setViewing(null)} aria-label="返回账单列表">‹</button>
                <span className={`billing-detail-orb is-${viewing.category}`} aria-hidden="true">{CATEGORY_LABELS[viewing.category].slice(0, 1)}</span>
                <div>
                  <small>资源 / {CATEGORY_LABELS[viewing.category]}</small>
                  <h3>{viewing.productName}</h3>
                  <p><i aria-hidden="true" />{expiry.label}</p>
                </div>
                <button type="button" className="billing-detail-edit" onClick={() => startEdit(viewing)}>编辑</button>
              </header>
              <div className="billing-detail-timeline">
                {[
                  ["当前状态", expiry.label],
                  ["购买日期", formatDate(viewing.purchasedAt)],
                  ["到期日期", formatDate(viewing.expiresAt)],
                  ["自动续费", viewing.autoRenew ? "已记录开启" : "未记录开启"],
                  ["付款方式", viewing.paymentMethod || "未填写"],
                  ["当前套餐", CYCLE_LABELS[viewing.billingCycle] ?? viewing.billingCycle],
                ].map(([label, value]) => (
                  <span key={label}><i aria-hidden="true" /><small>{label}</small><strong>{value}</strong></span>
                ))}
              </div>
              <div className="billing-detail-cost">
                <span><small>本次费用</small><strong>{formatMoney(viewing.amountMinor, viewing.currency)}</strong></span>
                <span><small>每 GB 成本</small><strong>{perGb === null ? "未填写流量" : `${viewing.currency} ${perGb.toFixed(2)}`}</strong></span>
              </div>
              {viewing.note && <p className="billing-detail-note">{viewing.note}</p>}
            </section>
          );
        })()}

        {editing && (
          <form
            className="billing-editor"
            onSubmit={(event) => {
              event.preventDefault();
              void saveEntry();
            }}
          >
            <header>
              <div>
                <strong>{draft.id ? "修改账单" : "记录新账单"}</strong>
                <span>金额按币种原值保存，不自动换汇</span>
              </div>
              <button type="button" onClick={() => setEditing(false)}>
                返回列表
              </button>
            </header>

            <div className="billing-form-grid">
              <label>
                <span>分类</span>
                <select
                  value={draft.category}
                  onChange={(event) =>
                    updateDraft(
                      "category",
                      event.target.value as BillingCategory,
                    )
                  }
                >
                  {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                    <option value={value} key={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>项目名称 *</span>
                <input
                  value={draft.productName}
                  onChange={(event) =>
                    updateDraft("productName", event.target.value)
                  }
                  maxLength={120}
                  placeholder="例如：DataImpulse 5GB"
                  required
                />
              </label>
              <label>
                <span>服务商</span>
                <input
                  value={draft.provider}
                  onChange={(event) =>
                    updateDraft("provider", event.target.value)
                  }
                  maxLength={100}
                  placeholder="例如：DataImpulse"
                />
              </label>
              <label>
                <span>金额 *</span>
                <input
                  inputMode="decimal"
                  value={draft.amount}
                  onChange={(event) => updateDraft("amount", event.target.value)}
                  placeholder="0.00"
                  required
                />
              </label>
              <label>
                <span>币种</span>
                <select
                  value={draft.currency}
                  onChange={(event) =>
                    updateDraft("currency", event.target.value)
                  }
                >
                  <option value="USD">USD 美元</option>
                  <option value="CNY">CNY 人民币</option>
                  <option value="EUR">EUR 欧元</option>
                  <option value="GBP">GBP 英镑</option>
                  <option value="HKD">HKD 港币</option>
                  <option value="JPY">JPY 日元</option>
                </select>
              </label>
              <label>
                <span>套餐流量（GB）</span>
                <input
                  inputMode="decimal"
                  value={draft.trafficGb}
                  onChange={(event) =>
                    updateDraft("trafficGb", event.target.value)
                  }
                  placeholder="填写后自动计算每 GB 成本"
                />
              </label>
              <label>
                <span>订阅 / 续费周期</span>
                <select
                  value={draft.billingCycle}
                  onChange={(event) =>
                    updateDraft("billingCycle", event.target.value)
                  }
                >
                  {Object.entries(CYCLE_LABELS).map(([value, label]) => (
                    <option value={value} key={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>付款方式</span>
                <input
                  value={draft.paymentMethod}
                  onChange={(event) =>
                    updateDraft("paymentMethod", event.target.value)
                  }
                  maxLength={100}
                  placeholder="信用卡、PayPal、支付宝…"
                />
              </label>
              <label>
                <span>购买日期</span>
                <input
                  type="date"
                  value={draft.purchasedAt}
                  onChange={(event) =>
                    updateDraft("purchasedAt", event.target.value)
                  }
                />
              </label>
              <label>
                <span>开始日期</span>
                <input
                  type="date"
                  value={draft.startsAt}
                  onChange={(event) =>
                    updateDraft("startsAt", event.target.value)
                  }
                />
              </label>
              <label>
                <span>到期日期</span>
                <input
                  type="date"
                  value={draft.expiresAt}
                  onChange={(event) =>
                    updateDraft("expiresAt", event.target.value)
                  }
                />
              </label>
              <label className="billing-auto-renew">
                <span>
                  <strong>自动续费</strong>
                  <small>只做记录，不会代你扣款</small>
                </span>
                <button
                  className={`switch ${draft.autoRenew ? "is-on" : ""}`}
                  type="button"
                  role="switch"
                  aria-checked={draft.autoRenew}
                  onClick={() => updateDraft("autoRenew", !draft.autoRenew)}
                >
                  <i />
                </button>
              </label>
            </div>

            <label className="billing-note">
              <span>备注</span>
              <textarea
                value={draft.note}
                onChange={(event) => updateDraft("note", event.target.value)}
                maxLength={1000}
                rows={3}
                placeholder="用途、优惠码、续费注意事项等"
              />
            </label>

            <footer>
              <button type="button" onClick={() => setEditing(false)}>
                取消
              </button>
              <button type="submit" disabled={saving}>
                {saving ? "正在保存…" : draft.id ? "保存修改" : "记入账单"}
              </button>
            </footer>
          </form>
        )}

        {message && <p className="billing-center-message">{message}</p>}
      </section>
  );

  if (embedded) {
    return <div className="billing-center-embedded">{center}</div>;
  }

  return (
    <div
      className="billing-center-backdrop"
      role="presentation"
      onMouseDown={onClose}
    >
      <div onMouseDown={(event) => event.stopPropagation()}>{center}</div>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import ConnectionProfileWorkbench from "./connection-profile-workbench";
import NetworkDiagnosticsWidget from "./network-diagnostics-widget";
import type { ResourceCategory } from "./resource-editor-sheet";

export type ResourceDetails = {
  id: string;
  category?: ResourceCategory;
  title: string;
  subtitle: string;
  note: string;
  purchaseUrl?: string;
  purchaseLabel: string;
  accountLabel?: string;
  showCredentials?: boolean;
  subscriptionAccount?: string;
  paymentMethod?: string;
  subscriptionCycle?: string;
  isLongTerm?: boolean;
  autoRenew?: boolean;
  billingTitle?: string;
};

type CloudRecord = {
  note?: string;
  account?: string;
  subscriptionAccount?: string;
  paymentMethod?: string;
  subscriptionCycle?: string;
  isLongTerm?: boolean;
  autoRenew?: boolean;
};

type VpsTelemetrySnapshot = {
  connected: boolean;
  online: boolean;
  lastSeenAt: string | null;
  todayGb: number;
  todayRxGb: number;
  todayTxGb: number;
  latest: {
    cpuPercent: number;
    memoryPercent: number;
    diskPercent: number;
  } | null;
};

const DETAILS_EFFECTS = [
  "nebula",
  "meteor",
  "constellation",
  "aurora",
  "bronze",
  "prism",
] as const;

function detailsEffectForId(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return DETAILS_EFFECTS[hash % DETAILS_EFFECTS.length];
}

function formatVpsTraffic(value: number | null | undefined) {
  if (typeof value !== "number") return "—";
  if (value < 0.01) return `${Math.max(0, value * 1024).toFixed(0)} MB`;
  return `${value.toFixed(value >= 10 ? 1 : 2)} GB`;
}

function formatVpsPercent(value: number | null | undefined) {
  return typeof value === "number" ? `${value.toFixed(1)}%` : "—";
}

function formatMonitorHeartbeat(value: string | null | undefined) {
  if (!value) return "尚未收到";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "已记录";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

export default function ResourceDetailsSheet({
  details,
  open = true,
  wallpaperUrl,
  vpsConnected = false,
  vpsTelemetry,
  frontNodeLabel,
  initialPanel = "details",
  onManage,
  onPanelChange,
  onDeleteResource,
  onClose,
}: {
  details: ResourceDetails | null;
  open?: boolean;
  wallpaperUrl?: string;
  vpsConnected?: boolean;
  vpsTelemetry?: VpsTelemetrySnapshot;
  frontNodeLabel?: string;
  initialPanel?: "details" | "qr" | "delete";
  onManage?: () => void;
  onPanelChange?: (panel: "details" | "qr" | "delete") => void;
  onDeleteResource?: () => Promise<void>;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [account, setAccount] = useState("");
  const [password, setPassword] = useState("");
  const [subscriptionAccount, setSubscriptionAccount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [subscriptionCycle, setSubscriptionCycle] = useState("");
  const [isLongTerm, setIsLongTerm] = useState(false);
  const [autoRenew, setAutoRenew] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [loadingPassword, setLoadingPassword] = useState(false);
  const [copied, setCopied] = useState("");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "cloud" | "local">(
    "idle",
  );
  const [connectionProfileAvailable, setConnectionProfileAvailable] = useState<boolean | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const sheetRef = useRef<HTMLElement | null>(null);

  const showCredentials = details?.showCredentials !== false;

  useEffect(() => {
    if (!details) return;

    const frame = window.requestAnimationFrame(() => {
      if (sheetRef.current) sheetRef.current.scrollTop = 0;
    });

    window.queueMicrotask(() => {
      setNote(details.note);
      setAccount("");
      setPassword("");
      setSubscriptionAccount(details.subscriptionAccount ?? "");
      setPaymentMethod(details.paymentMethod ?? "");
      setSubscriptionCycle(details.subscriptionCycle ?? "");
      setIsLongTerm(details.isLongTerm ?? false);
      setAutoRenew(details.autoRenew ?? false);
      setPasswordVisible(false);
      setCopied("");
      setSaveState("idle");
      setConnectionProfileAvailable(null);
      setMenuOpen(false);
    });

    const controller = new AbortController();
    const tasks: Promise<unknown>[] = [
      fetch(`/api/resource-record?id=${details.id}`, {
        cache: "no-store",
        credentials: "same-origin",
        signal: controller.signal,
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((value) => {
          const result = value as { record?: CloudRecord | null } | null;
          const record = result?.record;
          if (!record) return;
          if (record.note !== undefined) setNote(record.note);
          if (record.account !== undefined) setAccount(record.account);
          if (record.subscriptionAccount !== undefined) {
            setSubscriptionAccount(record.subscriptionAccount);
          }
          if (record.paymentMethod !== undefined) {
            setPaymentMethod(record.paymentMethod);
          }
          if (record.subscriptionCycle !== undefined) {
            setSubscriptionCycle(record.subscriptionCycle);
          }
          if (record.isLongTerm !== undefined) setIsLongTerm(record.isLongTerm);
          if (record.autoRenew !== undefined) setAutoRenew(record.autoRenew);
        }),
    ];

    if (details.showCredentials !== false) {
      tasks.push(
        fetch(`/api/resource-secret?id=${details.id}&field=account`, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        })
          .then((response) => (response.ok ? response.json() : null))
          .then((value) => {
            const result = value as { value?: string } | null;
            if (result?.value) setAccount(result.value);
          }),
      );
    }

    Promise.allSettled(tasks).catch(() => undefined);
    return () => {
      window.cancelAnimationFrame(frame);
      controller.abort();
    };
  }, [details]);

  useEffect(() => {
    if (!details || !open) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.body.classList.add("sheet-open");
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.classList.remove("sheet-open");
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [details, onClose, open]);

  if (!details) return null;
  const activeDetails = details;
  const category = activeDetails.category;
  const isCustomNetworkNode =
    activeDetails.id.startsWith("custom_") && category !== "subscription";
  const telemetryConnected = vpsTelemetry?.connected ?? vpsConnected;
  const telemetryOnline = vpsTelemetry?.online ?? false;
  const subscriptionStatus =
    activeDetails.id === "cloudflare" ? "已激活" : "已记录";
  const subscriptionPurpose =
    activeDetails.id === "cloudflare" ? "壁纸与备份存储" : activeDetails.subtitle;
  const subscriptionBilling =
    activeDetails.id === "cloudflare"
      ? "免费额度内 $0 · 超额按用量"
      : paymentMethod || "待填写";
  const displayTitle = activeDetails.title.replace(/ 节点说明$| 使用说明$/g, "");
  const routeLabel = category === "isp" ? "线路 / ISP" : category === "vps" ? "线路 / VPS" : "资源详情";

  async function loadPassword() {
    if (password) {
      setPasswordVisible((visible) => !visible);
      return;
    }
    setLoadingPassword(true);
    try {
      const response = await fetch(
        `/api/resource-secret?id=${activeDetails.id}&field=password`,
        { cache: "no-store", credentials: "same-origin" },
      );
      const result = (await response.json().catch(() => null)) as
        | { value?: string }
        | null;
      if (response.ok && result?.value) setPassword(result.value);
      setPasswordVisible(true);
    } finally {
      setLoadingPassword(false);
    }
  }

  async function copyValue(value: string, label: string) {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    setCopied(label);
    window.setTimeout(() => setCopied(""), 1600);
  }

  async function saveDetails() {
    setSaveState("saving");

    try {
      const response = await fetch("/api/resource-record", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resourceId: activeDetails.id,
          note,
          account,
          password,
          subscriptionAccount,
          paymentMethod,
          subscriptionCycle,
          isLongTerm,
          autoRenew,
        }),
      });
      if (!response.ok) throw new Error("云端保存失败");
      setSaveState("cloud");
    } catch {
      setSaveState("local");
    }
    window.setTimeout(() => setSaveState("idle"), 2200);
  }

  return (
    <div
      className="sheet-backdrop resource-details-backdrop resource-details-page-backdrop"
      role="presentation"
      onMouseDown={onClose}
    >
      <section
        className="details-sheet resource-details-sheet resource-details-page"
        data-card-effect={detailsEffectForId(activeDetails.id)}
        data-category={category}
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="details-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
        <div className="sheet-handle" aria-hidden="true" />
        <header
          className="sheet-header resource-details-hero"
          style={
            wallpaperUrl
              ? {
                  backgroundImage: `linear-gradient(105deg, rgba(40, 18, 20, .9), rgba(92, 46, 36, .38)), url("${wallpaperUrl}")`,
                }
              : undefined
          }
        >
          <span className="resource-hero-glint" aria-hidden="true" />
          <span className="resource-details-identity" aria-hidden="true">
            {category === "vps" ? "▤" : displayTitle.slice(0, 1)}
          </span>
          <div>
            <p>{routeLabel}</p>
            <h2 id="details-title">{displayTitle}</h2>
            <span>{details.subtitle}</span>
          </div>
          <div className="resource-details-hero-actions">
            {isCustomNetworkNode && (onManage || onPanelChange) && (
              <div className="resource-details-overflow" data-open={menuOpen ? "true" : "false"}>
                <button type="button" onClick={() => setMenuOpen((value) => !value)} aria-label="打开节点操作菜单">⋯</button>
                {menuOpen && (
                  <div>
                    {onManage && <button type="button" onClick={onManage}>改名与备注</button>}
                    {onPanelChange && <button type="button" onClick={() => onPanelChange("qr")}>二维码</button>}
                    {onPanelChange && <button type="button" className="is-delete" onClick={() => onPanelChange("delete")}>删除</button>}
                  </div>
                )}
              </div>
            )}
            <button type="button" onClick={onClose} aria-label="关闭说明">
              ×
            </button>
          </div>
        </header>

        <div className="resource-details-signal" aria-label="资料状态">
          <span>
            <i className="is-live" aria-hidden="true" />
            当前账号独立保存
          </span>
          <span>加密凭证</span>
          <span>{isLongTerm ? "长期订阅" : "周期资料"}</span>
        </div>

        {isCustomNetworkNode && onDeleteResource && (
          <ConnectionProfileWorkbench
            key={`${activeDetails.id}-${initialPanel}`}
            resourceId={activeDetails.id}
            title={activeDetails.title.replace(/ 使用说明$/, "")}
            initialPanel={initialPanel}
            onAvailability={setConnectionProfileAvailable}
            onDelete={onDeleteResource}
          />
        )}

        {category === "isp" && (
          <section className="resource-route-profile is-isp" aria-labelledby="isp-route-profile-title">
            <header>
              <span><small>STATIC EXIT</small><strong id="isp-route-profile-title">ISP 出口档案</strong></span>
              <em>偏好配置</em>
            </header>
            <div className="resource-chain-ribbon" aria-label="ISP 前置路径">
              <span><i aria-hidden="true">▤</i><small>前置偏好</small><strong>{frontNodeLabel || "自动优选 · 待选择"}</strong></span>
              <b aria-hidden="true">⌁</b>
              <span><i aria-hidden="true">◎</i><small>ISP 出口</small><strong>{activeDetails.title.replace(/ 节点说明$| 使用说明$/g, "")}</strong></span>
            </div>
            <div className="resource-isp-facts" aria-label="ISP 基础资料">
              <span><small>出口类型</small><strong>静态 ISP</strong></span>
              <span><small>协议资料</small><strong>资料待补充</strong></span>
              <span><small>出口探针</small><strong>待检测</strong></span>
            </div>
            <p>这里只保存前置偏好；原生两跳核心真正接入前，不会把偏好描述成已经链式连接。</p>
          </section>
        )}

        {category === "vps" && (
          <>
            <section className="resource-route-profile is-vps" aria-labelledby="vps-overview-title">
              <header>
                <span><small>SERVER DOSSIER</small><strong id="vps-overview-title">VPS 运行档案</strong></span>
                <em className={telemetryOnline ? "is-live" : ""}>{telemetryOnline ? "实时在线" : telemetryConnected ? "等待心跳" : "待绑定监控"}</em>
              </header>
              <div className="resource-vps-snapshot">
                <span><small>CPU</small><strong>{formatVpsPercent(vpsTelemetry?.latest?.cpuPercent)}</strong></span>
                <span><small>内存</small><strong>{formatVpsPercent(vpsTelemetry?.latest?.memoryPercent)}</strong></span>
                <span><small>磁盘</small><strong>{formatVpsPercent(vpsTelemetry?.latest?.diskPercent)}</strong></span>
                <span><small>今日流量</small><strong>{formatVpsTraffic(vpsTelemetry?.todayGb)}</strong></span>
              </div>
              <div className="resource-vps-healthline">
                <span><small>下载 RX</small><strong>{formatVpsTraffic(vpsTelemetry?.todayRxGb)}</strong></span>
                <span><small>上传 TX</small><strong>{formatVpsTraffic(vpsTelemetry?.todayTxGb)}</strong></span>
                <span><small>最后心跳</small><strong>{formatMonitorHeartbeat(vpsTelemetry?.lastSeenAt)}</strong></span>
              </div>
              <p>VPS 是独立服务器监控，不配置前置节点、不显示链式路径。数据由已绑定监控每分钟上报。</p>
            </section>
            <section className="resource-three-carriers" aria-labelledby="three-carriers-title">
              <header>
                <span><small>RETURN ROUTE</small><strong id="three-carriers-title">三网回程</strong></span>
                <em>待检测</em>
              </header>
              <div>
                {[
                  ["电信", "CHINA TELECOM"],
                  ["联通", "CHINA UNICOM"],
                  ["移动", "CHINA MOBILE"],
                ].map(([label, operator]) => (
                  <span key={label}>
                    <i aria-hidden="true" />
                    <strong>{label}</strong>
                    <small>{operator}</small>
                    <em>回程 — · 延迟 — · 丢包 —</em>
                  </span>
                ))}
              </div>
              <p>启动下方后台检测后才由 VPS 执行回程采样；完成前保持待检测，不猜测 CN2、GIA 或三网优化。</p>
            </section>
            <NetworkDiagnosticsWidget
              categoryLabel={activeDetails.title.replace(/ 使用说明$/, "")}
              targets={[{ id: "vps", label: activeDetails.title.replace(/ 使用说明$/, ""), mode: "direct" }]}
              vpsConnected={vpsConnected}
              showVpsSuite
            />
          </>
        )}

        {category === "subscription" && (
          <section className="resource-subscription-timeline" aria-labelledby="subscription-timeline-title">
            <header>
              <span><small>RENEWAL TIMELINE</small><strong id="subscription-timeline-title">订阅周期</strong></span>
              <em>{autoRenew ? "自动续费" : "手动续费"}</em>
            </header>
            <div>
              <span><i aria-hidden="true" /><small>当前状态</small><strong>{subscriptionStatus}</strong></span>
              <span><i aria-hidden="true" /><small>服务用途</small><strong>{subscriptionPurpose}</strong></span>
              <span><i aria-hidden="true" /><small>订阅周期</small><strong>{subscriptionCycle || activeDetails.subscriptionCycle || "待填写"}</strong></span>
              <span><i aria-hidden="true" /><small>计费方式</small><strong>{subscriptionBilling}</strong></span>
              <span><i aria-hidden="true" /><small>续费方式</small><strong>{autoRenew ? "已开启自动续费" : "手动续费"}</strong></span>
            </div>
            {activeDetails.purchaseUrl && (
              <a className="resource-subscription-manage" href={activeDetails.purchaseUrl} target="_blank" rel="noreferrer">
                打开管理入口 <span aria-hidden="true">↗</span>
              </a>
            )}
          </section>
        )}

        {connectionProfileAvailable === false && (
        <section className="resource-details-private" aria-labelledby="private-details-title">
          <header className="resource-details-section-head">
            <div>
              <span>PRIVATE NOTE</span>
              <h3 id="private-details-title">资料与备注</h3>
            </div>
            <small>{showCredentials ? "凭证按需显示" : "仅保存说明"}</small>
          </header>

          <label className="details-note">
            <span>备注</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="空白，点击填写备注"
              rows={3}
            />
          </label>

          {showCredentials && (
            <div className="credential-list">
              <div className="credential-row">
                <div>
                  <span>{details.accountLabel ?? "账号"}</span>
                  <input
                    value={account}
                    onChange={(event) => setAccount(event.target.value)}
                    placeholder="空白，点击填写账号"
                    autoComplete="off"
                  />
                </div>
                <button
                  type="button"
                  disabled={!account}
                  onClick={() => copyValue(account, "账号")}
                >
                  {copied === "账号" ? "已复制" : "复制"}
                </button>
              </div>

              <div className="credential-row">
                <div>
                  <span>密码</span>
                  <input
                    type={passwordVisible ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={loadingPassword ? "读取中…" : "空白，点击填写密码"}
                    autoComplete="new-password"
                  />
                </div>
                <button type="button" onClick={loadPassword} disabled={loadingPassword}>
                  {passwordVisible ? "隐藏" : "显示"}
                </button>
                {password && (
                  <button type="button" onClick={() => copyValue(password, "密码")}>
                    {copied === "密码" ? "已复制" : "复制"}
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
        )}

        {connectionProfileAvailable === false && (
        <section className="subscription-form resource-details-subscription" aria-labelledby="subscription-form-title">
          <div className="subscription-form-heading">
            <div>
              <span>SUBSCRIPTION</span>
              <h3 id="subscription-form-title">
                {details.billingTitle ?? "续费资料"}
              </h3>
            </div>
            <span className="cloud-sync-chip">云端同步</span>
          </div>

          <label>
            <span>订阅账号</span>
            <input
              value={subscriptionAccount}
              onChange={(event) => setSubscriptionAccount(event.target.value)}
              placeholder="登录邮箱、用户名或客户编号"
              autoComplete="off"
            />
          </label>
          <label>
            <span>付款方式</span>
            <input
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value)}
              placeholder="例如 Visa 尾号 1234"
              autoComplete="off"
            />
          </label>
          <label>
            <span>订阅周期</span>
            <input
              value={subscriptionCycle}
              onChange={(event) => setSubscriptionCycle(event.target.value)}
              placeholder="例如 每月、每年、流量包"
              autoComplete="off"
            />
          </label>

          <div className="toggle-row">
            <div>
              <strong>长期订阅</strong>
              <span>没有固定到期日，直到主动取消</span>
            </div>
            <button
              type="button"
              className={`switch ${isLongTerm ? "is-on" : ""}`}
              role="switch"
              aria-checked={isLongTerm}
              onClick={() => setIsLongTerm((value) => !value)}
            >
              <i />
            </button>
          </div>
          <div className="toggle-row">
            <div>
              <strong>自动续费</strong>
              <span>到周期后继续订阅或按用量结算</span>
            </div>
            <button
              type="button"
              className={`switch ${autoRenew ? "is-on" : ""}`}
              role="switch"
              aria-checked={autoRenew}
              onClick={() => setAutoRenew((value) => !value)}
            >
              <i />
            </button>
          </div>
        </section>
        )}

        {connectionProfileAvailable !== true && <div className="resource-details-security">
          <span aria-hidden="true">◇</span>
          <p className="sheet-security">
            账号密码会加密后保存到当前登录用户的独立空间；付款方式只填写名称和尾号，不要填写完整卡号、有效期或安全码。
          </p>
        </div>}

        {connectionProfileAvailable !== true && <div className="resource-details-actions">
          <button className="sheet-save" type="button" onClick={saveDetails}>
            {saveState === "saving"
              ? "正在保存…"
              : saveState === "cloud"
                ? "已同步到云端"
                : saveState === "local"
                  ? "保存失败，请重试"
                  : "保存资料"}
          </button>

          {details.purchaseUrl && (
            <a
              className="sheet-purchase"
              href={details.purchaseUrl}
              target="_blank"
              rel="noreferrer"
            >
              {details.purchaseLabel}
              <span aria-hidden="true">↗</span>
            </a>
          )}
        </div>}
      </section>
    </div>
  );
}

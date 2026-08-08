"use client";

import type {
  CSSProperties,
  FormEvent as ReactFormEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import {
  Children,
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useNativeProxyBridge } from "./native-proxy-bridge";
import NativeProxyWidget, {
  type NativeProxyOption,
} from "./native-proxy-widget";
import ResidentialExitProbe from "./residential-exit-probe";
import type { ResidentialProbeSnapshot } from "./residential-exit-probe";
import type {
  FrontNodeChoice,
  FrontNodePreference,
  ResidentialControlTarget,
} from "./residential-control-sheet";
import type { ResourceDetails } from "./resource-details-sheet";
import type {
  CustomResource,
  ResourceCategory,
} from "./resource-editor-sheet";
import type { TrafficDetailsKind } from "./traffic-details-sheet";
import {
  DEFAULT_METER_SKIN_ID,
  METER_SKIN_COUNT,
  METER_SKINS,
  meterSkinById,
} from "./meter-skins";
import { WALLPAPERS } from "./wallpapers";

const loadBillingCenter = () => import("./billing-center");
const loadIpDetectorWidget = () => import("./ip-detector-widget");
const loadNodeImportSheet = () => import("./node-import-sheet");
const loadResourceDetailsSheet = () => import("./resource-details-sheet");
const loadResourceEditorSheet = () => import("./resource-editor-sheet");
const loadResidentialControlSheet = () => import("./residential-control-sheet");
const loadTrafficDetailsSheet = () => import("./traffic-details-sheet");
const loadVpsPairingSheet = () => import("./vps-pairing-sheet");

const BillingCenter = lazy(loadBillingCenter);
const IpDetectorWidget = lazy(loadIpDetectorWidget);
const NodeImportSheet = lazy(loadNodeImportSheet);
const ResourceDetailsSheet = lazy(loadResourceDetailsSheet);
const ResourceEditorSheet = lazy(loadResourceEditorSheet);
const ResidentialControlSheet = lazy(loadResidentialControlSheet);
const TrafficDetailsSheet = lazy(loadTrafficDetailsSheet);
const VpsPairingSheet = lazy(loadVpsPairingSheet);

type Provider = {
  id: "kookeey" | "dataimpulse";
  name: string;
  remainingGb: number | null;
  totalGb: number | null;
  usedGb: number | null;
  expiresAt: string | null;
  plan: string | null;
  status: "live" | "snapshot" | "error";
  note?: string;
  typeLabel: string;
  priceLabel: string;
  priceNote: string;
};

type TrafficHistoryPoint = {
  source: string;
  usedGb: number | null;
  remainingGb: number | null;
  recordedAt: string;
};

type DailyTrafficPoint = {
  date: string;
  usedGb: number;
};

type TrafficResponse = {
  providers: Provider[];
  updatedAt: string;
  refreshSeconds: number;
  history: TrafficHistoryPoint[];
  activities: Array<{
    providerId: string;
    bytesUsed: number;
    completedAt: string | null;
    label: string;
  }>;
};

type VpsTelemetryResponse = {
  connected: boolean;
  online: boolean;
  diagnosticRunning?: boolean;
  diagnosticStage?: string;
  lastSeenAt: string | null;
  latest: {
    cpuPercent: number;
    memoryPercent: number;
    diskPercent: number;
    uptimeSeconds: number;
    recordedAt: string;
  } | null;
  todayGb: number;
  todayRxGb: number;
  todayTxGb: number;
  history: Array<{
    recordedAt: string;
    usedGb: number;
  }>;
};

type BuiltInId = "kookeey" | "dataimpulse" | "isp" | "vps" | "cloudflare";
type CardViewMode = "stack" | "expanded";
type CardViewModes = Record<ResourceCategory, CardViewMode>;
type CardPositions = Record<ResourceCategory, number>;
type TrafficUnitMode = "both" | "auto" | "gb";
type MotionMode = "rich" | "calm" | "still";
type PrimarySection = "routes" | "diagnostics" | "traffic" | "billing" | "profile";
type PrimaryContentSection = PrimarySection;
type RouteViewMode = "orbit" | "list" | "card" | "grid" | "sidebar";
type RouteCategory = ResourceCategory;
type RouteFilter = RouteCategory | "all";
type RouteCollapsedState = Record<RouteCategory, boolean>;
type FrontNodePreferences = Record<"residential" | "isp", FrontNodePreference>;
type RoutePreviewMeta = {
  title: string;
  typeLabel: string;
  supportingLabel: string;
};

const initialData: TrafficResponse = {
  providers: [
    {
      id: "kookeey",
      name: "Kookeey",
      remainingGb: 0.2,
      totalGb: null,
      usedGb: null,
      expiresAt: "2026-08-12T23:02:00-04:00",
      plan: "测试礼包",
      status: "snapshot",
      note: "等待首次自动同步",
      typeLabel: "住宅 IP（轮换）",
      priceLabel: "¥38/GB（1 GB 包）",
      priceNote: "官网参考 · 大包单价更低",
    },
    {
      id: "dataimpulse",
      name: "DataImpulse",
      remainingGb: 4.28,
      totalGb: null,
      usedGb: null,
      expiresAt: null,
      plan: "Residential Proxy · Plan 1",
      status: "snapshot",
      note: "等待首次自动同步",
      typeLabel: "住宅 IP（轮换）",
      priceLabel: "$1/GB",
      priceNote: "当前套餐 · 流量不过期",
    },
  ],
  updatedAt: new Date().toISOString(),
  refreshSeconds: 60,
  history: [],
  activities: [],
};

const initialVps: VpsTelemetryResponse = {
  connected: false,
  online: false,
  lastSeenAt: null,
  latest: null,
  todayGb: 0,
  todayRxGb: 0,
  todayTxGb: 0,
  history: [],
};

const BUILT_IN_LABELS: Record<BuiltInId, string> = {
  kookeey: "Kookeey",
  dataimpulse: "DataImpulse",
  isp: "Proxy-Seller ISP",
  vps: "VPS 实时监控",
  cloudflare: "Cloudflare R2",
};

const DETAILS = {
  kookeey: {
    id: "kookeey",
    category: "residential",
    title: "Kookeey 使用说明",
    subtitle: "住宅 IP（轮换）",
    note: "适合按国家或地区轮换出口。流量低于 1 GB 时建议补充，购买前可根据用量选择更大套餐降低单价。",
    purchaseUrl: "https://www.kookeey.net/clientarea/#/dynamic",
    purchaseLabel: "前往 Kookeey 购买流量",
    accountLabel: "网站账号",
    billingTitle: "续费资料",
  },
  dataimpulse: {
    id: "dataimpulse",
    category: "residential",
    title: "DataImpulse 使用说明",
    subtitle: "住宅 IP（轮换）",
    note: "当前套餐按实际流量计费且流量不过期。余额通过官方用户 API 同步，充值后会在下一次刷新显示。",
    purchaseUrl: "https://app.dataimpulse.com/",
    purchaseLabel: "前往 DataImpulse 充值",
    accountLabel: "网站账号",
    billingTitle: "续费资料",
  },
  isp: {
    id: "isp",
    category: "isp",
    title: "ISP 节点说明",
    subtitle: "Proxy-Seller · 静态 ISP",
    note: "美国固定节点，适合长期登录、IP 白名单和需要稳定出口的场景。HTTP 端口 50100，SOCKS5 端口 50101。",
    purchaseUrl: "https://proxy-seller.com/zh/personal/orders/isp/",
    purchaseLabel: "前往 Proxy-Seller 续费",
    accountLabel: "连接账号",
    billingTitle: "续费资料",
  },
  vps: {
    id: "vps",
    category: "vps",
    title: "VPS 使用说明",
    subtitle: "ZgoCloud · 洛杉矶 Ryzen",
    note: "Ubuntu 22.04 云服务器。绑定轻量监控后，每分钟同步流量、CPU、内存、磁盘和在线状态。",
    purchaseUrl:
      "https://clients.zgovps.com/index.php?/cart/los-angeles-ryzen9-performance-vps/&step=0",
    purchaseLabel: "前往 ZgoCloud 购买或续费",
    accountLabel: "SSH 账号",
    billingTitle: "续费资料",
  },
  vpn: {
    id: "vpn",
    category: "vpn",
    title: "VPN 使用说明",
    subtitle: "待添加 VPN 服务",
    note: "",
    purchaseLabel: "",
    accountLabel: "VPN 账号",
    billingTitle: "续费资料",
  },
  cloudflare: {
    id: "cloudflare",
    category: "subscription",
    title: "Cloudflare R2",
    subtitle: "境外长期订阅 · 云端壁纸库",
    note: "用于保存软件背景图。当前套餐没有固定到期日，免费额度内为 $0；超过免费额度后按月结算实际用量。",
    purchaseUrl: "https://dash.cloudflare.com/",
    purchaseLabel: "打开 Cloudflare 控制台",
    showCredentials: false,
    subscriptionCycle: "长期 · 按月结算",
    isLongTerm: true,
    autoRenew: true,
    billingTitle: "长期订阅",
  },
} satisfies Record<string, ResourceDetails>;

const WALLPAPER_INTERVALS = [
  { label: "10 分钟", value: 10 * 60 * 1000 },
  { label: "30 分钟", value: 30 * 60 * 1000 },
  { label: "1 小时", value: 60 * 60 * 1000 },
  { label: "6 小时", value: 6 * 60 * 60 * 1000 },
  { label: "每天", value: 24 * 60 * 60 * 1000 },
];

const BEAUTY_WALLPAPERS = WALLPAPERS.filter(
  (wallpaper) => wallpaper.category === "beauty",
);
const SCENIC_WALLPAPERS = WALLPAPERS.filter(
  (wallpaper) => wallpaper.category === "scenic",
);
const ANIME_WALLPAPERS = WALLPAPERS.filter(
  (wallpaper) => wallpaper.category === "anime",
);
const WALLPAPER_ROTATION = Array.from({ length: 100 }, (_, index) => {
  const slot = index % 10;
  const cycle = Math.floor(index / 10);
  if (slot < 7) {
    return BEAUTY_WALLPAPERS[
      (cycle * 7 + slot) % BEAUTY_WALLPAPERS.length
    ];
  }
  if (slot < 9) {
    return ANIME_WALLPAPERS[
      (cycle * 2 + slot - 7) % ANIME_WALLPAPERS.length
    ];
  }
  return SCENIC_WALLPAPERS[cycle % SCENIC_WALLPAPERS.length];
});
const VPS_PLAN_GB = 1024;
const LEGACY_TRAFFIC_VIEW_ENABLED = false as boolean;

const CATEGORY_LABELS = {
  scenic: "风景",
  beauty: "人物",
  anime: "动漫",
} as const;

const RESOURCE_CATEGORY_LABELS: Record<ResourceCategory, string> = {
  residential: "住宅代理（轮换）",
  isp: "ISP",
  vps: "VPS",
  vpn: "VPN",
  subscription: "长期订阅",
};

const PRIMARY_NAV_ITEMS: Array<{
  id: PrimarySection;
  label: string;
  icon: string;
}> = [
  { id: "routes", label: "线路", icon: "◈" },
  { id: "diagnostics", label: "检测", icon: "⌖" },
  { id: "traffic", label: "统计", icon: "⌁" },
  { id: "billing", label: "账单", icon: "▤" },
  { id: "profile", label: "我的", icon: "○" },
];

const PRIMARY_SECTION_EYEBROWS: Record<PrimarySection, string> = {
  routes: "TIAN XIA WU DI",
  diagnostics: "VIEW · DIAGNOSTICS",
  traffic: "VIEW · TRAFFIC",
  billing: "VIEW · BILLING",
  profile: "VIEW · PROFILE",
};

const PRIMARY_NAV_PREVIEW_COPY: Record<
  PrimarySection,
  { eyebrow: string; title: string; rows: [string, string, string] }
> = {
  routes: {
    eyebrow: "LIVE ROUTES",
    title: "线路与节点",
    rows: ["当前出口与连接状态", "住宅 · ISP · VPS", "流量与线路质量"],
  },
  diagnostics: {
    eyebrow: "LIVE DIAGNOSTICS",
    title: "出口检测",
    rows: ["IP 地区与 ASN", "企业、机构与风险", "证据汇总报告"],
  },
  traffic: {
    eyebrow: "LIVE TRAFFIC",
    title: "流量视图",
    rows: ["今日实时使用量", "近七日趋势", "费用与主要消耗"],
  },
  billing: {
    eyebrow: "BILLING & COST",
    title: "账单中心",
    rows: ["购买与续费记录", "每 GB 实际成本", "到期与付款提醒"],
  },
  profile: {
    eyebrow: "PRIVATE PROFILE",
    title: "我的空间",
    rows: ["账号与隐私", "外观和动态效果", "已删除项目"],
  },
};

const CARD_EFFECTS = [
  "nebula",
  "meteor",
  "constellation",
  "aurora",
  "bronze",
  "prism",
] as const;

function cardEffectForId(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return CARD_EFFECTS[hash % CARD_EFFECTS.length];
}

const NAV_EFFECT_FAMILIES = [
  "halo",
  "ripple",
  "comet",
  "aurora",
  "petal",
  "prism",
  "ink",
  "wave",
] as const;

const DEFAULT_CARD_VIEW_MODES: CardViewModes = {
  residential: "stack",
  isp: "stack",
  vps: "stack",
  vpn: "stack",
  subscription: "stack",
};

const DEFAULT_CARD_POSITIONS: CardPositions = {
  residential: 0,
  isp: 0,
  vps: 0,
  vpn: 0,
  subscription: 0,
};

const ROUTE_FILTER_ITEMS: Array<{
  id: RouteFilter;
  label: string;
  sidebarLabel: string;
  icon: string;
}> = [
  { id: "all", label: "全部", sidebarLabel: "全部", icon: "∞" },
  { id: "residential", label: "住宅 IP", sidebarLabel: "住宅代理", icon: "⌂" },
  { id: "isp", label: "ISP", sidebarLabel: "ISP", icon: "ISP" },
  { id: "vps", label: "VPS", sidebarLabel: "VPS", icon: "▤" },
  { id: "vpn", label: "VPN", sidebarLabel: "VPN", icon: "◇" },
];

const DEFAULT_ROUTE_COLLAPSED: RouteCollapsedState = {
  residential: false,
  isp: false,
  vps: false,
  vpn: false,
  subscription: false,
};

const DEFAULT_FRONT_NODE_PREFERENCES: FrontNodePreferences = {
  residential: { mode: "auto", nodeId: null },
  isp: { mode: "auto", nodeId: null },
};

function formatGb(value: number | null) {
  if (value === null) return "—";
  if (value < 0.01) return `${Math.max(0, value * 1024).toFixed(0)} MB`;
  return `${value.toFixed(value >= 10 ? 1 : 2)} GB`;
}

function isAndroidAppRuntime() {
  if (typeof navigator === "undefined") return false;
  return (
    navigator.userAgent.includes("AndroidApp") ||
    (typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("app"))
  );
}

function formatRemainingBadge(value: number | null) {
  if (value === null) return "余 —";
  if (value < 0.01) return `余 ${Math.max(0, value * 1024).toFixed(0)}M`;
  return `余 ${value.toFixed(value >= 10 ? 1 : 2)}G`;
}

function formatTrafficGb(value: number) {
  const safeValue = Math.max(0, value);
  const digits =
    safeValue >= 100 ? 0 : safeValue >= 10 ? 1 : safeValue >= 0.01 ? 2 : 4;
  return `${safeValue.toFixed(digits)} GB`;
}

function formatTrafficMb(value: number) {
  const megabytes = Math.max(0, value) * 1024;
  const digits = megabytes >= 100 ? 1 : 2;
  return `${megabytes.toFixed(digits)} MB`;
}

function formatTrafficInline(value: number | null, mode: TrafficUnitMode) {
  if (value === null) return "—";
  if (mode === "auto") return formatGb(value);
  if (mode === "gb") return formatTrafficGb(value);
  return `${formatTrafficGb(value)} · ${formatTrafficMb(value)}`;
}

function TrafficAmount({
  value,
  mode,
}: {
  value: number | null;
  mode: TrafficUnitMode;
}) {
  if (value === null) return <strong>—</strong>;
  if (mode === "auto") return <strong>{formatGb(value)}</strong>;
  if (mode === "gb") return <strong>{formatTrafficGb(value)}</strong>;
  return (
    <span className="traffic-amount">
      <strong>{formatTrafficGb(value)}</strong>
      <small>≈ {formatTrafficMb(value)}</small>
    </span>
  );
}

function formatNativeBytes(value: number | null) {
  if (value === null) return "—";
  const bytes = Math.max(0, value);
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

function formatLiveMbps(value: number | null) {
  if (value === null) return "待采样";
  if (value < 0.01) return "0 Mbps";
  return `${value.toFixed(value >= 10 ? 1 : 2)} Mbps`;
}

function nativeProfileMatches(activeId: string, optionId: string) {
  return activeId === optionId || activeId.endsWith(`_${optionId}`);
}

function LineQualitySummary({
  score = null,
  purity = "待检测",
  evidence = "尚无实时检测证据",
}: {
  score?: number | null;
  purity?: string;
  evidence?: string;
}) {
  return (
    <div className="route-quality-summary" aria-label="线路质量摘要">
      <span>
        <small>参考分</small>
        <strong>{score === null ? "—" : score}</strong>
      </span>
      <span>
        <small>纯净 IP</small>
        <strong>{purity}</strong>
        <i>{evidence}</i>
      </span>
    </div>
  );
}

function LineDetails({
  children,
  label = "详细信息",
  hint = "流量、价格与账户资料",
}: {
  children: ReactNode;
  label?: string;
  hint?: string;
}) {
  return (
    <details className="route-card-details">
      <summary>
        <span>
          <strong>{label}</strong>
          <small>{hint}</small>
        </span>
        <i aria-hidden="true">⌄</i>
      </summary>
      <div className="route-card-details-body">{children}</div>
    </details>
  );
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));
}

function formatExpiry(value: string | null) {
  if (!value) return "长期有效";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

function formatHeartbeat(value: string | null) {
  if (!value) return "尚未收到";
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  if (elapsed < 90 * 1000) return "刚刚";
  if (elapsed < 60 * 60 * 1000) {
    return `${Math.floor(elapsed / 60_000)} 分钟前`;
  }
  if (elapsed < 24 * 60 * 60 * 1000) {
    return `${Math.floor(elapsed / 3_600_000)} 小时前`;
  }
  return `${Math.floor(elapsed / 86_400_000)} 天前`;
}

function moduleCount(count: number) {
  if (count < 99) {
    return <span className="module-count">{count}</span>;
  }
  return (
    <span className="module-count is-full">
      99/99
    </span>
  );
}

function DeferredPanelFallback({ label }: { label: string }) {
  return (
    <section className="deferred-panel-fallback glass-panel" role="status">
      <span aria-hidden="true"><i /></span>
      <div>
        <strong>{label}</strong>
        <small>正在准备界面…</small>
      </div>
    </section>
  );
}

function NavLiveScreenPreview({ section }: { section: PrimarySection }) {
  const item = PRIMARY_NAV_ITEMS.find((entry) => entry.id === section);
  const copy = PRIMARY_NAV_PREVIEW_COPY[section];
  return (
    <section
      className={`nav-live-screen-preview is-${section}`}
      aria-hidden="true"
    >
      <span className="nav-live-screen-aura"><i /><i /><i /></span>
      <header>
        <span>{item?.icon ?? "◈"}</span>
        <div>
          <small>{copy.eyebrow}</small>
          <strong>{copy.title}</strong>
        </div>
        <em>预览</em>
      </header>
      <div className="nav-live-screen-rows">
        {copy.rows.map((row, index) => (
          <span key={row}>
            <i>{index + 1}</i>
            <strong>{row}</strong>
            <small>›</small>
          </span>
        ))}
      </div>
    </section>
  );
}

function CategoryViewToggle({
  count,
  mode,
  onChange,
}: {
  count: number;
  mode: CardViewMode;
  onChange: (mode: CardViewMode) => void;
}) {
  if (count < 2) return null;
  return (
    <div className="card-view-toggle" aria-label="卡片浏览方式">
      <button
        className={mode === "stack" ? "is-active" : ""}
        type="button"
        onClick={() => onChange("stack")}
        aria-pressed={mode === "stack"}
        title="卡片叠放，点按切换"
      >
        叠放
      </button>
      <button
        className={mode === "expanded" ? "is-active" : ""}
        type="button"
        onClick={() => onChange("expanded")}
        aria-pressed={mode === "expanded"}
        title="直接查看全部卡片"
      >
        展开
      </button>
    </div>
  );
}

function CardCollection({
  category,
  className,
  mode,
  disablePaging = false,
  activeIndex,
  onPrevious,
  onNext,
  onOpenCard,
  children,
}: {
  category: ResourceCategory;
  className: string;
  mode: CardViewMode;
  disablePaging?: boolean;
  activeIndex: number;
  onPrevious: (count: number) => void;
  onNext: (count: number) => void;
  onOpenCard?: (index: number) => void;
  children: ReactNode;
}) {
  const swipeStart = useRef<{
    pointerId: number;
    x: number;
    y: number;
  } | null>(null);
  const suppressClickUntil = useRef(0);
  const cards = Children.toArray(children);
  function isInteractiveTarget(target: EventTarget) {
    return (
      target instanceof Element &&
      Boolean(
        target.closest(
          "a, button, input, textarea, select, summary, label",
        ),
      )
    );
  }

  if (cards.length === 0) return null;
  if (disablePaging || cards.length === 1 || mode === "expanded") {
    return (
      <div
        className={`card-collection is-expanded ${className}`}
        data-category={category}
      >
        {cards.map((card, index) => (
          <div
            className={`card-collection-item ${
              onOpenCard ? "is-summary-action" : ""
            }`}
            key={`${category}-expanded-${index}`}
            onClick={(event) => {
              if (!onOpenCard || isInteractiveTarget(event.target)) return;
              onOpenCard(index);
            }}
          >
            {card}
            {onOpenCard && (
              <button
                className="summary-open-card"
                type="button"
                onClick={() => onOpenCard(index)}
                aria-label={`查看第 ${index + 1} 张卡片详情`}
              >
                <span aria-hidden="true">↗</span>
                <small>详情</small>
              </button>
            )}
          </div>
        ))}
      </div>
    );
  }

  const safeIndex =
    ((activeIndex % cards.length) + cards.length) % cards.length;

  function showPrevious() {
    onPrevious(cards.length);
  }

  function showNext() {
    onNext(cards.length);
  }

  function handleCardClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (Date.now() < suppressClickUntil.current) return;
    if (isInteractiveTarget(event.target)) return;
    if (onOpenCard) onOpenCard(safeIndex);
    else showNext();
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (isInteractiveTarget(event.target)) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    swipeStart.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || start.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const horizontalDistance = event.clientX - start.x;
    const verticalDistance = event.clientY - start.y;
    const isHorizontalSwipe =
      Math.abs(horizontalDistance) >= 48 &&
      Math.abs(horizontalDistance) > Math.abs(verticalDistance) * 1.2;
    if (!isHorizontalSwipe) return;

    suppressClickUntil.current = Date.now() + 500;
    event.preventDefault();
    if (horizontalDistance < 0) {
      showNext();
    } else {
      showPrevious();
    }
  }

  function handlePointerCancel(event: ReactPointerEvent<HTMLDivElement>) {
    swipeStart.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  return (
    <div
      className={`card-collection is-stacked ${className}`}
      data-category={category}
    >
      <div
        className="card-stack-shell"
        onClick={handleCardClick}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
      >
        <div
          className="card-stack-layer card-stack-layer-back"
          aria-hidden="true"
        />
        <div
          className="card-stack-layer card-stack-layer-middle"
          aria-hidden="true"
        />
        <div
          className="card-collection-item is-current"
          key={`${category}-${safeIndex}`}
        >
          {cards[safeIndex]}
          {onOpenCard && (
            <button
              className="summary-open-card"
              type="button"
              onClick={() => onOpenCard(safeIndex)}
              aria-label={`查看第 ${safeIndex + 1} 张卡片详情`}
            >
              <span aria-hidden="true">↗</span>
              <small>详情</small>
            </button>
          )}
        </div>
      </div>
      <div
        className="card-stack-controls"
        role="group"
        aria-label="叠放卡片切换"
      >
        <button
          className="card-stack-nav is-previous"
          type="button"
          onClick={showPrevious}
          aria-label={`查看上一张卡片，当前第 ${safeIndex + 1} 张，共 ${cards.length} 张`}
        >
          <i aria-hidden="true">←</i>
          上一张
        </button>
        <span className="card-stack-position" aria-hidden="true">
          {safeIndex + 1} / {cards.length}
        </span>
        <button
          className="card-stack-nav is-next"
          type="button"
          onClick={showNext}
          aria-label={`查看下一张卡片，当前第 ${safeIndex + 1} 张，共 ${cards.length} 张`}
        >
          下一张
          <i aria-hidden="true">→</i>
        </button>
        <span className="card-stack-live" aria-live="polite" aria-atomic="true">
          当前第 {safeIndex + 1} 张，共 {cards.length} 张
        </span>
      </div>
    </div>
  );
}

function RouteQuickPeek({
  details,
  meta,
  onClose,
  onManage,
}: {
  details: ResourceDetails | null;
  meta: RoutePreviewMeta | null;
  onClose: () => void;
  onManage: (details: ResourceDetails) => void;
}) {
  if (!details) return null;

  return (
    <aside
      className="route-quick-peek glass-panel"
      data-card-effect={cardEffectForId(details.id)}
      aria-label={`${details.title} 摘要`}
    >
      <span className="route-quick-peek-fx" aria-hidden="true"><i /><i /><i /></span>
      <span className="route-quick-peek-orb" aria-hidden="true"><i /></span>
      <div>
        <small>已选线路 · {meta?.typeLabel || details.subtitle}</small>
        <strong>{meta?.title || details.title.replace(/ 使用说明$/, "")}</strong>
        <p>{meta?.supportingLabel || details.subtitle}</p>
      </div>
      <div className="route-quick-peek-actions">
        <button type="button" onClick={() => onManage(details)}>
          资料 <span aria-hidden="true">›</span>
        </button>
        <button type="button" onClick={onClose} aria-label="关闭线路摘要">
          ×
        </button>
      </div>
    </aside>
  );
}

function RouteHomeConnectionCard({
  label,
  connected,
  connecting,
  ip,
  organization,
  asn,
  used,
  remaining,
  total,
  latency,
  download,
  upload,
  onConnect,
}: {
  label: string;
  connected: boolean;
  connecting: boolean;
  ip: string;
  organization: string;
  asn: string;
  used: string;
  remaining: string;
  total: string;
  latency: string;
  download: string;
  upload: string;
  onConnect: () => void;
}) {
  const stateLabel = connected ? "已连接" : connecting ? "连接中" : "尚未连接";

  return (
    <section
      className={`route-home-connection ${connected ? "is-connected" : ""} ${connecting ? "is-connecting" : ""}`}
      aria-label="当前连接"
    >
      <header>
        <span>
          <small>当前连接</small>
          <strong>{label}</strong>
          <em>{stateLabel}</em>
        </span>
        <button type="button" onClick={onConnect}>
          {connecting ? "连接中" : "连接"}
        </button>
      </header>
      {(connected || connecting) && (
        <div className="route-home-connection-details">
          <span><small>出口 IP</small><strong>{ip}</strong></span>
          <span><small>机构</small><strong>{organization}</strong></span>
          <span><small>ASN</small><strong>{asn}</strong></span>
          <span><small>延迟</small><strong>{latency}</strong></span>
          <span><small>下载</small><strong>{download}</strong></span>
          <span><small>上传</small><strong>{upload}</strong></span>
          <footer>
            <span>已用 <strong>{used}</strong></span>
            <span>剩余 <strong>{remaining}</strong> / 总 <strong>{total}</strong></span>
          </footer>
        </div>
      )}
    </section>
  );
}

function RouteDebugHome({
  counts,
  connection,
  onOpenCategory,
  onImport,
}: {
  counts: Record<ResourceCategory, number>;
  connection: Parameters<typeof RouteHomeConnectionCard>[0];
  onOpenCategory: (category: ResourceCategory) => void;
  onImport: () => void;
}) {
  const entries: Array<{
    id: ResourceCategory;
    label: string;
    status: string;
  }> = [
    { id: "residential", label: "住宅 IP", status: `${counts.residential} 项` },
    { id: "isp", label: "ISP", status: `${counts.isp} 项` },
    { id: "vps", label: "VPS", status: `${counts.vps} 项` },
    { id: "vpn", label: "VPN", status: `${counts.vpn} 项` },
    { id: "subscription", label: "长期订阅", status: `${counts.subscription} 项` },
  ];
  const totalCount = entries.reduce((sum, entry) => sum + counts[entry.id], 0);

  return (
    <section className="route-debug-home" aria-label="天下无敌调试版线路主页">
      <header className="route-debug-brand">
        <span>
          <strong>天下无敌</strong>
          <small>统一线路中心 · txwd</small>
        </span>
        <i aria-hidden="true">天</i>
      </header>
      <RouteHomeConnectionCard {...connection} />
      <section className="route-debug-sync" aria-label="资源同步状态">
        <span>
          <strong>资源同步</strong>
          <small>当前显示 {totalCount} 项账号可见资源</small>
        </span>
        <b>当前数据</b>
        <p>仅同步名称、分类和协议元数据；服务端不会下发原始连接或密钥。</p>
      </section>
      <header className="route-debug-section-heading">
        <strong>线路</strong>
        <button type="button" onClick={onImport}>导入连接</button>
      </header>
      <div className="route-debug-category-grid" aria-label="网络资源入口">
        {entries.map((entry) => (
          <button
            className="route-debug-category-card"
            key={entry.id}
            type="button"
            onClick={() => onOpenCategory(entry.id)}
            aria-label={`查看${entry.label}，共 ${counts[entry.id]} 项`}
          >
            <span aria-hidden="true">✦</span>
            <span>
              <strong>{entry.label}</strong>
              <small>{entry.status}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function RouteCategoryHeader({
  category,
  count,
  onBack,
}: {
  category: ResourceCategory;
  count: number;
  onBack: () => void;
}) {
  const item = ROUTE_FILTER_ITEMS.find((entry) => entry.id === category);
  const descriptions: Record<ResourceCategory, string> = {
    residential: "出口护照 · 轮换住宅资源",
    isp: "固定出口 · 前置路径",
    vps: "运行状态 · 配置与三网检测",
    vpn: "国家目录 · 高密度节点",
    subscription: "续费时间线 · 付款记录",
  };
  return (
    <header className={`route-category-page-header is-${category}`}>
      <button type="button" className="route-category-back" onClick={onBack} aria-label="返回线路">
        <span aria-hidden="true">‹</span>
      </button>
      <span className="route-category-page-icon" aria-hidden="true">{item?.icon ?? "✦"}</span>
      <div>
        <small>{descriptions[category]}</small>
        <strong>{item?.label ?? RESOURCE_CATEGORY_LABELS[category]}</strong>
      </div>
      <span className="route-category-page-count">{count}</span>
    </header>
  );
}

type ResidentialNodePageItem = {
  id: string;
  name: string;
  provider: string;
  identity: string;
  flag: string;
  status: string;
  statusTone: "good" | "waiting" | "warning";
  typeLabel: string;
  remaining: string;
  quotaLabel: string;
  percent: number | null;
};

type IspNodePageItem = {
  id: string;
  name: string;
  provider: string;
  ip: string;
  location: string;
  asn: string;
  owner: string;
  status: string;
  protocol: string;
  frontLabel: string;
  planLabel: string;
};

type VpsNodePageItem = {
  id: string;
  name: string;
  provider: string;
  location: string;
  ip: string;
  status: string;
  online: boolean;
  cpu: string;
  traffic: string;
};

type VpnNodePageItem = {
  id: string;
  name: string;
  provider: string;
  typeLabel: string;
  primaryLabel: string;
  primaryValue: string;
  secondaryLabel: string;
  secondaryValue: string;
  country: string;
  flag: string;
};

type SubscriptionNodePageItem = {
  id: string;
  name: string;
  status: string;
  period: string;
  purpose: string;
  billing: string;
  renewal: string;
};

function nodeFlagFor(value: string) {
  const text = value.toLocaleLowerCase("zh-CN");
  if (/美国|united states|los angeles|洛杉矶|new york|纽约/.test(text)) return "🇺🇸";
  if (/日本|japan|东京|tokyo/.test(text)) return "🇯🇵";
  if (/英国|united kingdom|london|伦敦/.test(text)) return "🇬🇧";
  if (/德国|germany|frankfurt|法兰克福/.test(text)) return "🇩🇪";
  if (/新加坡|singapore/.test(text)) return "🇸🇬";
  if (/香港|hong kong/.test(text)) return "🇭🇰";
  if (/加拿大|canada/.test(text)) return "🇨🇦";
  if (/澳大利亚|australia|悉尼|sydney/.test(text)) return "🇦🇺";
  return "◎";
}

function residentialFlagFor(location: string) {
  if (!location.trim()) return "⌂";
  const flag = nodeFlagFor(location);
  return flag === "◎" ? "⌂" : flag;
}

function residentialTypeFor(value: string) {
  const type = value.trim();
  if (/轮换|旋转/i.test(type) && /住宅|residential/i.test(type)) {
    return "轮换住宅";
  }
  return type || "住宅 IP";
}

function verifiedCustomRemaining(
  item: Pick<CustomResource, "primaryLabel" | "primaryValue" | "secondaryLabel" | "secondaryValue">,
) {
  return [
    [item.primaryLabel, item.primaryValue],
    [item.secondaryLabel, item.secondaryValue],
  ].find(([label, value]) => /剩余|可用|余额|remaining/i.test(label) && value.trim());
}

const RESIDENTIAL_QA_STRESS =
  process.env.NODE_ENV !== "production" &&
  process.env.NEXT_PUBLIC_TXWD_RESIDENTIAL_QA === "stress";

function nodeCountryFor(value: string) {
  const text = value.toLocaleLowerCase("zh-CN");
  if (/美国|united states|los angeles|洛杉矶|new york|纽约/.test(text)) return "美国";
  if (/日本|japan|东京|tokyo/.test(text)) return "日本";
  if (/英国|united kingdom|london|伦敦/.test(text)) return "英国";
  if (/德国|germany|frankfurt|法兰克福/.test(text)) return "德国";
  if (/新加坡|singapore/.test(text)) return "新加坡";
  if (/香港|hong kong/.test(text)) return "香港";
  if (/加拿大|canada/.test(text)) return "加拿大";
  if (/澳大利亚|australia|悉尼|sydney/.test(text)) return "澳大利亚";
  return "其他节点";
}

function SwipeNodeActions({
  children,
  enabled = true,
  onQr,
  onDelete,
}: {
  children: ReactNode;
  enabled?: boolean;
  onQr: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="swipe-node node-action-shell">
      {enabled && (
        <details className="node-overflow-menu" onClick={(event) => event.stopPropagation()}>
          <summary aria-label="打开节点操作菜单">⋯</summary>
          <div>
            <button type="button" onClick={onQr}>二维码</button>
            <button type="button" className="is-delete" onClick={onDelete}>删除</button>
          </div>
        </details>
      )}
      <div className="swipe-node-content">
        {children}
      </div>
    </div>
  );
}

function ResidentialNodesPage({
  nodes,
  onBack,
  onOpen,
  onQr,
  onDelete,
}: {
  nodes: ResidentialNodePageItem[];
  onBack: () => void;
  onOpen: (id: string) => void;
  onQr: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <section className="node-page residential-node-page" aria-label="住宅 IP 节点">
      <span className="residential-page-atmosphere" aria-hidden="true" />
      <header className="node-page-title residential-page-title">
        <small>天下无敌</small>
        <h2>住宅 IP</h2>
        <p>{nodes.length} 个出口</p>
        <button type="button" onClick={onBack} aria-label="返回线路">‹</button>
      </header>
      {nodes.length ? (
        <div className="residential-node-grid">
          {nodes.map((node, index) => (
            <SwipeNodeActions
              key={node.id}
              enabled={node.id.startsWith("custom_")}
              onQr={() => onQr(node.id)}
              onDelete={() => onDelete(node.id)}
            >
            <button
              className={`residential-node-passport is-layout-${index % 4}`}
              data-ornament={index % 2 === 0 ? "fluid" : "constellation"}
              type="button"
              onClick={() => onOpen(node.id)}
              aria-label={`打开 ${node.name} 住宅出口控制台`}
            >
              <span className="residential-passport-surface" aria-hidden="true" />
              <span className="residential-node-stars" aria-hidden="true" />
              <span className="residential-node-art" aria-hidden="true">
                <i /><i /><i /><i />
              </span>
              <header className="residential-node-mark">
                <span className="residential-node-flag" aria-hidden="true">{node.flag}</span>
              </header>
              <strong className="residential-node-identity" title={node.identity}>{node.identity}</strong>
              <span className="residential-node-provider-row">
                <small title={node.provider}>{node.provider}</small>
                <span className="residential-node-state" data-tone={node.statusTone}>
                  <i />{node.status}
                </span>
              </span>
              <em className="residential-node-type">{node.typeLabel}</em>
              <span className="residential-node-breathing" aria-hidden="true" />
              <footer className="residential-node-quota">
                <small>{node.quotaLabel}</small>
                {node.percent !== null && (
                  <span className="residential-node-meter" aria-label={`剩余比例 ${Math.round(node.percent)}%`}>
                    <i style={{ width: `${node.percent}%` }} />
                  </span>
                )}
                <strong>{node.remaining === "待同步" ? "待同步" : `剩余 ${node.remaining}`}</strong>
              </footer>
            </button>
            </SwipeNodeActions>
          ))}
        </div>
      ) : (
        <NodePageEmpty title="还没有住宅出口" />
      )}
    </section>
  );
}

function IspNodesPage({
  nodes,
  onBack,
  onOpen,
  onConfigure,
  onQr,
  onDelete,
}: {
  nodes: IspNodePageItem[];
  onBack: () => void;
  onOpen: (id: string) => void;
  onConfigure: (id: string) => void;
  onQr: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <section className="isp-node-page" aria-label="ISP 静态出口">
      <header className="isp-node-page-title">
        <button type="button" onClick={onBack} aria-label="返回线路">‹</button>
        <div>
          <small>LINE / STATIC EXIT</small>
          <h2>ISP 静态出口</h2>
          <p>{nodes.length} 个固定出口 · 前置偏好独立保存</p>
        </div>
      </header>
      {nodes.length ? (
        <div className="isp-node-ticket-list">
          {nodes.map((node, index) => (
            <SwipeNodeActions
              key={node.id}
              enabled={node.id.startsWith("custom_")}
              onQr={() => onQr(node.id)}
              onDelete={() => onDelete(node.id)}
            >
            <article className="isp-node-ticket" key={node.id} data-ordinal={index + 1}>
              <span className="isp-node-ticket-glow" aria-hidden="true" />
              <button
                className="isp-node-ticket-main"
                type="button"
                onClick={() => onOpen(node.id)}
                aria-label={`查看 ${node.name} 资料`}
              >
                <span className="isp-node-ticket-mark" aria-hidden="true">ISP</span>
                <span className="isp-node-ticket-copy">
                  <small>STATIC TERMINAL · {String(index + 1).padStart(2, "0")}</small>
                  <strong title={node.name}>{node.name}</strong>
                  <em><i />{node.status} · {node.protocol}</em>
                </span>
                <span className="isp-node-ticket-end">
                  <small>出口</small>
                  <strong>{node.ip || "待探针"}</strong>
                  <i aria-hidden="true">›</i>
                </span>
              </button>
              <div className="isp-node-ticket-meta">
                <span><small>ASN / 机构</small><strong title={`${node.asn || "待检测"} · ${node.owner || "资料待补充"}`}>{node.asn || "待检测"} · {node.owner || "资料待补充"}</strong></span>
                <span><small>前置偏好</small><strong title={node.frontLabel}>{node.frontLabel}</strong></span>
                <button type="button" onClick={() => onConfigure(node.id)}>前置偏好</button>
              </div>
            </article>
            </SwipeNodeActions>
          ))}
        </div>
      ) : (
        <NodePageEmpty title="还没有静态 ISP 出口" />
      )}
      <p className="isp-node-page-note">固定出口信息以供应商资料为准；位置、质量和风险仅在当前出口探针完成后显示。</p>
    </section>
  );
}

function VpnNodesPage({
  nodes,
  onBack,
  query,
  onQueryChange,
  onConnect,
  onDetails,
  onQr,
  onDelete,
}: {
  nodes: VpnNodePageItem[];
  onBack: () => void;
  query: string;
  onQueryChange: (value: string) => void;
  onConnect: (id: string) => void;
  onDetails: (id: string) => void;
  onQr: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => {
    const grouped = new Map<string, VpnNodePageItem[]>();
    for (const node of nodes) {
      const existing = grouped.get(node.country) ?? [];
      existing.push(node);
      grouped.set(node.country, existing);
    }
    return [...grouped.entries()].map(([country, items]) => ({
      country,
      flag: items[0]?.flag ?? "◎",
      items,
    }));
  }, [nodes]);

  return (
    <section className="node-page vpn-node-page" aria-label="VPN 节点目录">
      <header className="node-page-title">
        <small>天 下 无 敌</small>
        <h2>VPN</h2>
        <p>{nodes.length} 个节点</p>
        <button type="button" onClick={onBack} aria-label="返回线路">返回</button>
      </header>
      <div className="vpn-node-tools">
        <label>
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="搜索国家、城市、服务商或节点"
            aria-label="搜索 VPN 节点"
          />
        </label>
        <span>{nodes.length}</span>
      </div>
      {groups.length ? (
        <div className="vpn-country-groups">
          {groups.map((group, index) => {
            const isCollapsed = collapsed[group.country] ?? index !== 0;
            return (
              <section className="vpn-country-group" key={group.country} data-open={!isCollapsed}>
                <button
                  type="button"
                  className="vpn-country-heading"
                  onClick={() => setCollapsed((current) => ({
                    ...current,
                    [group.country]: !isCollapsed,
                  }))}
                  aria-expanded={!isCollapsed}
                >
                  <span aria-hidden="true">{group.flag}</span>
                  <strong>{group.country}</strong>
                  <small>{group.items.length}</small>
                  <i aria-hidden="true">⌄</i>
                </button>
                {!isCollapsed && (
                  <div className="vpn-node-rows">
                    {group.items.map((node) => (
                      <SwipeNodeActions
                        key={node.id}
                        onQr={() => onQr(node.id)}
                        onDelete={() => onDelete(node.id)}
                      >
                      <article className="vpn-node-row" key={node.id}>
                        <button
                          className="vpn-node-connect"
                          type="button"
                          onClick={() => onConnect(node.id)}
                          aria-label={`连接 ${node.name}`}
                        >
                          <span className="vpn-node-flag" aria-hidden="true">{node.flag}</span>
                          <span>
                            <strong title={node.name}>{node.name}</strong>
                            <small>{node.typeLabel || node.provider || "VPN 节点"}</small>
                          </span>
                          <em>{node.primaryValue || node.secondaryValue || "资料待补充"}</em>
                          <i aria-hidden="true">连接</i>
                        </button>
                        <button
                          className="vpn-node-details"
                          type="button"
                          onClick={() => onDetails(node.id)}
                          aria-label={`查看 ${node.name} 资料`}
                        >
                          资料
                        </button>
                      </article>
                      </SwipeNodeActions>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      ) : query ? (
        <NodePageEmpty title="没有匹配的 VPN 节点" action="清除搜索" onClick={() => onQueryChange("")} />
      ) : (
        <NodePageEmpty title="还没有 VPN 节点" />
      )}
    </section>
  );
}

function VpsNodesPage({
  nodes,
  onBack,
  onConnect,
  onDetails,
  onMonitor,
  onQr,
  onDelete,
}: {
  nodes: VpsNodePageItem[];
  onBack: () => void;
  onConnect: (id: string) => void;
  onDetails: (id: string) => void;
  onMonitor: (id: string) => void;
  onQr: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <section className="node-page vps-node-page" aria-label="VPS 基础设施">
      <header className="node-page-title">
        <small>天 下 无 敌</small>
        <h2>基础设施</h2>
        <p>{nodes.length} 台服务器</p>
        <button type="button" onClick={onBack} aria-label="返回线路">返回</button>
      </header>
      {nodes.length ? (
        <div className="vps-server-stack" aria-label="VPS 服务器列表">
            {nodes.map((node) => (
              <SwipeNodeActions
                key={node.id}
                enabled={node.id.startsWith("custom_")}
                onQr={() => onQr(node.id)}
                onDelete={() => onDelete(node.id)}
              >
              <article className="vps-infrastructure-slot" key={node.id}>
                <button
                  className="vps-infrastructure-card"
                  type="button"
                  onClick={() => onConnect(node.id)}
                  aria-label={`连接 ${node.name}`}
                >
                  <span className="vps-infrastructure-spark" aria-hidden="true"><i /><i /><i /></span>
                  <span className="vps-infrastructure-orb" aria-hidden="true">▤</span>
                  <strong title={node.name}>{node.name}</strong>
                  <span className="vps-infrastructure-state" data-online={node.online ? "true" : "false"}>
                    <i />{node.status}
                  </span>
                  <small>{node.ip || node.location || node.provider || "资料待补充"}</small>
                  <div className="vps-infrastructure-metrics">
                    <span><small>CPU</small><strong>{node.cpu}</strong></span>
                    <span><small>今日流量</small><strong>{node.traffic}</strong></span>
                  </div>
                  <span className="vps-infrastructure-flow" aria-hidden="true"><i /><i /><i /></span>
                </button>
                <button
                  className="vps-infrastructure-details"
                  type="button"
                  onClick={() => onDetails(node.id)}
                  aria-label={`查看 ${node.name} 资料`}
                >
                  资料
                </button>
                <button
                  className="vps-infrastructure-monitor"
                  type="button"
                  onClick={() => onMonitor(node.id)}
                  aria-label={`查看 ${node.name} 监控`}
                >
                  监控
                </button>
              </article>
              </SwipeNodeActions>
            ))}
        </div>
      ) : (
        <NodePageEmpty title="还没有 VPS 服务器" />
      )}
    </section>
  );
}

function SubscriptionNodesPage({
  nodes,
  onBack,
  onOpen,
}: {
  nodes: SubscriptionNodePageItem[];
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  return (
    <section className="subscription-node-page" aria-label="长期订阅档案">
      <header className="subscription-node-page-title">
        <button type="button" onClick={onBack} aria-label="返回线路">‹</button>
        <div>
          <small>PRIVATE SERVICES</small>
          <h2>长期订阅</h2>
          <p>{nodes.length} 项已记录服务</p>
        </div>
      </header>
      {nodes.length ? (
        <div className="subscription-ledger" aria-label="长期订阅时间与账单记录">
          <span className="subscription-ledger-rail" aria-hidden="true" />
          {nodes.map((node, index) => (
            <button
              className="subscription-ledger-entry"
              key={node.id}
              type="button"
              data-ordinal={String(index + 1).padStart(2, "0")}
              onClick={() => onOpen(node.id)}
              aria-label={`查看 ${node.name} 资料`}
            >
              <span className="subscription-ledger-point" aria-hidden="true"><i /></span>
              <span className="subscription-ledger-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <span className="subscription-ledger-copy">
                <small>{node.status}</small>
                <strong title={node.name}>{node.name}</strong>
                <em title={node.purpose}>{node.purpose}</em>
              </span>
              <span className="subscription-ledger-facts">
                <span><small>周期</small><strong>{node.period}</strong></span>
                <span><small>计费</small><strong>{node.billing}</strong></span>
                <span><small>续费</small><strong>{node.renewal}</strong></span>
              </span>
              <i className="subscription-ledger-arrow" aria-hidden="true">›</i>
            </button>
          ))}
        </div>
      ) : (
        <NodePageEmpty title="还没有长期订阅记录" />
      )}
      <p className="subscription-node-page-note">这里记录周期、计费与管理入口；不显示 IP 质量或代理评分。</p>
    </section>
  );
}

function NodePageEmpty({
  title,
  action,
  onClick,
}: {
  title: string;
  action?: string;
  onClick?: () => void;
}) {
  return (
    <article className="node-page-empty">
      <span aria-hidden="true">✦</span>
      <strong>{title}</strong>
      {action && onClick && <button type="button" onClick={onClick}>{action}</button>}
    </article>
  );
}

function detailsFromCustom(item: CustomResource): ResourceDetails {
  return {
    id: item.id,
    category: item.category,
    title: `${item.name} 使用说明`,
    subtitle: item.typeLabel || RESOURCE_CATEGORY_LABELS[item.category],
    note: item.note,
    purchaseUrl: item.purchaseUrl || undefined,
    purchaseLabel: item.purchaseUrl ? "打开购买或管理页面" : "",
    accountLabel:
      item.category === "vps"
        ? "SSH 账号"
        : item.category === "isp"
          ? "连接账号"
          : "网站账号",
    billingTitle:
      item.category === "subscription" ? "长期订阅" : "续费资料",
    isLongTerm: item.category === "subscription",
    subscriptionCycle:
      item.category === "subscription" ? item.primaryValue : undefined,
  };
}

function sampleDelta(
  previous: TrafficHistoryPoint,
  current: TrafficHistoryPoint,
) {
  if (
    previous.usedGb !== null &&
    current.usedGb !== null &&
    current.usedGb >= previous.usedGb
  ) {
    return current.usedGb - previous.usedGb;
  }
  if (
    previous.remainingGb !== null &&
    current.remainingGb !== null &&
    previous.remainingGb >= current.remainingGb
  ) {
    return previous.remainingGb - current.remainingGb;
  }
  return 0;
}

function buildTrafficView(history: TrafficHistoryPoint[]) {
  const today = new Date();
  const isToday = (value: string) => {
    const date = new Date(value);
    return (
      date.getFullYear() === today.getFullYear() &&
      date.getMonth() === today.getMonth() &&
      date.getDate() === today.getDate()
    );
  };
  const points = history.filter((point) => isToday(point.recordedAt));
  const groups = new Map<string, TrafficHistoryPoint[]>();
  for (const point of points) {
    const group = groups.get(point.source) ?? [];
    group.push(point);
    groups.set(point.source, group);
  }

  const bars = Array.from({ length: 12 }, () => 0);
  const providers: Array<{ source: string; usedGb: number }> = [];
  const events: Array<{
    source: string;
    usedGb: number;
    recordedAt: string;
  }> = [];
  let total = 0;
  for (const [source, recordedValues] of groups) {
    // 服务商历史记录不保证按时间返回。与按日统计使用同一时间顺序，
    // 避免顶部“今日已用”和选中日期柱图出现不同的增量。
    const values = [...recordedValues].sort(
      (left, right) =>
        new Date(left.recordedAt).getTime() -
        new Date(right.recordedAt).getTime(),
    );
    let used = 0;
    for (let index = 1; index < values.length; index += 1) {
      const delta = sampleDelta(values[index - 1], values[index]);
      used += delta;
      if (delta > 0) {
        events.push({
          source,
          usedGb: delta,
          recordedAt: values[index].recordedAt,
        });
      }
      const hour = new Date(values[index].recordedAt).getHours();
      bars[Math.min(11, Math.floor(hour / 2))] += delta;
    }
    total += used;
    providers.push({ source, usedGb: used });
  }
  events.sort(
    (left, right) =>
      new Date(right.recordedAt).getTime() -
      new Date(left.recordedAt).getTime(),
  );
  return { total, bars, providers, events };
}

function buildVpsTrafficView(
  history: VpsTelemetryResponse["history"],
) {
  const bars = Array.from({ length: 12 }, () => 0);
  let total = 0;
  for (const point of history) {
    const date = new Date(point.recordedAt);
    const value = Math.max(0, point.usedGb);
    total += value;
    bars[Math.min(11, Math.floor(date.getHours() / 2))] += value;
  }
  return { total, bars };
}

function recentDayKeys(days = 7) {
  return Array.from({ length: days }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (days - index - 1));
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  });
}

function localDayKey(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function buildResidentialDailyTraffic(
  history: TrafficHistoryPoint[],
): DailyTrafficPoint[] {
  const dayKeys = recentDayKeys();
  const totals = new Map(dayKeys.map((date) => [date, 0]));
  const sources = new Map<string, TrafficHistoryPoint[]>();
  for (const point of history) {
    const points = sources.get(point.source) ?? [];
    points.push(point);
    sources.set(point.source, points);
  }
  for (const points of sources.values()) {
    points.sort(
      (left, right) =>
        new Date(left.recordedAt).getTime() -
        new Date(right.recordedAt).getTime(),
    );
    for (let index = 1; index < points.length; index += 1) {
      const date = localDayKey(points[index].recordedAt);
      if (!totals.has(date)) continue;
      totals.set(
        date,
        (totals.get(date) ?? 0) + sampleDelta(points[index - 1], points[index]),
      );
    }
  }
  return dayKeys.map((date) => ({ date, usedGb: totals.get(date) ?? 0 }));
}

function buildVpsDailyTraffic(
  history: VpsTelemetryResponse["history"],
): DailyTrafficPoint[] {
  const dayKeys = recentDayKeys();
  const totals = new Map(dayKeys.map((date) => [date, 0]));
  for (const point of history) {
    const date = localDayKey(point.recordedAt);
    if (!totals.has(date)) continue;
    totals.set(date, (totals.get(date) ?? 0) + Math.max(0, point.usedGb));
  }
  return dayKeys.map((date) => ({ date, usedGb: totals.get(date) ?? 0 }));
}

function UnifiedTrafficStatistics({
  residentialDaily,
  vpsDaily,
  residentialToday,
  vpsToday,
  remainingGb,
  onOpenResidential,
  onOpenVps,
}: {
  residentialDaily: DailyTrafficPoint[];
  vpsDaily: DailyTrafficPoint[];
  residentialToday: number;
  vpsToday: number;
  remainingGb: number;
  onOpenResidential: () => void;
  onOpenVps: () => void;
}) {
  const days = useMemo(() => {
    const vpsByDate = new Map(vpsDaily.map((item) => [item.date, item.usedGb]));
    return residentialDaily.map((item) => ({
      date: item.date,
      residentialGb: Math.max(0, item.usedGb),
      vpsGb: Math.max(0, vpsByDate.get(item.date) ?? 0),
    }));
  }, [residentialDaily, vpsDaily]);
  const [selectedIndex, setSelectedIndex] = useState(() => Math.max(0, days.length - 1));
  const safeIndex = Math.min(Math.max(0, selectedIndex), Math.max(0, days.length - 1));
  const selected = days[safeIndex] ?? {
    date: localDayKey(new Date().toISOString()),
    residentialGb: 0,
    vpsGb: 0,
  };
  const maxTotal = Math.max(
    0.001,
    ...days.map((day) => day.residentialGb + day.vpsGb),
  );
  const todayTotal = Math.max(0, residentialToday) + Math.max(0, vpsToday);
  const selectedTotal = selected.residentialGb + selected.vpsGb;
  const selectedResidentialShare =
    selectedTotal > 0 ? Math.round((selected.residentialGb / selectedTotal) * 100) : 0;
  const selectedVpsShare =
    selectedTotal > 0 ? Math.round((selected.vpsGb / selectedTotal) * 100) : 0;

  return (
    <section className="unified-statistics" aria-labelledby="traffic-statistics-title">
      <article className="statistics-hero glass-card">
        <header>
          <span>
            <small>TRAFFIC ARCHIVE</small>
            <strong id="traffic-statistics-title">流量使用统计</strong>
          </span>
          <em>本地时间 · 每分钟同步</em>
        </header>
        <div className="statistics-gold-thread" aria-hidden="true">
          <svg viewBox="0 0 100 20" preserveAspectRatio="none">
            <path d="M0 11 C11 2 18 18 29 9 S48 4 58 11 S78 17 100 8" />
            <path d="M0 12 C14 8 22 14 34 9 S52 7 63 11 S82 12 100 9" />
          </svg>
          <i /><i /><i /><i />
        </div>
        <div className="statistics-hero-values">
          <span><small>全部资源 · 今天已用</small><strong>{formatGb(todayTotal)}</strong></span>
          <span><small>住宅剩余</small><strong>{formatGb(remainingGb)}</strong></span>
        </div>
      </article>

      <article className="statistics-week glass-card">
        <header>
          <span><small>LAST 7 DAYS</small><strong>近七日流量</strong></span>
          <span className="statistics-legend" aria-label="图例">
            <i className="is-residential" />住宅 IP
            <i className="is-vps" />VPS
          </span>
        </header>
        <div className="statistics-bars" role="group" aria-label="选择日期查看流量来源">
          {days.map((day, index) => {
            const residentialHeight = (day.residentialGb / maxTotal) * 100;
            const vpsHeight = (day.vpsGb / maxTotal) * 100;
            const total = day.residentialGb + day.vpsGb;
            const date = new Date(`${day.date}T12:00:00`);
            return (
              <button
                type="button"
                className={`${safeIndex === index ? "is-selected" : ""}${total <= 0 ? " is-empty" : ""}`}
                onClick={() => setSelectedIndex(index)}
                aria-pressed={safeIndex === index}
                aria-label={`${day.date}，住宅 ${formatGb(day.residentialGb)}，VPS ${formatGb(day.vpsGb)}`}
                key={day.date}
              >
                {total > 0 ? (
                  <span className="statistics-bar-value">{formatGb(total)}</span>
                ) : (
                  <span className="statistics-bar-value is-empty" aria-hidden="true" />
                )}
                <span className="statistics-bar-stack" aria-hidden="true">
                  <i className="is-vps" style={{ height: `${Math.max(day.vpsGb > 0 ? 4 : 0, vpsHeight)}%` }} />
                  <i className="is-residential" style={{ height: `${Math.max(day.residentialGb > 0 ? 4 : 0, residentialHeight)}%` }} />
                </span>
                <small>{`${date.getMonth() + 1}/${date.getDate()}`}</small>
              </button>
            );
          })}
        </div>

        <section className="statistics-selected-day" aria-live="polite">
          <header>
            <span><small>SELECTED DAY</small><strong>{selected.date} 用量明细</strong></span>
            <em>{formatGb(selectedTotal)}</em>
          </header>
          <div>
            <button type="button" onClick={onOpenResidential}>
              <i className="is-residential" aria-hidden="true" />
              <span><small>住宅 IP</small><strong>{formatGb(selected.residentialGb)}</strong></span>
              <em>
                {selected.residentialGb > 0
                  ? `占当天 ${selectedResidentialShare}% · 查看服务商明细`
                  : "本日无住宅用量"}
              </em>
            </button>
            <button type="button" onClick={onOpenVps}>
              <i className="is-vps" aria-hidden="true" />
              <span><small>VPS</small><strong>{formatGb(selected.vpsGb)}</strong></span>
              <em>
                {selected.vpsGb > 0
                  ? `占当天 ${selectedVpsShare}% · 套餐内流量`
                  : "本日无 VPS 用量"}
              </em>
            </button>
          </div>
          <footer>
            <span>住宅与 VPS 已分开统计</span>
            <strong>合计 {formatGb(selectedTotal)}</strong>
          </footer>
        </section>
      </article>
    </section>
  );
}

function CustomResourceCard({
  item,
  onDetails,
  onEdit,
  connectionAction,
  probeAction,
  controlAction,
}: {
  item: CustomResource;
  onDetails: () => void;
  onEdit: () => void;
  connectionAction?: ReactNode;
  probeAction?: ReactNode;
  controlAction?: ReactNode;
}) {
  const statusLabel =
    item.status === "paused"
      ? "已暂停"
      : item.status === "expired"
        ? "已到期"
        : "使用中";
  return (
    <article
      className={`custom-resource-card glass-card category-${item.category}`}
      data-card-effect={cardEffectForId(item.id)}
    >
      <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
      <div className="resource-topline">
        <span className={`resource-logo custom ${item.category}`} aria-hidden="true">
          {item.name.slice(0, 1).toUpperCase()}
        </span>
        <div>
          <h3 title={item.name}>{item.name}</h3>
          <span className="route-category-chip">
            {item.typeLabel || RESOURCE_CATEGORY_LABELS[item.category]}
          </span>
        </div>
        <span className={`status-pill ${item.status === "active" ? "live" : "snapshot"}`}>
          <i />
          {statusLabel}
        </span>
      </div>

      <div className={`category-resource-glance is-${item.category}`}>
        <span>
          <small>{item.primaryLabel || "主要信息"}</small>
          <strong>{item.primaryValue || "待填写"}</strong>
        </span>
        <span>
          <small>{item.secondaryLabel || "服务商"}</small>
          <strong>{item.secondaryValue || item.provider || "待填写"}</strong>
        </span>
      </div>

      {connectionAction}
      {controlAction}
      {item.category !== "subscription" &&
        (probeAction || (
          <LineQualitySummary
            evidence={
              item.category === "vps"
                ? "服务器在线不等于 IP 纯净"
                : "还没有生成实时检测结果"
            }
          />
        ))}

      <LineDetails>
        {(item.primaryValue || item.secondaryValue) && (
          <div className="resource-hero">
            <div>
              <span>{item.primaryLabel || "主要信息"}</span>
              <strong>{item.primaryValue || "—"}</strong>
            </div>
            <div>
              <span>{item.secondaryLabel || "次要信息"}</span>
              <strong>{item.secondaryValue || "—"}</strong>
            </div>
          </div>
        )}

        {(item.provider || item.priceLabel) && (
          <div className="custom-resource-meta">
            <span>{item.provider || "自定义项目"}</span>
            <strong>{item.priceLabel || "价格未填写"}</strong>
          </div>
        )}

        <div className="card-actions three-actions">
          {item.purchaseUrl ? (
            <a href={item.purchaseUrl} target="_blank" rel="noreferrer">
              打开链接 <span aria-hidden="true">↗</span>
            </a>
          ) : (
            <button type="button" onClick={onEdit}>
              填写链接
            </button>
          )}
          <button type="button" onClick={onDetails}>
            查看说明
          </button>
          <button type="button" onClick={onEdit}>
            编辑
          </button>
        </div>
      </LineDetails>
    </article>
  );
}

export default function Dashboard({
  viewer,
}: {
  viewer: { username: string; isOwner: boolean };
}) {
  // The initial HTML can be served from WebView's short-lived document cache
  // before Next sees the native UA. Apply the runtime class before the first
  // paint after hydration so the Android-safe animation budget always wins.
  useLayoutEffect(() => {
    if (isAndroidAppRuntime()) {
      document.documentElement.classList.add("android-app-runtime");
    }
  }, []);

  const [data, setData] = useState<TrafficResponse>(
    viewer.isOwner
      ? initialData
      : {
          providers: [],
          updatedAt: new Date().toISOString(),
          refreshSeconds: 60,
          history: [],
          activities: [],
        },
  );
  const [vps, setVps] = useState<VpsTelemetryResponse>(initialVps);
  const [customResources, setCustomResources] = useState<CustomResource[]>([]);
  const [archivedBuiltIns, setArchivedBuiltIns] = useState<BuiltInId[]>([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedDetails, setSelectedDetails] =
    useState<ResourceDetails | null>(null);
  const [selectedDetailsPanel, setSelectedDetailsPanel] = useState<
    "details" | "qr" | "delete"
  >("details");
  const [routePreview, setRoutePreview] =
    useState<ResourceDetails | null>(null);
  const [editorCategory, setEditorCategory] =
    useState<ResourceCategory | null>(null);
  const [editorItem, setEditorItem] = useState<CustomResource | null>(null);
  const [pairingOpen, setPairingOpen] = useState(false);
  const [nodeImportOpen, setNodeImportOpen] = useState(false);
  const [vpsMonitorOpen, setVpsMonitorOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [connectionTargetId, setConnectionTargetId] = useState<string | null>(
    null,
  );
  const [preferredConnectionId, setPreferredConnectionId] = useState<
    string | null
  >(null);
  const [residentialProbeResults, setResidentialProbeResults] = useState<
    Record<string, ResidentialProbeSnapshot>
  >({});
  const [residentialControlTarget, setResidentialControlTarget] = useState<
    ResidentialControlTarget | null
  >(null);
  const [frontNodePreferences, setFrontNodePreferences] =
    useState<FrontNodePreferences>(DEFAULT_FRONT_NODE_PREFERENCES);
  const [nativeRates, setNativeRates] = useState<{
    downloadMbps: number | null;
    uploadMbps: number | null;
  }>({ downloadMbps: null, uploadMbps: null });
  const nativeRateSample = useRef<{
    profileId: string;
    downloadBytes: number;
    uploadBytes: number;
    sampledAt: number;
  } | null>(null);
  const [trafficDetailsKind, setTrafficDetailsKind] =
    useState<TrafficDetailsKind | null>(null);
  const [trafficCursor, setTrafficCursor] = useState<
    Record<TrafficDetailsKind, number | null>
  >({ residential: null, vps: null });
  const [primarySection, setPrimarySection] =
    useState<PrimarySection>("routes");
  const [visitedPrimarySections, setVisitedPrimarySections] = useState<
    Set<PrimaryContentSection>
  >(() => new Set<PrimaryContentSection>(["routes"]));
  const [primarySpark, setPrimarySpark] =
    useState<PrimarySection | null>(null);
  const [navEffectSeed, setNavEffectSeed] = useState(0);
  const [navEffectFamily, setNavEffectFamily] = useState(0);
  const [navDragTarget, setNavDragTarget] = useState<number | null>(null);
  const [navPreviewSection, setNavPreviewSection] =
    useState<PrimarySection | null>(null);
  const [wallpaperIndex, setWallpaperIndex] = useState(0);
  const [wallpaperAuto, setWallpaperAuto] = useState(true);
  const [wallpaperInterval, setWallpaperInterval] = useState(
    WALLPAPER_INTERVALS[1].value,
  );
  const [glassIntensity, setGlassIntensity] = useState(58);
  const [meterSkinId, setMeterSkinId] = useState(DEFAULT_METER_SKIN_ID);
  const [cardViewModes, setCardViewModes] = useState<CardViewModes>(
    DEFAULT_CARD_VIEW_MODES,
  );
  const [cardPositions, setCardPositions] = useState<CardPositions>(
    DEFAULT_CARD_POSITIONS,
  );
  const [routeViewMode, setRouteViewMode] =
    useState<RouteViewMode>("orbit");
  const [routeCategory, setRouteCategory] =
    useState<RouteFilter>("all");
  const [routeCollapsed, setRouteCollapsed] =
    useState<RouteCollapsedState>(DEFAULT_ROUTE_COLLAPSED);
  const [trafficUnitMode, setTrafficUnitMode] =
    useState<TrafficUnitMode>("both");
  const [motionMode, setMotionMode] = useState<MotionMode>("rich");
  const [routeCardAwake, setRouteCardAwake] = useState(false);
  const [showTrafficHints, setShowTrafficHints] = useState(true);
  const [activeCategory, setActiveCategory] =
    useState<ResourceCategory>("residential");
  const [cardViewReady, setCardViewReady] = useState(false);
  const [routeViewReady, setRouteViewReady] = useState(false);
  const [pageViewReady, setPageViewReady] = useState(false);
  const [wallpaperReady, setWallpaperReady] = useState(false);
  const [vpnSearch, setVpnSearch] = useState("");
  const primarySparkTimer = useRef<number | null>(null);
  const navGesture = useRef<{
    pointerId: number;
    x: number;
    y: number;
    longPressTimer: number | null;
    previewTimer: number | null;
    longPressed: boolean;
    cancelled: boolean;
    targetIndex: number;
  } | null>(null);
  const navSuppressClick = useRef(false);
  const routeCardAwakeTimer = useRef<number | null>(null);
  const logoutSubmitting = useRef(false);
  const nativeProxy = useNativeProxyBridge(viewer.username);
  const runRouteTransition = useCallback(
    (update: () => void) => {
      const transitionDocument = document as Document & {
        startViewTransition?: (callback: () => void) => {
          finished: Promise<void>;
        };
      };
      if (
        isAndroidAppRuntime() ||
        motionMode !== "rich" ||
        typeof transitionDocument.startViewTransition !== "function"
      ) {
        update();
        return;
      }
      try {
        transitionDocument.startViewTransition(() => {
          flushSync(update);
        });
      } catch {
        update();
      }
    },
    [motionMode],
  );
  const closeDetails = useCallback(
    () => runRouteTransition(() => {
      setSelectedDetails(null);
      setSelectedDetailsPanel("details");
    }),
    [runRouteTransition],
  );
  const currentWallpaper =
    WALLPAPER_ROTATION[wallpaperIndex % WALLPAPER_ROTATION.length];

  const moveWallpaper = useCallback((direction: number) => {
    setWallpaperIndex(
      (index) =>
        (index + direction + WALLPAPER_ROTATION.length) %
        WALLPAPER_ROTATION.length,
    );
  }, []);

  const loadResources = useCallback(async () => {
    try {
      const response = await fetch("/api/resources", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) return;
      const result = (await response.json()) as {
        items?: CustomResource[];
        archivedBuiltIns?: BuiltInId[];
      };
      setCustomResources(result.items ?? []);
      setArchivedBuiltIns(result.archivedBuiltIns ?? []);
    } catch {}
  }, []);

  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const [trafficResponse, vpsResponse] = await Promise.all([
        fetch(quiet ? "/api/traffic" : "/api/traffic?force=1", {
          cache: "no-store",
        }),
        fetch("/api/vps-telemetry", { cache: "no-store" }),
      ]);
      if (!trafficResponse.ok) throw new Error("同步失败");
      setData((await trafficResponse.json()) as TrafficResponse);
      if (vpsResponse.ok) {
        setVps((await vpsResponse.json()) as VpsTelemetryResponse);
      }
      if (!quiet) setMessage("全部数据已更新");
    } catch {
      if (!quiet) setMessage("暂时无法更新，已保留上次数据");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    window.queueMicrotask(() => {
      refresh(true);
      loadResources();
    });
    const timer = window.setInterval(
      () => refresh(true),
      Math.max(60, data.refreshSeconds) * 1000,
    );
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    return () => window.clearInterval(timer);
  }, [data.refreshSeconds, loadResources, refresh]);

  useEffect(() => {
    const idleWindow = window as Window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    let cancelled = false;
    const warmSecondaryScreens = async () => {
      await Promise.allSettled([
        loadBillingCenter(),
        loadIpDetectorWidget(),
        loadNodeImportSheet(),
        loadResourceDetailsSheet(),
        loadResourceEditorSheet(),
        loadTrafficDetailsSheet(),
        loadVpsPairingSheet(),
      ]);
      if (cancelled) return;
    };
    let timeout: number | null = null;
    let idleHandle: number | null = null;
    if (idleWindow.requestIdleCallback) {
      idleHandle = idleWindow.requestIdleCallback(warmSecondaryScreens, {
        timeout: 3200,
      });
    } else {
      timeout = window.setTimeout(warmSecondaryScreens, 1800);
    }
    return () => {
      cancelled = true;
      if (idleHandle !== null) idleWindow.cancelIdleCallback?.(idleHandle);
      if (timeout !== null) window.clearTimeout(timeout);
    };
  }, []);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(""), 3000);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(
    () => () => {
      if (routeCardAwakeTimer.current !== null) {
        window.clearTimeout(routeCardAwakeTimer.current);
      }
    },
    [],
  );

  useEffect(() => {
    const shell = document.querySelector<HTMLElement>(".app-shell");
    if (!shell || !isAndroidAppRuntime()) return;

    let settleTimer: number | null = null;
    const markInteraction = () => {
      shell.classList.add("is-ui-interacting");
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        shell.classList.remove("is-ui-interacting");
        settleTimer = null;
      }, 180);
    };
    const holdInteraction = () => {
      shell.classList.add("is-ui-interacting");
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
    };

    window.addEventListener("scroll", markInteraction, { passive: true });
    shell.addEventListener("pointerdown", holdInteraction, { passive: true });
    window.addEventListener("pointerup", markInteraction, { passive: true });
    window.addEventListener("pointercancel", markInteraction, { passive: true });

    return () => {
      window.removeEventListener("scroll", markInteraction);
      shell.removeEventListener("pointerdown", holdInteraction);
      window.removeEventListener("pointerup", markInteraction);
      window.removeEventListener("pointercancel", markInteraction);
      shell.classList.remove("is-ui-interacting");
      if (settleTimer !== null) window.clearTimeout(settleTimer);
    };
  }, []);

  useEffect(() => {
    let nextModes = DEFAULT_CARD_VIEW_MODES;
    let nextPositions = DEFAULT_CARD_POSITIONS;
    try {
      const stored = window.localStorage.getItem("tianxia_card_views_v1");
      const settings = stored
        ? (JSON.parse(stored) as {
            modes?: Partial<CardViewModes>;
            positions?: Partial<CardPositions>;
          })
        : null;
      if (settings?.modes) {
        nextModes = { ...DEFAULT_CARD_VIEW_MODES };
        for (const category of Object.keys(nextModes) as ResourceCategory[]) {
          const value = settings.modes[category];
          if (value === "stack" || value === "expanded") {
            nextModes[category] = value;
          }
        }
      }
      if (settings?.positions) {
        nextPositions = { ...DEFAULT_CARD_POSITIONS };
        for (const category of Object.keys(nextPositions) as ResourceCategory[]) {
          const value = settings.positions[category];
          if (typeof value === "number" && Number.isFinite(value)) {
            nextPositions[category] = Math.max(0, Math.trunc(value));
          }
        }
      }
    } catch {}
    window.queueMicrotask(() => {
      setCardViewModes(nextModes);
      setCardPositions(nextPositions);
      setCardViewReady(true);
    });
  }, []);

  useEffect(() => {
    if (!cardViewReady) return;
    window.localStorage.setItem(
      "tianxia_card_views_v1",
      JSON.stringify({ modes: cardViewModes, positions: cardPositions }),
    );
  }, [cardPositions, cardViewModes, cardViewReady]);

  useEffect(() => {
    const nextMode: RouteViewMode = "orbit";
    const nextCategory: RouteFilter = "all";
    const nextCollapsed = { ...DEFAULT_ROUTE_COLLAPSED };
    window.queueMicrotask(() => {
      setRouteViewMode(nextMode);
      setRouteCategory(nextCategory);
      setRouteCollapsed(nextCollapsed);
      setRouteViewReady(true);
    });
  }, []);

  useEffect(() => {
    if (!routeViewReady) return;
    window.localStorage.setItem(
      "tianxia_route_layout_v2",
      JSON.stringify({
        mode: routeViewMode === "orbit" ? "orbit" : "list",
        category: routeViewMode === "orbit" ? "all" : routeCategory,
        collapsed: routeCollapsed,
      }),
    );
  }, [routeCategory, routeCollapsed, routeViewMode, routeViewReady]);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem("tianxia_front_node_preferences_v1");
      const parsed = stored
        ? (JSON.parse(stored) as Partial<FrontNodePreferences>)
        : null;
      const normalize = (value: unknown): FrontNodePreference => {
        const record = value as Partial<FrontNodePreference> | null;
        return {
          mode: record?.mode === "manual" ? "manual" : "auto",
          nodeId: typeof record?.nodeId === "string" ? record.nodeId : null,
        };
      };
      if (parsed) {
        window.queueMicrotask(() =>
          setFrontNodePreferences({
            residential: normalize(parsed.residential),
            isp: normalize(parsed.isp),
          }),
        );
      }
    } catch {}
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "tianxia_front_node_preferences_v1",
        JSON.stringify(frontNodePreferences),
      );
    } catch {}
  }, [frontNodePreferences]);

  useEffect(() => {
    let nextCategory: ResourceCategory = "residential";
    try {
      const stored = window.localStorage.getItem("tianxia_page_view_v1");
      const settings = stored
        ? (JSON.parse(stored) as {
            category?: ResourceCategory;
          })
        : null;
      if (
        settings?.category &&
        settings.category in RESOURCE_CATEGORY_LABELS
      ) {
        nextCategory = settings.category;
      }
    } catch {}
    window.queueMicrotask(() => {
      setActiveCategory(nextCategory);
      setPageViewReady(true);
    });
  }, []);

  useEffect(() => {
    if (!pageViewReady) return;
    window.localStorage.setItem(
      "tianxia_page_view_v1",
      JSON.stringify({
        category: activeCategory,
      }),
    );
  }, [
    activeCategory,
    pageViewReady,
  ]);

  useEffect(
    () => () => {
      if (primarySparkTimer.current !== null) {
        window.clearTimeout(primarySparkTimer.current);
      }
      const navTimer = navGesture.current?.longPressTimer;
      if (navTimer !== null && navTimer !== undefined) {
        window.clearTimeout(navTimer);
      }
      const previewTimer = navGesture.current?.previewTimer;
      if (previewTimer !== null && previewTimer !== undefined) {
        window.clearTimeout(previewTimer);
      }
    },
    [],
  );

  useEffect(() => {
    if (
      navDragTarget !== null ||
      navPreviewSection === null ||
      navPreviewSection !== primarySection
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      setNavPreviewSection(null);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [navDragTarget, navPreviewSection, primarySection]);

  useEffect(() => {
    let nextIndex = new Date().getDate() % WALLPAPER_ROTATION.length;
    let nextAuto = true;
    let nextInterval = WALLPAPER_INTERVALS[1].value;
    let nextGlass = 58;
    let nextTrafficUnit: TrafficUnitMode = "both";
    let nextMotionMode: MotionMode = "rich";
    let nextShowTrafficHints = true;
    let nextMeterSkinId = DEFAULT_METER_SKIN_ID;
    try {
      const stored = window.localStorage.getItem(
        "tianxia_appearance_settings_v2",
      );
      const settings = stored
        ? (JSON.parse(stored) as {
            index?: number;
            auto?: boolean;
            interval?: number;
            glass?: number;
            trafficUnit?: TrafficUnitMode;
            motionMode?: MotionMode;
            showTrafficHints?: boolean;
            meterSkinId?: string;
            meterSkinVersion?: number;
          })
        : null;
      if (typeof settings?.index === "number") {
        nextIndex =
          Math.abs(Math.trunc(settings.index)) % WALLPAPER_ROTATION.length;
      }
      if (typeof settings?.auto === "boolean") nextAuto = settings.auto;
      if (
        typeof settings?.interval === "number" &&
        WALLPAPER_INTERVALS.some((item) => item.value === settings.interval)
      ) {
        nextInterval = settings.interval;
      }
      if (typeof settings?.glass === "number") {
        nextGlass = Math.max(0, Math.min(100, Math.round(settings.glass)));
      }
      if (
        settings?.trafficUnit === "both" ||
        settings?.trafficUnit === "auto" ||
        settings?.trafficUnit === "gb"
      ) {
        nextTrafficUnit = settings.trafficUnit;
      }
      if (
        settings?.motionMode === "rich" ||
        settings?.motionMode === "calm" ||
        settings?.motionMode === "still"
      ) {
        nextMotionMode = settings.motionMode;
      }
      if (typeof settings?.showTrafficHints === "boolean") {
        nextShowTrafficHints = settings.showTrafficHints;
      }
      if (
        settings?.meterSkinVersion === 3 &&
        typeof settings?.meterSkinId === "string" &&
        METER_SKINS.some((skin) => skin.id === settings.meterSkinId)
      ) {
        nextMeterSkinId = settings.meterSkinId;
      }
    } catch {}
    window.queueMicrotask(() => {
      setWallpaperIndex(nextIndex);
      setWallpaperAuto(nextAuto);
      setWallpaperInterval(nextInterval);
      setGlassIntensity(nextGlass);
      setTrafficUnitMode(nextTrafficUnit);
      setMotionMode(nextMotionMode);
      setShowTrafficHints(nextShowTrafficHints);
      setMeterSkinId(nextMeterSkinId);
      setWallpaperReady(true);
    });
  }, []);

  useEffect(() => {
    if (!wallpaperReady) return;
    window.localStorage.setItem(
      "tianxia_appearance_settings_v2",
      JSON.stringify({
        index: wallpaperIndex,
        auto: wallpaperAuto,
        interval: wallpaperInterval,
        glass: glassIntensity,
        trafficUnit: trafficUnitMode,
        motionMode,
        showTrafficHints,
        meterSkinId,
        meterSkinVersion: 3,
      }),
    );
  }, [
    glassIntensity,
    motionMode,
    meterSkinId,
    showTrafficHints,
    wallpaperAuto,
    wallpaperIndex,
    wallpaperInterval,
    wallpaperReady,
    trafficUnitMode,
  ]);

  useEffect(() => {
    if (!wallpaperReady) return;
    const idleWindow = window as Window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    let nextImage: HTMLImageElement | null = null;
    let timeout: number | null = null;
    let idleHandle: number | null = null;
    const preloadNext = () => {
      nextImage = new Image();
      nextImage.fetchPriority = "low";
      nextImage.src = `/api/wallpapers/${
        WALLPAPER_ROTATION[
          (wallpaperIndex + 1) % WALLPAPER_ROTATION.length
        ].filename
      }`;
    };
    if (idleWindow.requestIdleCallback) {
      idleHandle = idleWindow.requestIdleCallback(preloadNext, {
        timeout: 2400,
      });
    } else {
      timeout = window.setTimeout(preloadNext, 1400);
    }
    return () => {
      if (idleHandle !== null) idleWindow.cancelIdleCallback?.(idleHandle);
      if (timeout !== null) window.clearTimeout(timeout);
      if (nextImage) nextImage.src = "";
    };
  }, [wallpaperIndex, wallpaperReady]);

  useEffect(() => {
    if (!wallpaperReady || !wallpaperAuto) return;
    const timer = window.setInterval(() => moveWallpaper(1), wallpaperInterval);
    return () => window.clearInterval(timer);
  }, [moveWallpaper, wallpaperAuto, wallpaperInterval, wallpaperReady]);

  const visibleProviders = useMemo(
    () =>
      data.providers.filter(
        (provider) => !archivedBuiltIns.includes(provider.id),
      ),
    [archivedBuiltIns, data.providers],
  );

  const totalRemaining = useMemo(
    () =>
      visibleProviders.reduce(
        (sum, provider) => sum + (provider.remainingGb ?? 0),
        0,
      ),
    [visibleProviders],
  );

  const lowProviders = visibleProviders.filter(
    (provider) =>
      provider.remainingGb !== null && provider.remainingGb < 1,
  );
  const lowCount = lowProviders.length;
  const visibleTrafficHistory = useMemo(() => {
    const visibleIds = new Set(visibleProviders.map((provider) => provider.id));
    return (data.history ?? []).filter((point) =>
      visibleIds.has(point.source as Provider["id"]),
    );
  }, [data.history, visibleProviders]);
  const trafficView = useMemo(
    () => buildTrafficView(visibleTrafficHistory),
    [visibleTrafficHistory],
  );
  const detectorUsage = useMemo(() => {
    const today = new Date();
    const byProvider = new Map<string, number>();
    for (const activity of data.activities ?? []) {
      if (!activity.completedAt) continue;
      const date = new Date(activity.completedAt);
      if (
        date.getFullYear() !== today.getFullYear() ||
        date.getMonth() !== today.getMonth() ||
        date.getDate() !== today.getDate()
      ) {
        continue;
      }
      byProvider.set(
        activity.providerId,
        (byProvider.get(activity.providerId) ?? 0) +
          activity.bytesUsed / 1024 ** 3,
      );
    }
    return byProvider;
  }, [data.activities]);
  const trafficMax = Math.max(...trafficView.bars, 0.0001);
  const residentialDailyTraffic = useMemo(
    () => buildResidentialDailyTraffic(visibleTrafficHistory),
    [visibleTrafficHistory],
  );
  const vpsTrafficView = useMemo(
    () => buildVpsTrafficView(vps.history ?? []),
    [vps.history],
  );
  const vpsDailyTraffic = useMemo(
    () => buildVpsDailyTraffic(vps.history ?? []),
    [vps.history],
  );
  const vpsTrafficMax = Math.max(...vpsTrafficView.bars, 0.0001);
  const vpsPlanPercent = Math.min(
    100,
    Math.max(0, viewer.isOwner ? (vps.todayGb / VPS_PLAN_GB) * 100 : 0),
  );

  const resourcesByCategory = useMemo(() => {
    const result: Record<ResourceCategory, CustomResource[]> = {
      residential: [],
      isp: [],
      vps: [],
      vpn: [],
      subscription: [],
    };
    for (const item of customResources) result[item.category].push(item);
    return result;
  }, [customResources]);

  const visibleVpnResources = useMemo(() => {
    const query = vpnSearch.trim().toLocaleLowerCase("zh-CN");
    if (!query) return resourcesByCategory.vpn;
    return resourcesByCategory.vpn.filter((item) =>
      [
        item.name,
        item.provider,
        item.typeLabel,
        item.primaryValue,
        item.secondaryValue,
      ]
        .join(" ")
        .toLocaleLowerCase("zh-CN")
        .includes(query),
    );
  }, [resourcesByCategory.vpn, vpnSearch]);

  const nativeProxyOptions = useMemo<NativeProxyOption[]>(() => {
    const builtIns: NativeProxyOption[] = [
      ...(viewer.isOwner && !archivedBuiltIns.includes("kookeey")
        ? [
            {
              id: "kookeey",
              label: "Kookeey",
              provider: "Kookeey",
              category: "residential" as const,
            },
          ]
        : []),
      ...(viewer.isOwner && !archivedBuiltIns.includes("dataimpulse")
        ? [
            {
              id: "dataimpulse",
              label: "DataImpulse",
              provider: "DataImpulse",
              category: "residential" as const,
            },
          ]
        : []),
      ...(viewer.isOwner && !archivedBuiltIns.includes("isp")
        ? [
            {
              id: "isp",
              label: "Proxy-Seller ISP",
              provider: "Proxy-Seller",
              category: "isp" as const,
            },
          ]
        : []),
      ...((viewer.isOwner || vps.connected) &&
      !archivedBuiltIns.includes("vps")
        ? [
            {
              id: "vps",
              label: viewer.isOwner ? "美国 · 洛杉矶 VPS" : "我的 VPS",
              provider: viewer.isOwner ? "ZgoCloud" : "VPS",
              category: "vps" as const,
            },
          ]
        : []),
    ];
    const custom = customResources
      .filter(
        (
          item,
        ): item is CustomResource & {
          category: "residential" | "isp" | "vps" | "vpn";
        } =>
          item.category === "residential" ||
          item.category === "isp" ||
          item.category === "vps" ||
          item.category === "vpn",
      )
      .map((item) => ({
        id: item.id,
        label: item.name,
        provider: item.provider || item.name,
        category: item.category,
      }));
    return [...builtIns, ...custom];
  }, [
    archivedBuiltIns,
    customResources,
    viewer.isOwner,
    vps.connected,
  ]);
  const frontNodeChoices = useMemo<FrontNodeChoice[]>(
    () =>
      nativeProxyOptions
        .filter(
          (option) =>
            option.category === "vps" ||
            option.category === "vpn",
        )
        .map((option) => ({
          id: option.id,
          label: option.label,
          typeLabel: option.category === "vps" ? "VPS 前置" : "VPN 前置",
        })),
    [nativeProxyOptions],
  );
  const selectedConnectionOption =
    nativeProxyOptions.find((option) => option.id === connectionTargetId) ??
    null;
  const activeNativeProfileId =
    nativeProxy.status.activeProfile?.id || nativeProxy.status.profileId;
  const refreshNativeProxy = nativeProxy.refresh;
  const nativeReady = nativeProxy.ready;
  const nativeStatusState = nativeProxy.status.state;
  const quickConnectOption =
    nativeProxyOptions.find((option) =>
      nativeProfileMatches(activeNativeProfileId, option.id),
    ) ??
    nativeProxyOptions.find((option) => option.id === preferredConnectionId) ??
    nativeProxyOptions[0] ??
    null;
  const quickProfileMatches = Boolean(
    quickConnectOption &&
      nativeProfileMatches(activeNativeProfileId, quickConnectOption.id),
  );
  // The encrypted Android profile is the source of truth for the live tunnel.
  // A QR-imported profile can have a native owner-scoped id which deliberately
  // differs from the cloud resource id, so id matching must not hide a real
  // system VPN connection from the current-network card.
  const quickConnected = nativeProxy.status.state === "CONNECTED";
  const quickConnecting = nativeProxy.status.state === "CONNECTING";
  const quickProvider = quickConnectOption
    ? data.providers.find((provider) => provider.id === quickConnectOption.id) ??
      null
    : null;
  const quickCustomResource = quickConnectOption
    ? customResources.find((item) => item.id === quickConnectOption.id) ?? null
    : null;
  const quickProbeResult = quickConnectOption
    ? residentialProbeResults[quickConnectOption.id] ?? null
    : null;
  const quickProfile =
    quickConnected || quickConnecting || quickProfileMatches
      ? nativeProxy.status.activeProfile
      : null;
  const quickPlanUsedBytes =
    quickProfile && nativeProxy.capabilities?.exactLocalBytes
      ? nativeProxy.traffic.planBytes
      : null;
  const quickPlanRemainingBytes =
    quickPlanUsedBytes !== null && (quickProfile?.planByteLimit ?? 0) > 0
      ? Math.max(0, (quickProfile?.planByteLimit ?? 0) - quickPlanUsedBytes)
      : null;
  const quickRemainingLabel = quickProvider
    ? formatGb(quickProvider.remainingGb)
    : formatNativeBytes(quickPlanRemainingBytes);
  const quickIpLabel = quickProfile?.host
    ? quickProfile.host
    : !quickConnectOption
    ? "尚未添加节点"
    : quickProbeResult?.ip
      ? quickProbeResult.ip
      : quickConnectOption.id === "isp"
        ? "208.214.164.118"
        : quickConnectOption.id === "vps"
          ? "38.49.59.20"
          : quickCustomResource?.primaryValue ||
            (quickConnectOption.category === "residential"
              ? "等待小探针"
              : "待检测");
  const quickAsnCode = !quickConnectOption
    ? "待配置"
    : quickProbeResult?.asn
      ? quickProbeResult.asn
      : quickConnectOption.id === "isp"
        ? "AS701"
        : quickConnectOption.id === "vps"
          ? "AS8796"
          : "待检测";
  const quickOrganizationLabel = !quickConnectOption
    ? "尚未配置企业信息"
    : quickProbeResult
      ? quickProbeResult.organization ||
        quickProbeResult.company ||
        quickProbeResult.asnOwner ||
        "等待机构识别"
      : quickConnectOption.id === "isp"
        ? "Verizon Business"
        : quickConnectOption.id === "vps"
          ? "FASTNET DATA INC"
          : "等待出口探针";
  const quickOwnershipLabel =
    quickProbeResult?.ownerCompanyRelation ||
    (quickProbeResult?.asnOwner &&
    (quickProbeResult.organization || quickProbeResult.company)
      ? quickProbeResult.asnOwner.toLowerCase() ===
        (quickProbeResult.organization || quickProbeResult.company)?.toLowerCase()
        ? "企业与 ASN 所有者一致"
        : "企业与 ASN 所有者待核验"
      : "机构信息待检测");
  const quickUsedGb =
    quickPlanUsedBytes !== null
      ? quickPlanUsedBytes / 1024 ** 3
      : quickProvider
        ? quickProvider.usedGb ??
          (quickProvider.totalGb !== null && quickProvider.remainingGb !== null
            ? Math.max(0, quickProvider.totalGb - quickProvider.remainingGb)
            : null)
        : quickConnectOption?.id === "vps" && vps.connected
          ? vps.todayGb
          : null;
  const quickTotalGb = quickProvider
    ? quickProvider.totalGb ??
      (quickUsedGb !== null && quickProvider.remainingGb !== null
        ? quickUsedGb + quickProvider.remainingGb
        : null)
    : quickConnectOption?.id === "vps" && viewer.isOwner
      ? VPS_PLAN_GB
      : quickProfile?.planByteLimit
        ? quickProfile.planByteLimit / 1024 ** 3
        : null;
  const quickLiquidPercent =
    quickUsedGb !== null && quickTotalGb !== null && quickTotalGb > 0
      ? Math.min(100, Math.max(2, (quickUsedGb / quickTotalGb) * 100))
      : 0;
  const quickPurityScore =
    typeof quickProbeResult?.purityScore === "number"
      ? Math.round(quickProbeResult.purityScore)
      : null;
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(
        "tianxia_preferred_connection_v1",
      );
      if (stored) {
        window.queueMicrotask(() => setPreferredConnectionId(stored));
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!preferredConnectionId) return;
    try {
      window.localStorage.setItem(
        "tianxia_preferred_connection_v1",
        preferredConnectionId,
      );
    } catch {}
  }, [preferredConnectionId]);
  useEffect(() => {
    if (
      primarySection !== "routes" ||
      !nativeReady
    ) {
      return;
    }
    void refreshNativeProxy(activeNativeProfileId);
    const timer = window.setInterval(
      () => void refreshNativeProxy(activeNativeProfileId),
      nativeStatusState === "CONNECTED" ? 3_000 : 1_000,
    );
    return () => window.clearInterval(timer);
  }, [
    activeNativeProfileId,
    nativeReady,
    nativeStatusState,
    primarySection,
    refreshNativeProxy,
  ]);

  useEffect(() => {
    if (
      nativeProxy.status.state !== "CONNECTED" ||
      !activeNativeProfileId ||
      !nativeProxy.capabilities?.exactLocalBytes
    ) {
      nativeRateSample.current = null;
      const frame = window.requestAnimationFrame(() => {
        setNativeRates({ downloadMbps: null, uploadMbps: null });
      });
      return () => window.cancelAnimationFrame(frame);
    }
    const sampledAt = Date.parse(nativeProxy.traffic.updatedAt) || Date.now();
    const next = {
      profileId: activeNativeProfileId,
      downloadBytes: nativeProxy.traffic.downloadBytes,
      uploadBytes: nativeProxy.traffic.uploadBytes,
      sampledAt,
    };
    const previous = nativeRateSample.current;
    nativeRateSample.current = next;
    if (
      !previous ||
      previous.profileId !== next.profileId ||
      next.sampledAt <= previous.sampledAt ||
      next.downloadBytes < previous.downloadBytes ||
      next.uploadBytes < previous.uploadBytes
    ) {
      const frame = window.requestAnimationFrame(() => {
        setNativeRates({ downloadMbps: null, uploadMbps: null });
      });
      return () => window.cancelAnimationFrame(frame);
    }
    const seconds = (next.sampledAt - previous.sampledAt) / 1000;
    if (seconds < 0.5) return;
    const frame = window.requestAnimationFrame(() => {
      setNativeRates({
        downloadMbps:
          ((next.downloadBytes - previous.downloadBytes) * 8) /
          seconds /
          1_000_000,
        uploadMbps:
          ((next.uploadBytes - previous.uploadBytes) * 8) /
          seconds /
          1_000_000,
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    activeNativeProfileId,
    nativeProxy.capabilities?.exactLocalBytes,
    nativeProxy.status.state,
    nativeProxy.traffic.downloadBytes,
    nativeProxy.traffic.updatedAt,
    nativeProxy.traffic.uploadBytes,
  ]);

  const counts = {
    residential:
      Number(viewer.isOwner && !archivedBuiltIns.includes("kookeey")) +
      Number(viewer.isOwner && !archivedBuiltIns.includes("dataimpulse")) +
      resourcesByCategory.residential.length,
    isp:
      Number(viewer.isOwner && !archivedBuiltIns.includes("isp")) +
      resourcesByCategory.isp.length,
    vps:
      Number(
        (viewer.isOwner || vps.connected) &&
          !archivedBuiltIns.includes("vps"),
      ) +
      resourcesByCategory.vps.length,
    vpn: resourcesByCategory.vpn.length,
    subscription:
      Number(viewer.isOwner && !archivedBuiltIns.includes("cloudflare")) +
      resourcesByCategory.subscription.length,
  };

  const activeMeterSkin = meterSkinById(meterSkinId);
  const activeMeterSkinIndex = Math.max(
    0,
    METER_SKINS.findIndex((skin) => skin.id === activeMeterSkin.id),
  );
  const meterSkinStyle = {
    "--meter-fill-a": activeMeterSkin.fillA,
    "--meter-fill-b": activeMeterSkin.fillB,
    "--meter-fill-c": activeMeterSkin.fillC,
    "--meter-track": activeMeterSkin.track,
    "--meter-glow": activeMeterSkin.glow,
    "--meter-particle": activeMeterSkin.particle,
    "--meter-front": activeMeterSkin.front,
    "--meter-height": `${activeMeterSkin.height}px`,
    "--meter-duration": `${activeMeterSkin.duration}s`,
  } as CSSProperties;
  const moveMeterSkin = (direction: number) => {
    const nextIndex =
      (activeMeterSkinIndex + direction + METER_SKINS.length) %
      METER_SKINS.length;
    setMeterSkinId(METER_SKINS[nextIndex].id);
    try {
      navigator.vibrate?.(4);
    } catch {}
  };

  const glassStyle = {
    "--glass-alpha": (0.035 + (glassIntensity / 100) * 0.14).toFixed(3),
    "--glass-strong-alpha": (
      0.06 +
      (glassIntensity / 100) * 0.18
    ).toFixed(3),
    "--glass-blur": `${Math.round(glassIntensity * 0.34)}px`,
    "--glass-saturate": `${Math.round(100 + glassIntensity * 0.55)}%`,
  } as CSSProperties;
  const navEffectStyle = {
    "--nav-effect-hue": `${(navEffectSeed * 47) % 360}deg`,
    "--nav-effect-turn": `${(navEffectSeed * 37) % 360}deg`,
    "--nav-effect-shift": `${8 + (navEffectSeed % 7) * 2}px`,
  } as CSSProperties;
  const navEffect =
    NAV_EFFECT_FAMILIES[navEffectFamily % NAV_EFFECT_FAMILIES.length];
  const visiblePrimarySection = navPreviewSection ?? primarySection;
  const primarySectionIndex = Math.max(
    0,
    PRIMARY_NAV_ITEMS.findIndex((item) => item.id === primarySection),
  );
  const visiblePrimarySectionIndex = Math.max(
    0,
    PRIMARY_NAV_ITEMS.findIndex((item) => item.id === visiblePrimarySection),
  );
  const primarySectionLabel =
    PRIMARY_NAV_ITEMS[visiblePrimarySectionIndex]?.label ?? "线路";

  function triggerPrimaryFeedback(
    section: PrimarySection,
    rotateEffect = false,
  ) {
    setPrimarySpark(null);
    if (rotateEffect) {
      setNavEffectSeed((value) => value + 1);
      setNavEffectFamily(
        (value) => (value + 1) % NAV_EFFECT_FAMILIES.length,
      );
    }
    window.requestAnimationFrame(() => setPrimarySpark(section));
    if (primarySparkTimer.current !== null) {
      window.clearTimeout(primarySparkTimer.current);
    }
    primarySparkTimer.current = window.setTimeout(
      () => setPrimarySpark(null),
      680,
    );
    try {
      navigator.vibrate?.(8);
    } catch {}
  }

  function selectPrimarySection(
    section: PrimarySection,
    rotateEffect = false,
  ) {
    triggerPrimaryFeedback(section, rotateEffect);
    if (section === primarySection) {
      setNavPreviewSection(null);
      return;
    }
    if (
      section === "routes" ||
      section === "diagnostics" ||
      section === "traffic" ||
      section === "billing" ||
      section === "profile"
    ) {
      window.requestAnimationFrame(() => {
        startTransition(() => {
          setVisitedPrimarySections((current) => {
            if (current.has(section)) return current;
            const next = new Set(current);
            next.add(section);
            return next;
          });
          setPrimarySection(section);
          if (section !== "routes") setConnectionTargetId(null);
          if (section !== "routes") setRoutePreview(null);
          if (section !== "traffic") setTrafficDetailsKind(null);
        });
        window.scrollTo({ top: 0, behavior: "auto" });
      });
      return;
    }
  }

  function handlePrimaryNavPointerDown(
    event: ReactPointerEvent<HTMLElement>,
  ) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const startIndex = Math.max(
      0,
      Math.min(
        PRIMARY_NAV_ITEMS.length - 1,
        Math.floor(
          ((event.clientX - rect.left) / Math.max(rect.width, 1)) *
            PRIMARY_NAV_ITEMS.length,
        ),
      ),
    );
    const gesture = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      longPressTimer: null as number | null,
      previewTimer: null as number | null,
      longPressed: false,
      cancelled: false,
      targetIndex: startIndex,
    };
    gesture.longPressTimer = window.setTimeout(() => {
      if (gesture.cancelled) return;
      gesture.longPressed = true;
      navSuppressClick.current = true;
      window.setTimeout(() => {
        navSuppressClick.current = false;
      }, 700);
      setNavDragTarget(gesture.targetIndex);
      setPrimarySpark(PRIMARY_NAV_ITEMS[gesture.targetIndex].id);
      try {
        navigator.vibrate?.(8);
      } catch {}
    }, 170);
    navGesture.current = gesture;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePrimaryNavPointerMove(
    event: ReactPointerEvent<HTMLElement>,
  ) {
    const gesture = navGesture.current;
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.cancelled) {
      return;
    }
    const horizontalDistance = event.clientX - gesture.x;
    const verticalDistance = event.clientY - gesture.y;
    if (
      !gesture.longPressed &&
      Math.abs(verticalDistance) > 12 &&
      Math.abs(verticalDistance) > Math.abs(horizontalDistance)
    ) {
      gesture.cancelled = true;
      if (gesture.longPressTimer !== null) {
        window.clearTimeout(gesture.longPressTimer);
        gesture.longPressTimer = null;
      }
      return;
    }
    if (!gesture.longPressed) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const targetIndex = Math.max(
      0,
      Math.min(
        PRIMARY_NAV_ITEMS.length - 1,
        Math.floor(
          ((event.clientX - rect.left) / Math.max(rect.width, 1)) *
            PRIMARY_NAV_ITEMS.length,
        ),
      ),
    );
    if (targetIndex === gesture.targetIndex) return;
    gesture.targetIndex = targetIndex;
    setNavDragTarget(targetIndex);
    setPrimarySpark(PRIMARY_NAV_ITEMS[targetIndex].id);
    if (gesture.previewTimer !== null) {
      window.clearTimeout(gesture.previewTimer);
    }
    gesture.previewTimer = window.setTimeout(() => {
      if (
        navGesture.current !== gesture ||
        gesture.cancelled ||
        gesture.targetIndex !== targetIndex
      ) {
        return;
      }
      setNavPreviewSection(PRIMARY_NAV_ITEMS[targetIndex].id);
    }, 42);
    try {
      navigator.vibrate?.(4);
    } catch {}
  }

  function handlePrimaryNavPointerUp(
    event: ReactPointerEvent<HTMLElement>,
  ) {
    const gesture = navGesture.current;
    navGesture.current = null;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.longPressTimer !== null) {
      window.clearTimeout(gesture.longPressTimer);
    }
    if (gesture.previewTimer !== null) {
      window.clearTimeout(gesture.previewTimer);
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (gesture.cancelled) {
      setNavDragTarget(null);
      setNavPreviewSection(null);
      return;
    }
    if (gesture.longPressed) {
      navSuppressClick.current = true;
      window.setTimeout(() => {
        navSuppressClick.current = false;
      }, 600);
      const target = PRIMARY_NAV_ITEMS[gesture.targetIndex];
      setNavDragTarget(null);
      setNavPreviewSection(null);
      if (target) selectPrimarySection(target.id, true);
      return;
    }
    navSuppressClick.current = true;
    window.setTimeout(() => {
      navSuppressClick.current = false;
    }, 90);
    const target = PRIMARY_NAV_ITEMS[gesture.targetIndex];
    if (target) selectPrimarySection(target.id);
  }

  function handlePrimaryNavPointerCancel(
    event: ReactPointerEvent<HTMLElement>,
  ) {
    const gesture = navGesture.current;
    navGesture.current = null;
    if (gesture?.longPressTimer !== null && gesture?.longPressTimer !== undefined) {
      window.clearTimeout(gesture.longPressTimer);
    }
    if (gesture?.previewTimer !== null && gesture?.previewTimer !== undefined) {
      window.clearTimeout(gesture.previewTimer);
    }
    setNavDragTarget(null);
    setNavPreviewSection(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function closeSettings() {
    setAppearanceOpen(false);
  }

  function openEditor(category: ResourceCategory, item?: CustomResource) {
    setEditorItem(item ?? null);
    setEditorCategory(category);
  }

  function handleResourceSaved(
    item: CustomResource,
    action: "saved" | "deleted",
  ) {
    if (action === "deleted") {
      // Resource deletion should also remove the matching owner-scoped native
      // profile when it exists. The bridge refuses while connected, so the
      // server record is still safely removed and no secret is exposed here.
      void nativeProxy
        .sendCommand("delete_profile", { profileId: item.id }, 3_000)
        .catch(() => undefined);
      setMessage(`“${item.name}”已删除`);
      void loadResources();
      return;
    }
    const wasEditing = Boolean(editorItem);
    setActiveCategory(item.category);
    if (item.category !== "subscription" && routeViewMode !== "orbit") {
      setRouteCategory(item.category);
    }
    if (!wasEditing) {
      setCardPositions((current) => ({
        ...current,
        [item.category]: counts[item.category],
      }));
    }
    setMessage(
      wasEditing
        ? `“${item.name}”已保存`
        : `“${item.name}”已添加到${RESOURCE_CATEGORY_LABELS[item.category]}`,
    );
    void loadResources().then(() => {
      const sectionId = item.category === "subscription" ? "billing-center" : item.category;
      window.setTimeout(() => {
        if (item.category === "subscription") {
          selectPrimarySection("billing");
          return;
        }
        document.getElementById(sectionId)?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 80);
    });
  }

  function setCardViewMode(
    category: ResourceCategory,
    mode: CardViewMode,
  ) {
    setCardViewModes((current) => ({ ...current, [category]: mode }));
  }

  function nextCard(category: ResourceCategory, count: number) {
    setCardPositions((current) => ({
      ...current,
      [category]: (current[category] + 1) % count,
    }));
  }

  function previousCard(category: ResourceCategory, count: number) {
    setCardPositions((current) => ({
      ...current,
      [category]: (current[category] - 1 + count) % count,
    }));
  }

  function routeCollectionMode(category: RouteCategory): CardViewMode {
    if (category === "residential") return "expanded";
    return routeViewMode === "card" ? cardViewModes[category] : "expanded";
  }

  function routeSectionVisible(category: RouteCategory) {
    return (
      category !== "subscription" &&
      routeViewMode !== "orbit" &&
      (routeCategory === "all" || routeCategory === category)
    );
  }

  function toggleRouteSection(category: RouteCategory) {
    setRouteCollapsed((current) => ({
      ...current,
      [category]: !current[category],
    }));
    try {
      navigator.vibrate?.(6);
    } catch {}
  }

  function openRouteCard(category: RouteCategory, index: number) {
    const customItems = resourcesByCategory[category];
    let details: ResourceDetails | null = null;

    if (category === "residential") {
      const provider = visibleProviders[index];
      if (provider) {
        openResidentialControl(provider);
        return;
      }
      const item = customItems[index - visibleProviders.length];
      if (item) {
        openCustomResidentialControl(item);
        return;
      }
    } else if (category === "isp") {
      const builtInCount = Number(
        viewer.isOwner && !archivedBuiltIns.includes("isp"),
      );
      if (builtInCount && index === 0) details = DETAILS.isp;
      else {
        const item = customItems[index - builtInCount];
        if (item) details = detailsFromCustom(item);
      }
    } else if (category === "vps") {
      const builtInCount = Number(
        (viewer.isOwner || vps.connected) &&
          !archivedBuiltIns.includes("vps"),
      );
      if (builtInCount && index === 0) details = DETAILS.vps;
      else {
        const item = customItems[index - builtInCount];
        if (item) details = detailsFromCustom(item);
      }
    } else if (category === "subscription") {
      const builtInCount = Number(
        viewer.isOwner && !archivedBuiltIns.includes("cloudflare"),
      );
      if (builtInCount && index === 0) details = DETAILS.cloudflare;
      else {
        const item = customItems[index - builtInCount];
        if (item) details = detailsFromCustom(item);
      }
    } else {
      const item = customItems[index];
      if (item) details = detailsFromCustom(item);
    }

    if (details) {
      runRouteTransition(() => {
        setRoutePreview(null);
        setSelectedDetailsPanel("details");
        setSelectedDetails(details);
      });
    }
    try {
      navigator.vibrate?.(7);
    } catch {}
  }

  function routeSummaryAction(category: RouteCategory) {
    return (index: number) => openRouteCard(category, index);
  }

  function openRouteDetails(
    details: ResourceDetails,
    panel: "details" | "qr" | "delete" = "details",
  ) {
    runRouteTransition(() => {
      setRoutePreview(null);
      setSelectedDetailsPanel(panel);
      setSelectedDetails(details);
    });
  }

  function openImportedNodeWorkbench(
    resourceId: string,
    panel: "details" | "qr" | "delete" = "details",
  ) {
    const item = customResources.find((entry) => entry.id === resourceId);
    if (!item) {
      setMessage("这个预置资源没有可分享的导入配置");
      return;
    }
    openRouteDetails(detailsFromCustom(item), panel);
  }

  async function deleteImportedNode(resourceId: string) {
    const item = customResources.find((entry) => entry.id === resourceId);
    if (!item) throw new Error("没有找到这个节点");
    if (nativeProxy.status.connected) {
      await nativeProxy.sendCommand("disconnect", {}, 5_000).catch(() => undefined);
    }
    await nativeProxy
      .sendCommand("delete_profile", { profileId: item.id }, 5_000)
      .catch(() => undefined);
    const response = await fetch(
      `/api/resources?id=${encodeURIComponent(item.id)}`,
      { method: "DELETE", credentials: "same-origin" },
    );
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error || "节点删除失败");
    }
    closeDetails();
    setMessage(`“${item.name}”已从账号与本机删除`);
    await loadResources();
  }

  function openConnectionCard(optionId: string) {
    // The home view remains stable when a user asks to connect.  Changing to a
    // list just to expose a control made the page appear to "jump" after a
    // node tap, and could put lower categories under the fixed bottom bar.
    setConnectionTargetId((current) =>
      current === optionId ? null : optionId,
    );
    if (routeViewMode !== "orbit") setRouteCategory("all");
    try {
      navigator.vibrate?.(8);
    } catch {}
  }

  async function connectNodeFromCard(optionId: string) {
    const target = nativeProxyOptions.find((option) => option.id === optionId);
    if (!target) {
      setMessage("这个节点尚未具备可连接的本机配置");
      return;
    }

    setPreferredConnectionId(optionId);

    const activeProfileId =
      nativeProxy.status.activeProfile?.id || nativeProxy.status.profileId;
    const isAlreadyConnected =
      nativeProxy.status.state === "CONNECTED" &&
      (activeProfileId === optionId || activeProfileId.endsWith(`_${optionId}`));

    if (isAlreadyConnected) {
      setMessage(`${target.label} 已是当前连接线路`);
      return;
    }

    // A card press is a genuine connection request when a native tunnel is available.
    // Do not turn a failed native lookup into a second import flow: the resource may
    // already exist in the user's account and a debug package must never make the
    // release package look as though it has lost that record.
    if (nativeProxy.ready && nativeProxy.capabilities?.vpnAvailable === true) {
      try {
        await nativeProxy.sendCommand("connect", { profileId: optionId }, 15_000);
        setMessage(`${target.label} 正在建立安全连接`);
        await nativeProxy.refresh(optionId);
        try {
          navigator.vibrate?.(12);
        } catch {}
        return;
      } catch {
        setMessage("节点资料已保留；本机连接配置暂未读取到，不会重复导入");
        return;
      }
    } else if (nativeProxy.ready) {
      setMessage("系统 VPN 隧道暂不可用；节点资料已保留，不会要求重复导入");
    } else {
      setMessage("安卓本机连接通道尚未就绪；节点资料已保留");
    }
  }

  function awakenRouteCard(duration = 1120) {
    if (routeCardAwakeTimer.current !== null) {
      window.clearTimeout(routeCardAwakeTimer.current);
    }
    setRouteCardAwake(false);
    window.requestAnimationFrame(() => {
      setRouteCardAwake(true);
      routeCardAwakeTimer.current = window.setTimeout(() => {
        setRouteCardAwake(false);
        routeCardAwakeTimer.current = null;
      }, duration);
    });
  }

  const handleResidentialProbeResult = useCallback(
    (providerId: string, result: ResidentialProbeSnapshot) => {
      setResidentialProbeResults((current) => ({
        ...current,
        [providerId]: result,
      }));
    },
    [],
  );

  function openResidentialControl(provider: Provider) {
    setRoutePreview(null);
    setResidentialControlTarget({
      id: provider.id,
      name: provider.name,
      typeLabel: provider.typeLabel,
      kind: "residential",
      remainingGb: provider.remainingGb,
      totalGb: provider.totalGb,
      probe: residentialProbeResults[provider.id] ?? null,
      parameterizedControl: false,
    });
    try {
      navigator.vibrate?.(8);
    } catch {}
  }

  function openCustomResidentialControl(item: CustomResource) {
    setRoutePreview(null);
    setResidentialControlTarget({
      id: item.id,
      name: item.name,
      typeLabel: item.typeLabel,
      kind: "residential",
      remainingGb: null,
      totalGb: null,
      probe: residentialProbeResults[item.id] ?? null,
      parameterizedControl: item.note.includes("参数型住宅入口"),
    });
    try {
      navigator.vibrate?.(8);
    } catch {}
  }

  function openIspControl(item?: CustomResource) {
    setRoutePreview(null);
    setResidentialControlTarget({
      id: item?.id ?? "isp",
      name: item?.name ?? "Proxy-Seller ISP",
      typeLabel: item?.typeLabel ?? "住宅 IP（静态 ISP）",
      kind: "isp",
      remainingGb: null,
      totalGb: null,
      probe: residentialProbeResults[item?.id ?? "isp"] ?? null,
      parameterizedControl: false,
    });
    try {
      navigator.vibrate?.(8);
    } catch {}
  }

  function frontPreferenceLabel(kind: "residential" | "isp") {
    const preference = frontNodePreferences[kind];
    if (preference.mode !== "manual") {
      return frontNodeChoices.length > 0 ? "前置 · 自动优选" : "前置 · 需配置";
    }
    return frontNodeChoices.find((node) => node.id === preference.nodeId)?.label ?? "前置 · 待选择";
  }

  function handleQuickConnect() {
    awakenRouteCard(1250);
    if (!quickConnectOption) {
      setNodeImportOpen(true);
      setMessage("请扫描二维码或粘贴节点配置");
      return;
    }
    try {
      navigator.vibrate?.(9);
    } catch {}
    openConnectionCard(quickConnectOption.id);
  }

  function lineConnectionAction(optionId: string, label: string) {
    const activeProfileId =
      nativeProxy.status.activeProfile?.id || nativeProxy.status.profileId;
    const matchesActiveProfile =
      activeProfileId === optionId ||
      activeProfileId.endsWith(`_${optionId}`);
    const connected =
      nativeProxy.status.state === "CONNECTED" && matchesActiveProfile;
    const connecting =
      nativeProxy.status.state === "CONNECTING" && matchesActiveProfile;
    const anotherLineConnected =
      nativeProxy.status.state === "CONNECTED" && !matchesActiveProfile;
    const capabilityReady =
      nativeProxy.ready && nativeProxy.capabilities?.vpnAvailable === true;
    const status =
      nativeProxy.availability === "checking"
        ? "正在检查连接能力"
        : connected
          ? "当前线路已连接"
          : connecting
            ? "当前线路连接中"
            : anotherLineConnected
              ? "已有其他线路连接"
              : capabilityReady
                ? "线路已就绪"
                : nativeProxy.ready
                  ? "可保存配置 · 隧道暂未开放"
                  : "请在天下无敌 App 内配置";
    return (
      <div
        className={`line-connection-action ${
          connected ? "is-connected" : ""
        }`}
      >
        <span className="line-connection-orb" aria-hidden="true"><i /></span>
        <span>
          <strong>节点连接</strong>
          <small>{status}</small>
        </span>
        <button
          type="button"
          onClick={() => {
            setPreferredConnectionId(optionId);
            openConnectionCard(optionId);
          }}
          aria-label={`打开 ${label} 节点连接`}
        >
          {connected ? "管理" : capabilityReady ? "连接" : "配置"}
        </button>
      </div>
    );
  }

  function renderTrafficDetails(kind: TrafficDetailsKind) {
    return (
      <Suspense fallback={<DeferredPanelFallback label="流量详情" />}>
        <TrafficDetailsSheet
          kind={kind}
          residential={{
            totalGb: trafficView.total,
            updatedAt: data.updatedAt,
            hourlyBars: trafficView.bars,
            daily: residentialDailyTraffic,
            providers: visibleProviders.map((provider) => ({
              id: provider.id,
              name: provider.name,
              usedGb:
                trafficView.providers.find(
                  (item) => item.source === provider.id,
                )?.usedGb ?? 0,
              detectedGb: detectorUsage.get(provider.id) ?? 0,
              status: provider.status,
            })),
          }}
          vps={{
            connected: vps.connected,
            online: vps.online,
            lastSeenAt: vps.lastSeenAt,
            todayGb: vps.todayGb,
            todayRxGb: vps.todayRxGb,
            todayTxGb: vps.todayTxGb,
            planGb: viewer.isOwner ? VPS_PLAN_GB : null,
            hourlyBars: vpsTrafficView.bars,
            daily: vpsDailyTraffic,
            latest: vps.latest,
          }}
          onClose={() => setTrafficDetailsKind(null)}
          onOpenBilling={() => {
            setTrafficDetailsKind(null);
            selectPrimarySection("billing");
          }}
        />
      </Suspense>
    );
  }

  function toggleTrafficDetails(kind: TrafficDetailsKind) {
    const opening = trafficDetailsKind !== kind;
    setTrafficDetailsKind(opening ? kind : null);
    try {
      navigator.vibrate?.(opening ? 8 : 5);
    } catch {}
  }

  function selectTrafficPoint(
    kind: TrafficDetailsKind,
    event: ReactMouseEvent<HTMLDivElement>,
    count: number,
  ) {
    if (count < 1) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const position = Math.min(
      0.999,
      Math.max(0, (event.clientX - bounds.left) / bounds.width),
    );
    const index = Math.min(count - 1, Math.floor(position * count));
    setTrafficCursor((current) => ({ ...current, [kind]: index }));
    try {
      navigator.vibrate?.(5);
    } catch {}
  }

  function trafficTimeRange(index: number) {
    const start = index * 2;
    const end = Math.min(24, start + 2);
    return `${String(start).padStart(2, "0")}:00–${String(end).padStart(2, "0")}:00`;
  }

  function customCards(
    category: ResourceCategory,
    items = resourcesByCategory[category],
  ) {
    return items.map((item) => (
      <CustomResourceCard
        item={item}
        key={item.id}
        onDetails={() => setRoutePreview(detailsFromCustom(item))}
        onEdit={() => openEditor(item.category, item)}
        connectionAction={
          item.category === "residential" ||
          item.category === "isp" ||
          item.category === "vps" ||
          item.category === "vpn"
            ? lineConnectionAction(item.id, item.name)
            : undefined
        }
        probeAction={
          item.category === "residential" ? (
            <ResidentialExitProbe
              providerId={item.id}
              providerName={item.name}
              vpsConnected={vps.connected}
              vpsOnline={vps.online}
              onResult={handleResidentialProbeResult}
            />
          ) : undefined
        }
        controlAction={
          item.category === "residential" ? (
            <button
              className="residential-console-trigger"
              type="button"
              onClick={() => openCustomResidentialControl(item)}
              aria-label={`打开 ${item.name} 住宅 IP 控制台`}
            >
              <span aria-hidden="true">⌁</span>
              出口控制台
              <i aria-hidden="true">›</i>
            </button>
          ) : item.category === "isp" ? (
            <button
              className="residential-console-trigger"
              type="button"
              onClick={() => openIspControl(item)}
              aria-label={`打开 ${item.name} ISP 控制台`}
            >
              <span aria-hidden="true">◎</span>
              前置与出口控制
              <i aria-hidden="true">›</i>
            </button>
          ) : undefined
        }
      />
    ));
  }

  async function setBuiltInArchived(
    resourceId: BuiltInId,
    archived: boolean,
  ) {
    if (
      archived &&
      !window.confirm(
        `确定删除“${BUILT_IN_LABELS[resourceId]}”吗？之后可以在设置中心底部恢复。`,
      )
    ) {
      return;
    }
    try {
      const response = await fetch("/api/resources", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resourceId, archived }),
      });
      if (!response.ok) throw new Error("操作失败");
      await loadResources();
      setMessage(archived ? "项目已删除，可在设置中心恢复" : "项目已恢复");
    } catch {
      setMessage("暂时无法修改，请稍后再试");
    }
  }

  async function handleLogout(event: ReactFormEvent<HTMLFormElement>) {
    if (!nativeProxy.ready) return;
    event.preventDefault();
    if (logoutSubmitting.current) return;
    const form = event.currentTarget;
    logoutSubmitting.current = true;
    try {
      await nativeProxy.prepareLogout();
    } finally {
      HTMLFormElement.prototype.submit.call(form);
    }
  }

  const dedicatedNodeCategory: "residential" | "isp" | "vps" | "vpn" | "subscription" | null =
    routeViewMode !== "orbit" &&
    (routeCategory === "residential" ||
      routeCategory === "isp" ||
      routeCategory === "vps" ||
      routeCategory === "vpn" ||
      routeCategory === "subscription")
      ? routeCategory
      : null;

  const residentialNodeItemsBase: ResidentialNodePageItem[] = [
    ...visibleProviders.map((provider): ResidentialNodePageItem => {
      const probe = residentialProbeResults[provider.id] ?? null;
      const percent =
        provider.totalGb !== null &&
        provider.remainingGb !== null &&
        provider.totalGb > 0
          ? Math.min(100, Math.max(0, (provider.remainingGb / provider.totalGb) * 100))
          : null;
      const score = probe?.purityScore;
      const probeLocation = `${probe?.locationZh ?? ""} ${probe?.country ?? ""}`.trim();
      return {
        id: provider.id,
        name: provider.name,
        provider: provider.name,
        identity: probe?.locationZh || probe?.country || provider.name,
        flag: residentialFlagFor(probeLocation),
        status:
          typeof score === "number"
            ? score >= 75
              ? "优质"
              : score >= 55
                ? "良好"
                : "待复核"
            : "待探针",
        statusTone:
          typeof score === "number" && score >= 55
            ? "good"
            : typeof score === "number"
              ? "warning"
              : "waiting",
        typeLabel: residentialTypeFor(provider.typeLabel),
        remaining:
          provider.remainingGb === null ? "待同步" : formatGb(provider.remainingGb),
        quotaLabel:
          provider.totalGb !== null
            ? `轮换住宅 · 总量 ${formatGb(provider.totalGb)}`
            : provider.remainingGb !== null
              ? "剩余流量"
              : "额度状态",
        percent,
      };
    }),
    ...resourcesByCategory.residential.map((item): ResidentialNodePageItem => {
      const probe = residentialProbeResults[item.id] ?? null;
      const score = probe?.purityScore;
      const probeLocation = `${probe?.locationZh ?? ""} ${probe?.country ?? ""}`.trim();
      const remainingField = verifiedCustomRemaining(item);
      return {
        id: item.id,
        name: item.name,
        provider: item.provider || item.name,
        identity: probe?.locationZh || probe?.country || item.name,
        flag: residentialFlagFor(probeLocation),
        status:
          typeof score === "number"
            ? score >= 75
              ? "优质"
              : score >= 55
                ? "良好"
                : "待复核"
            : "待探针",
        statusTone:
          typeof score === "number" && score >= 55
            ? "good"
            : typeof score === "number"
              ? "warning"
              : "waiting",
        typeLabel: residentialTypeFor(item.typeLabel),
        remaining: remainingField?.[1] ?? "待同步",
        quotaLabel: remainingField?.[0] ?? "额度状态",
        percent: null,
      };
    }),
  ];

  const residentialQaStressTarget = RESIDENTIAL_QA_STRESS
    ? residentialNodeItemsBase.reduce<ResidentialNodePageItem | null>(
        (longest, item) => !longest || item.name.length > longest.name.length ? item : longest,
        null,
      )
    : null;
  const residentialNodeItems = residentialNodeItemsBase.map((item) =>
    item.id === residentialQaStressTarget?.id
      ? {
          ...item,
          identity: item.name,
          flag: "⌂",
          status: "待探针",
          statusTone: "waiting" as const,
          remaining: "待同步",
          quotaLabel: "额度状态",
          percent: null,
        }
      : item,
  );

  const ispNodeItems: IspNodePageItem[] = [
    ...(viewer.isOwner && !archivedBuiltIns.includes("isp")
      ? [
          {
            id: "isp",
            name: "Proxy-Seller ISP",
            provider: "Proxy-Seller",
            ip: "208.214.164.118",
            location: "美国 · California",
            asn: "AS701",
            owner: "Verizon Business",
            status: "可用",
            protocol: "HTTP · SOCKS5",
            frontLabel: frontPreferenceLabel("isp"),
            planLabel: "$3 / IP",
          },
        ]
      : []),
    ...resourcesByCategory.isp.map((item): IspNodePageItem => {
      const fields = [
        [item.primaryLabel, item.primaryValue],
        [item.secondaryLabel, item.secondaryValue],
      ];
      const valueFor = (pattern: RegExp) =>
        fields.find(([label]) => pattern.test(label))?.[1] ?? "";
      return {
        id: item.id,
        name: item.name,
        provider: item.provider || item.name,
        ip: valueFor(/ip|地址|主机/i),
        location: valueFor(/地区|城市|位置/),
        asn: valueFor(/asn|自治/i),
        owner: valueFor(/运营商|机构|企业|所有者/) || item.provider || "资料待补充",
        status: item.status || "资料已导入",
        protocol: item.typeLabel || "静态 ISP",
        frontLabel: frontPreferenceLabel("isp"),
        planLabel: valueFor(/套餐|价格|费用|流量/) || "待填写",
      };
    }),
  ];

  const vpsNodeItems: VpsNodePageItem[] = [
    ...((viewer.isOwner || vps.connected) && !archivedBuiltIns.includes("vps")
      ? [
          {
            id: "vps",
            name: viewer.isOwner ? "洛杉矶 VPS" : "我的 VPS",
            provider: "ZgoCloud",
            location: viewer.isOwner ? "美国 · 洛杉矶" : "实时监控节点",
            ip: viewer.isOwner ? "38.49.59.20" : "",
            status: vps.online ? "在线" : vps.connected ? "心跳中断" : "待绑定",
            online: vps.online,
            cpu: vps.latest ? `${vps.latest.cpuPercent.toFixed(0)}%` : "—",
            traffic: vps.connected ? formatGb(vps.todayGb) : "—",
          },
        ]
      : []),
    ...resourcesByCategory.vps.map((item) => ({
      id: item.id,
      name: item.name,
      provider: item.provider,
      location:
        /地区|城市|位置/.test(item.primaryLabel)
          ? item.primaryValue
          : item.provider || "资料已导入",
      ip:
        /ip|地址|主机/i.test(item.primaryLabel)
          ? item.primaryValue
          : /ip|地址|主机/i.test(item.secondaryLabel)
            ? item.secondaryValue
            : "",
      status: item.status || "资料已导入",
      online: false,
      cpu: /cpu/i.test(item.primaryLabel) ? item.primaryValue || "—" : "—",
      traffic: /流量/.test(item.secondaryLabel)
        ? item.secondaryValue || "—"
        : /流量/.test(item.primaryLabel)
          ? item.primaryValue || "—"
          : "—",
    })),
  ];

  const vpnNodeItems: VpnNodePageItem[] = visibleVpnResources.map((item) => {
    const source = [
      item.name,
      item.provider,
      item.typeLabel,
      item.primaryLabel,
      item.primaryValue,
      item.secondaryLabel,
      item.secondaryValue,
    ].join(" ");
    return {
      id: item.id,
      name: item.name,
      provider: item.provider,
      typeLabel: item.typeLabel,
      primaryLabel: item.primaryLabel,
      primaryValue: item.primaryValue,
      secondaryLabel: item.secondaryLabel,
      secondaryValue: item.secondaryValue,
      country: nodeCountryFor(source),
      flag: nodeFlagFor(source),
    };
  });

  const subscriptionNodeItems: SubscriptionNodePageItem[] = [
    ...(viewer.isOwner && !archivedBuiltIns.includes("cloudflare")
      ? [
          {
            id: "cloudflare",
            name: "Cloudflare R2",
            status: "已激活 · 按量结算",
            period: "长期 · 按月",
            purpose: "壁纸与备份存储",
            billing: "免费额度内 $0",
            renewal: "按量结算",
          },
        ]
      : []),
    ...resourcesByCategory.subscription.map((item): SubscriptionNodePageItem => {
      const fields = [
        [item.primaryLabel, item.primaryValue],
        [item.secondaryLabel, item.secondaryValue],
      ];
      const valueFor = (pattern: RegExp) =>
        fields.find(([label]) => pattern.test(label))?.[1] ?? "";
      return {
        id: item.id,
        name: item.name,
        status: item.status || "已记录",
        period: valueFor(/周期|到期|续费|订阅/) || "待填写",
        purpose: item.typeLabel || item.provider || "长期服务",
        billing: valueFor(/费用|价格|计费|付款|金额/) || "待填写",
        renewal: valueFor(/自动|续费|周期/) || "待填写",
      };
    }),
  ];

  const preparedResourceDetails =
    selectedDetails ??
    (routePreview &&
    !customResources.some((item) => item.id === routePreview.id)
      ? routePreview
      : null);
  const routePreviewMeta: RoutePreviewMeta | null = routePreview
    ? (() => {
        const provider = data.providers.find(
          (item) => item.id === routePreview.id,
        );
        if (provider) {
          return {
            title: provider.name,
            typeLabel: provider.typeLabel,
            supportingLabel: `剩余 ${formatGb(provider.remainingGb)} · ${provider.priceLabel}`,
          };
        }
        const customItem = customResources.find(
          (item) => item.id === routePreview.id,
        );
        if (customItem) {
          return {
            title: customItem.name,
            typeLabel:
              customItem.typeLabel ||
              RESOURCE_CATEGORY_LABELS[customItem.category],
            supportingLabel:
              customItem.primaryValue || customItem.provider || "资料已同步",
          };
        }
        if (routePreview.id === "isp") {
          return {
            title: "Proxy-Seller ISP",
            typeLabel: "ISP · 住宅 IP（静态）",
            supportingLabel: "208.214.164.118 · 到期 2026/8/7",
          };
        }
        if (routePreview.id === "vps") {
          return {
            title: "VPS 实时监控",
            typeLabel: "VPS · 洛杉矶",
            supportingLabel: `38.49.59.20 · ${vps.online ? "服务器在线" : "等待心跳"}`,
          };
        }
        return {
          title: routePreview.title.replace(/ 使用说明$/, ""),
          typeLabel: routePreview.subtitle,
          supportingLabel: "节点与资料使用同一份记录",
        };
      })()
    : null;

  return (
    <main
      className={`app-shell ${selectedDetails ? "is-resource-details-open" : ""} ${editorCategory || pairingOpen || residentialControlTarget || nodeImportOpen ? "is-sheet-open" : ""} ${residentialControlTarget ? "is-residential-control-open" : ""} ${nodeImportOpen ? "is-node-import-open" : ""}`}
      style={
        {
          ...glassStyle,
          ...navEffectStyle,
          ...meterSkinStyle,
          "--chrome-art": `url("/api/wallpapers/${currentWallpaper.filename}")`,
        } as CSSProperties
      }
      data-glass-off={glassIntensity === 0 ? "true" : "false"}
      data-primary-section={primarySection}
      data-current-section={primarySection}
      data-nav-previewing={navPreviewSection ? "true" : "false"}
      data-nav-preview-section={navPreviewSection ?? ""}
      data-route-view={routeViewMode}
      data-route-home-style="minimal"
      data-route-category={routeCategory}
      data-nav-effect={navEffect}
      data-motion={motionMode}
      data-meter-pattern={activeMeterSkin.pattern}
      data-traffic-hints={showTrafficHints ? "shown" : "hidden"}
    >
      <div
        className={`wallpaper-layer ${wallpaperReady ? "is-ready" : ""}`}
        style={{
          backgroundImage: `url("/api/wallpapers/${currentWallpaper.filename}")`,
        }}
        aria-hidden="true"
      />
      <div className="wallpaper-shade" aria-hidden="true" />

      <section className="dashboard" aria-label="天下无敌资源中心">
        <header className="topbar">
          <span className="topbar-chrome-art" aria-hidden="true"><i /><i /><i /></span>
          <div className="brand">
            <div>
              <p className="eyebrow">{PRIMARY_SECTION_EYEBROWS[visiblePrimarySection]}</p>
              <h1>{primarySectionLabel}</h1>
            </div>
          </div>
          <div className="topbar-actions">
            <button
              className="topbar-import-button"
              type="button"
              onClick={() => setNodeImportOpen(true)}
              aria-label="导入节点"
            >
              <span aria-hidden="true">＋</span>
              <b>导入</b>
            </button>
            <button
              className={`refresh-button ${loading ? "is-loading" : ""}`}
              onClick={() => refresh()}
              disabled={loading}
              aria-label="立即更新全部数据"
            >
              <span aria-hidden="true">↻</span>
            </button>
          </div>
        </header>

        <div className="dashboard-content">
        {navPreviewSection &&
          (navDragTarget === null || navPreviewSection !== primarySection) && (
          <NavLiveScreenPreview
            section={navPreviewSection}
          />
        )}
        {trafficDetailsKind && renderTrafficDetails(trafficDetailsKind)}
        {visitedPrimarySections.has("routes") && (
        <div
          className="primary-route-head-cache"
          hidden={primarySection !== "routes"}
        >
        {routeViewMode !== "orbit" && routeCategory === "all" && <>
        <section
          className={`route-current-card glass-panel ${
            quickConnected ? "is-connected" : ""
          } ${quickConnecting ? "is-connecting" : ""} ${
            routeCardAwake ? "is-awake" : ""
          }`}
          aria-label="当前线路与配置"
          onClick={() => awakenRouteCard()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") awakenRouteCard();
          }}
          tabIndex={0}
        >
          <span className="route-current-stars" aria-hidden="true" />
          <span className="route-current-fx" aria-hidden="true"><i /><i /><i /></span>
          <header>
            <span className="route-current-signal" aria-hidden="true"><i /></span>
            <span className="route-current-title">
              <small>CURRENT NETWORK</small>
              <strong>
                {quickProfile?.displayName ||
                  nativeProxy.status.displayName ||
                  quickConnectOption?.label ||
                  "添加第一条线路"}
              </strong>
              <em>
                <i />
                {quickConnected
                  ? "已连接"
                  : quickConnecting
                    ? "正在连接"
                    : "等待连接"}
              </em>
            </span>
            <button
              className="route-current-connect"
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                handleQuickConnect();
              }}
            >
              {selectedConnectionOption
                ? "收起"
                : quickConnected
                  ? "管理"
                  : quickConnecting
                    ? "连接中"
                    : quickConnectOption
                      ? "连接"
                      : "添加"}
            </button>
          </header>

          <div className="route-current-identity">
            <span className="route-current-identity-ip">
              <small>出口 IP</small>
              <strong>{quickIpLabel}</strong>
            </span>
            <strong className="route-current-organization">
              {quickOrganizationLabel}
            </strong>
            <span className="route-current-ownership">
              <i aria-hidden="true">✓</i>
              <strong>企业 / ASN 所有者：{quickOwnershipLabel}</strong>
              <em>{quickAsnCode}</em>
            </span>
            {quickPurityScore !== null && (
              <b className="route-current-score" aria-label={`出口质量评分 ${quickPurityScore} 分`}>
                {quickPurityScore}
                <small>分</small>
              </b>
            )}
          </div>

          <div
            className="route-current-flow"
            data-meter-pattern={activeMeterSkin.pattern}
            data-meter-idle={
              !quickConnected || quickTotalGb === null ? "true" : "false"
            }
            role="progressbar"
            aria-label="当前线路流量使用进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(quickLiquidPercent)}
          >
            <svg
              className="route-current-flow-ghost"
              viewBox="0 0 100 20"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path d="M0 10 C8 2 14 18 23 10 S39 3 49 10 S65 17 75 10 S91 4 100 10" />
              <path d="M0 11 C10 6 15 14 25 9 S41 7 52 11 S68 13 79 9 S92 7 100 10" />
              <path d="M0 9 C9 12 17 5 28 11 S45 13 57 8 S72 6 83 11 S94 12 100 9" />
            </svg>
            <div className="route-current-flow-art" aria-hidden="true" />
            <span style={{ width: `${quickLiquidPercent}%` }} aria-hidden="true">
              <svg
                className="route-current-flow-gold"
                viewBox="0 0 100 20"
                preserveAspectRatio="none"
              >
                <path d="M0 10 C8 2 14 18 23 10 S39 3 49 10 S65 17 75 10 S91 4 100 10" />
                <path d="M0 11 C10 6 15 14 25 9 S41 7 52 11 S68 13 79 9 S92 7 100 10" />
                <path d="M0 9 C9 12 17 5 28 11 S45 13 57 8 S72 6 83 11 S94 12 100 9" />
              </svg>
              <i /><i /><i /><i /><i /><i />
            </span>
            {quickLiquidPercent > 0 && (
              <b style={{ left: `${quickLiquidPercent}%` }} aria-hidden="true" />
            )}
          </div>

          <div className="route-current-flow-copy">
            <span>
              <small>剩余流量</small>
              <strong>{quickRemainingLabel}</strong>
            </span>
            <span>
              <small>总流量</small>
              <strong>{quickTotalGb === null ? "—" : formatGb(quickTotalGb)}</strong>
            </span>
          </div>

          <div className="route-current-speed">
            <small>速度</small>
            <strong>
              <i aria-hidden="true">↓</i>
              {quickConnected ? formatLiveMbps(nativeRates.downloadMbps) : "待连接"}
            </strong>
            <b aria-hidden="true">·</b>
            <strong>
              <i aria-hidden="true">↑</i>
              {quickConnected ? formatLiveMbps(nativeRates.uploadMbps) : "待连接"}
            </strong>
          </div>
        </section>
        {selectedConnectionOption && (
          <section
            className="quick-connect-dock glass-panel"
            id="quick-connect-dock"
            aria-labelledby="quick-connect-dock-title"
          >
            <header className="quick-connect-dock-header">
              <span>
                <small>QUICK CONNECTION</small>
                <strong id="quick-connect-dock-title">
                  {selectedConnectionOption.label}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => setConnectionTargetId(null)}
                aria-label="收起连接卡片"
              >
                ×
              </button>
            </header>
            <NativeProxyWidget
              key={selectedConnectionOption.id}
              bridge={nativeProxy}
              username={viewer.username}
              options={[selectedConnectionOption]}
              compact
              onConnectionStarted={() => setConnectionTargetId(null)}
            />
          </section>
        )}
        </>}
        {routeViewMode === "orbit" && (
          <RouteDebugHome
            counts={counts}
            connection={{
              label: quickConnectOption?.id === "isp"
                ? "美国 · 静态 ISP"
                : quickConnectOption?.id === "vps"
                  ? "美国 · 洛杉矶 VPS"
                  : quickConnectOption?.category === "residential"
                    ? `${quickConnectOption.provider} · 住宅出口`
                    : quickConnectOption?.label ?? "选择一个节点",
              connected: quickConnected,
              connecting: quickConnecting,
              ip: quickIpLabel,
              organization: quickOrganizationLabel,
              asn: quickAsnCode,
              used: quickUsedGb === null ? "—" : formatGb(quickUsedGb),
              remaining: quickRemainingLabel,
              total: quickTotalGb === null ? "—" : formatGb(quickTotalGb),
              latency: "待测",
              download: quickConnected
                ? formatLiveMbps(nativeRates.downloadMbps)
                : "待连接",
              upload: quickConnected
                ? formatLiveMbps(nativeRates.uploadMbps)
                : "待连接",
              onConnect: handleQuickConnect,
            }}
            onOpenCategory={(category) => {
              startTransition(() => {
                setRouteViewMode("list");
                setRouteCategory(category);
              });
            }}
            onImport={() => setNodeImportOpen(true)}
          />
        )}
        {routeViewMode !== "orbit" && routeCategory !== "all" && !dedicatedNodeCategory && (
          <RouteCategoryHeader
            category={routeCategory}
            count={counts[routeCategory]}
            onBack={() => {
              startTransition(() => {
                setRouteViewMode("orbit");
                setRouteCategory("all");
              });
            }}
          />
        )}
        {dedicatedNodeCategory === "residential" && (
          <ResidentialNodesPage
            nodes={residentialNodeItems}
            onBack={() => {
              startTransition(() => {
                setRouteViewMode("orbit");
                setRouteCategory("all");
              });
            }}
            onOpen={(id) => {
              const providerIndex = visibleProviders.findIndex((item) => item.id === id);
              if (providerIndex >= 0) {
                openRouteCard("residential", providerIndex);
                return;
              }
              const customIndex = resourcesByCategory.residential.findIndex((item) => item.id === id);
              if (customIndex >= 0) {
                openRouteCard("residential", visibleProviders.length + customIndex);
              }
            }}
            onQr={(id) => openImportedNodeWorkbench(id, "qr")}
            onDelete={(id) => openImportedNodeWorkbench(id, "delete")}
          />
        )}
        {dedicatedNodeCategory === "isp" && (
          <IspNodesPage
            nodes={ispNodeItems}
            onBack={() => {
              startTransition(() => {
                setRouteViewMode("orbit");
                setRouteCategory("all");
              });
            }}
            onOpen={(id) => {
              const builtInCount = Number(
                viewer.isOwner && !archivedBuiltIns.includes("isp"),
              );
              if (id === "isp" && builtInCount) {
                openRouteCard("isp", 0);
                return;
              }
              const customIndex = resourcesByCategory.isp.findIndex((item) => item.id === id);
              if (customIndex >= 0) openRouteCard("isp", builtInCount + customIndex);
            }}
            onConfigure={(id) => {
              const item = resourcesByCategory.isp.find((entry) => entry.id === id);
              openIspControl(item);
            }}
            onQr={(id) => openImportedNodeWorkbench(id, "qr")}
            onDelete={(id) => openImportedNodeWorkbench(id, "delete")}
          />
        )}
        {dedicatedNodeCategory === "vpn" && (
          <VpnNodesPage
            nodes={vpnNodeItems}
            onBack={() => {
              startTransition(() => {
                setRouteViewMode("orbit");
                setRouteCategory("all");
              });
            }}
            query={vpnSearch}
            onQueryChange={setVpnSearch}
            onConnect={(id) => {
              void connectNodeFromCard(id);
            }}
            onDetails={(id) => {
              openImportedNodeWorkbench(id);
            }}
            onQr={(id) => openImportedNodeWorkbench(id, "qr")}
            onDelete={(id) => openImportedNodeWorkbench(id, "delete")}
          />
        )}
        {dedicatedNodeCategory === "vps" && (
          <VpsNodesPage
            nodes={vpsNodeItems}
            onBack={() => {
              startTransition(() => {
                setRouteViewMode("orbit");
                setRouteCategory("all");
              });
            }}
            onConnect={(id) => {
              void connectNodeFromCard(id);
            }}
            onDetails={(id) => {
              if (id === "vps") {
                openRouteCard("vps", 0);
                return;
              }
              const customIndex = resourcesByCategory.vps.findIndex((item) => item.id === id);
              const builtInOffset = Number(
                (viewer.isOwner || vps.connected) && !archivedBuiltIns.includes("vps"),
              );
              if (customIndex >= 0) openImportedNodeWorkbench(id);
            }}
            onMonitor={(id) => {
              if (id === "vps") {
                openRouteCard("vps", 0);
                return;
              }
              const customIndex = resourcesByCategory.vps.findIndex((item) => item.id === id);
              const builtInOffset = Number(
                (viewer.isOwner || vps.connected) && !archivedBuiltIns.includes("vps"),
              );
              if (customIndex >= 0) openRouteCard("vps", builtInOffset + customIndex);
            }}
            onQr={(id) => openImportedNodeWorkbench(id, "qr")}
            onDelete={(id) => openImportedNodeWorkbench(id, "delete")}
          />
        )}
        {dedicatedNodeCategory === "subscription" && (
          <SubscriptionNodesPage
            nodes={subscriptionNodeItems}
            onBack={() => {
              startTransition(() => {
                setRouteViewMode("orbit");
                setRouteCategory("all");
              });
            }}
            onOpen={(id) => {
              const builtInCount = Number(
                viewer.isOwner && !archivedBuiltIns.includes("cloudflare"),
              );
              if (id === "cloudflare" && builtInCount) {
                openRouteCard("subscription", 0);
                return;
              }
              const customIndex = resourcesByCategory.subscription.findIndex((item) => item.id === id);
              if (customIndex >= 0) openRouteCard("subscription", builtInCount + customIndex);
            }}
          />
        )}
        </div>
        )}
        {visitedPrimarySections.has("diagnostics") && (
          <section
            className="primary-screen primary-cached-screen primary-diagnostics-screen"
            hidden={primarySection !== "diagnostics"}
          >
            <Suspense fallback={<DeferredPanelFallback label="检测中心" />}>
              <IpDetectorWidget
                categoryLabel="当前设备"
                currentLabel="当前设备出口"
                targets={[]}
                vpsConnected={vps.connected}
                currentOnly
              />
            </Suspense>
          </section>
        )}

        {visitedPrimarySections.has("billing") && (
          <section
            className="primary-screen primary-cached-screen primary-billing-screen"
            hidden={primarySection !== "billing"}
          >
            <Suspense fallback={<DeferredPanelFallback label="账单中心" />}>
              <BillingCenter
                open={primarySection === "billing"}
                embedded
                initialCategory={activeCategory}
                onClose={() => selectPrimarySection("routes")}
              />
            </Suspense>
          </section>
        )}

        {visitedPrimarySections.has("profile") && (
          <section
            className="primary-screen primary-cached-screen primary-profile-screen"
            hidden={primarySection !== "profile"}
          >
            <article className="profile-identity-card glass-card" data-card-effect="prism">
              <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
              <span className="profile-avatar" aria-hidden="true">天</span>
              <div>
                <p>当前账号</p>
                <h3>@{viewer.username}</h3>
                <span>
                  {viewer.isOwner ? "主账号 · 私人控制台" : "独立账号空间"}
                </span>
              </div>
              <span className="private-badge">账号隔离</span>
            </article>

            <section
              className="profile-privacy-card glass-card"
              data-card-effect="constellation"
              aria-labelledby="profile-privacy-title"
            >
              <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
              <header>
                <span className="settings-icon privacy" aria-hidden="true">⌁</span>
                <div>
                  <strong id="profile-privacy-title">共享与隐私</strong>
                  <small>你的线路、账单与凭据只属于当前账号</small>
                </div>
              </header>
              <div className="privacy-status-row">
                <span><i /> 独立登录</span>
                <span><i /> 数据互相隔离</span>
                <span><i /> 密码加密保存</span>
              </div>
              <p>
                其他人可以安装同一个 App，但注册并登录自己的账号后，只能看到自己的代理、VPS、订阅与加密资料。
              </p>
            </section>

            <div className="profile-action-list glass-card" data-card-effect="aurora">
              <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
              <button type="button" onClick={() => setAppearanceOpen(true)}>
                <span className="settings-icon appearance" aria-hidden="true">◐</span>
                <span>
                  <strong>设置中心</strong>
                  <small>外观、壁纸、毛玻璃与流量单位</small>
                </span>
                <i aria-hidden="true">›</i>
              </button>
              <button
                type="button"
                onClick={() => setAppearanceOpen(true)}
              >
                <span className="settings-icon archive" aria-hidden="true">↺</span>
                <span>
                  <strong>已删除项目</strong>
                  <small>
                    {archivedBuiltIns.length > 0
                      ? `${archivedBuiltIns.length} 个项目可以恢复`
                      : "目前没有已删除项目"}
                  </small>
                </span>
                <i aria-hidden="true">›</i>
              </button>
            </div>

            <form
              className="profile-logout-form"
              action="/api/logout"
              method="post"
              onSubmit={(event) => void handleLogout(event)}
            >
              <button className="logout-button" type="submit">退出当前账号</button>
            </form>
          </section>
        )}

        {visitedPrimarySections.has("routes") &&
          !viewer.isOwner &&
          customResources.length === 0 &&
          !vps.connected && (
            <section
              className="new-user-welcome glass-card"
              hidden={primarySection !== "routes"}
            >
              <span className="new-user-welcome-icon" aria-hidden="true">天</span>
              <div>
                <p>WELCOME · @{viewer.username}</p>
                <h2>这是你的独立空间</h2>
                <span>
                  扫描二维码或粘贴节点配置即可导入；账号密码和监控数据都只属于你。
                </span>
              </div>
              <button
                type="button"
                onClick={() => setNodeImportOpen(true)}
              >
                导入第一条线路
              </button>
            </section>
          )}

        {visitedPrimarySections.has("traffic") && (
        <section
          className="primary-screen primary-cached-screen primary-traffic-screen"
          id="traffic-center"
          hidden={primarySection !== "traffic"}
        >
        <UnifiedTrafficStatistics
          residentialDaily={residentialDailyTraffic}
          vpsDaily={vpsDailyTraffic}
          residentialToday={trafficView.total}
          vpsToday={vpsTrafficView.total}
          remainingGb={totalRemaining}
          onOpenResidential={() => toggleTrafficDetails("residential")}
          onOpenVps={() => toggleTrafficDetails("vps")}
        />
        {LEGACY_TRAFFIC_VIEW_ENABLED && (
        <section className="traffic-view-stack" aria-label="今日流量视图">
          {visibleProviders.length > 0 && (
            <details className="traffic-view glass-card" data-card-effect="nebula" open>
              <summary>
                <span className="traffic-view-icon residential" aria-hidden="true">⌁</span>
                <div>
                  <p>RESIDENTIAL TRAFFIC</p>
                  <h2>轮换住宅流量</h2>
                </div>
                <div className="traffic-total traffic-total-residential">
                  <span>今天已用</span>
                  <TrafficAmount value={trafficView.total} mode={trafficUnitMode} />
                  <small>剩余 {totalRemaining.toFixed(2)} GB</small>
                </div>
                <i className="traffic-chevron" aria-hidden="true">⌄</i>
              </summary>
              <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
              <div className="traffic-view-content">
                <div className="traffic-residential-livebar">
                  <span>
                    <i />
                    轮换住宅总剩余
                    <strong>{totalRemaining.toFixed(2)} GB</strong>
                  </span>
                  <small>
                    每 1 分钟更新 · {pageViewReady ? formatTime(data.updatedAt) : "--:--"}
                  </small>
                </div>
                <div className="traffic-chart-frame">
                  <div
                    className="traffic-chart traffic-chart-button"
                    data-traffic-kind="residential"
                    role="group"
                    onClick={(event) =>
                      selectTrafficPoint(
                        "residential",
                        event,
                        trafficView.bars.length,
                      )
                    }
                    aria-label="点按图表查看住宅代理对应时段流量"
                  >
                    {trafficView.bars.map((value, index) => (
                      <div className="traffic-bar-column" key={index}>
                        <i
                          style={{
                            height: `${Math.max(5, (value / trafficMax) * 100)}%`,
                          }}
                        />
                        <span>
                          {index % 2 === 0
                            ? String(index * 2).padStart(2, "0")
                            : ""}
                        </span>
                      </div>
                    ))}
                    {trafficCursor.residential !== null && (
                      <span
                        className={`traffic-chart-selection ${
                          trafficCursor.residential >= 6 ? "align-left" : ""
                        }`}
                        style={{
                          left: `${
                            ((trafficCursor.residential + 0.5) /
                              trafficView.bars.length) *
                            100
                          }%`,
                        }}
                      >
                        <i aria-hidden="true" />
                        <span>
                          <small>{trafficTimeRange(trafficCursor.residential)}</small>
                          <strong>
                            {formatTrafficInline(
                              trafficView.bars[trafficCursor.residential] ?? 0,
                              trafficUnitMode,
                            )}
                          </strong>
                          <em>今日合计 {formatGb(trafficView.total)}</em>
                        </span>
                      </span>
                    )}
                    <button
                      className="traffic-chart-hint"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleTrafficDetails("residential");
                      }}
                      aria-expanded={trafficDetailsKind === "residential"}
                      aria-label="打开住宅代理流量完整详情"
                    >
                      <span>
                        <small>{pageViewReady ? formatTime(data.updatedAt) : "--:--"}</small>
                        <strong>{trafficView.total.toFixed(2)}G</strong>
                      </span>
                      <i aria-hidden="true">↗</i>
                    </button>
                  </div>
                  <div className="traffic-chart-footnote" aria-hidden="true">
                    <span>00:00</span><strong>每柱 2 小时 · 点按查看</strong><span>24:00</span>
                  </div>
                </div>
                <div className="traffic-provider-row">
                  {visibleProviders.map((provider) => {
                    const usage = trafficView.providers.find(
                      (item) => item.source === provider.id,
                    )?.usedGb;
                    return (
                      <span key={provider.id}>
                        <i className={provider.id} />
                        {provider.name}
                        <strong>
                          {formatTrafficInline(usage ?? 0, trafficUnitMode)}
                        </strong>
                      </span>
                    );
                  })}
                </div>
                <button
                  className="traffic-detail-launcher"
                  type="button"
                  onClick={() => toggleTrafficDetails("residential")}
                  aria-expanded={trafficDetailsKind === "residential"}
                  aria-controls="traffic-details-residential"
                >
                  <span>
                    <strong>流量详情</strong>
                    <small>按服务商、时间、费用与统计边界查看</small>
                  </span>
                  <i aria-hidden="true">↗</i>
                </button>
                <p className="traffic-view-note">
                  服务商只返回总量，无法识别的网站流量归入“无法分类”；
                  住宅代理仅记录低流量 IP 出口检测，不提供链式测速。
                </p>
              </div>
            </details>
          )}
          {!archivedBuiltIns.includes("vps") && (
            <details className="traffic-view vps-traffic-view glass-card" data-card-effect="meteor" open>
              <summary>
                <span className="traffic-view-icon vps" aria-hidden="true">◇</span>
                <div>
                  <p>VPS TRAFFIC</p>
                  <h2>VPS 流量</h2>
                </div>
                <div className="traffic-total">
                  <span>今天已用</span>
                  <TrafficAmount value={vps.todayGb} mode={trafficUnitMode} />
                </div>
                <i className="traffic-chevron" aria-hidden="true">⌄</i>
              </summary>
              <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
              <div className="traffic-view-content">
                <div className="traffic-chart-frame vps">
                  <div
                    className="traffic-chart traffic-chart-button vps"
                    data-traffic-kind="vps"
                    role="group"
                    onClick={(event) =>
                      selectTrafficPoint("vps", event, vpsTrafficView.bars.length)
                    }
                    aria-label="点按图表查看 VPS 对应时段流量"
                  >
                    {vpsTrafficView.bars.map((value, index) => (
                      <div className="traffic-bar-column" key={index}>
                        <i
                          style={{
                            height: `${Math.max(
                              5,
                              (value / vpsTrafficMax) * 100,
                            )}%`,
                          }}
                        />
                        <span>
                          {index % 2 === 0
                            ? String(index * 2).padStart(2, "0")
                            : ""}
                        </span>
                      </div>
                    ))}
                    {trafficCursor.vps !== null && (
                      <span
                        className={`traffic-chart-selection ${
                          trafficCursor.vps >= 6 ? "align-left" : ""
                        }`}
                        style={{
                          left: `${
                            ((trafficCursor.vps + 0.5) /
                              vpsTrafficView.bars.length) *
                            100
                          }%`,
                        }}
                      >
                        <i aria-hidden="true" />
                        <span>
                          <small>{trafficTimeRange(trafficCursor.vps)}</small>
                          <strong>
                            {formatTrafficInline(
                              vpsTrafficView.bars[trafficCursor.vps] ?? 0,
                              trafficUnitMode,
                            )}
                          </strong>
                          <em>今日合计 {formatGb(vpsTrafficView.total)}</em>
                        </span>
                      </span>
                    )}
                    <button
                      className="traffic-chart-hint"
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleTrafficDetails("vps");
                      }}
                      aria-expanded={trafficDetailsKind === "vps"}
                      aria-label="打开 VPS 完整流量详情"
                    >
                      <span>
                        <small>
                          {vps.lastSeenAt ? formatTime(vps.lastSeenAt) : "--:--"}
                        </small>
                        <strong>{vpsTrafficView.total.toFixed(2)}G</strong>
                      </span>
                      <i aria-hidden="true">↗</i>
                    </button>
                  </div>
                  <div className="traffic-chart-footnote" aria-hidden="true">
                    <span>00:00</span><strong>每柱 2 小时 · 点按查看</strong><span>24:00</span>
                  </div>
                </div>
                <div className="traffic-provider-row single">
                  <span>
                    <i className="vps" />
                    {viewer.isOwner ? "TXwd · LA Ryzen" : "我的 VPS 实时监控"}
                    <strong>
                      {formatTrafficInline(vpsTrafficView.total, trafficUnitMode)}
                    </strong>
                  </span>
                </div>
                <button
                  className="traffic-detail-launcher vps"
                  type="button"
                  onClick={() => toggleTrafficDetails("vps")}
                  aria-expanded={trafficDetailsKind === "vps"}
                  aria-controls="traffic-details-vps"
                >
                  <span>
                    <strong>流量详情</strong>
                    <small>RX、TX、套餐参考与统计边界</small>
                  </span>
                  <i aria-hidden="true">↗</i>
                </button>
                <p className="traffic-view-note">
                  绑定 VPS 实时监控后每分钟统计一次；不能据此识别访问了哪个网站。
                </p>
              </div>
            </details>
          )}
        </section>
        )}

        {lowCount > 0 && (
          <aside className="alert-card glass-panel">
            <span className="alert-icon" aria-hidden="true">!</span>
            <div>
              <strong>{lowCount} 个账户流量偏低</strong>
              <p>
                {lowProviders
                  .slice(0, 2)
                  .map(
                    (provider) =>
                      `${provider.name} 剩余 ${formatGb(provider.remainingGb ?? 0)}`,
                  )
                  .join(" · ")}
                {lowCount > 2 ? ` · 另有 ${lowCount - 2} 个` : ""}
              </p>
            </div>
          </aside>
        )}

        {vps.connected &&
          !vps.online &&
          !archivedBuiltIns.includes("vps") && (
          <aside className="alert-card vps-offline-alert glass-panel">
            <span className="alert-icon" aria-hidden="true">!</span>
            <div>
              <strong>VPS 监控上报已中断</strong>
              <p>
                最后心跳：
                {pageViewReady ? formatHeartbeat(vps.lastSeenAt) : "同步中"}。
                这不等同于业务端口已经离线，系统每分钟重新检查。
              </p>
            </div>
          </aside>
        )}
        </section>
        )}

        {visitedPrimarySections.has("routes") && (
        <section
          className={`module-section ${
            routeCollapsed.subscription ? "is-collapsed" : ""
          }`}
          id="subscriptions"
          hidden={
            primarySection !== "routes" ||
            !routeSectionVisible("subscription") ||
            dedicatedNodeCategory === "subscription"
          }
        >
          <header className="module-heading">
            <span className="module-heading-icon subscription" aria-hidden="true">✦</span>
            <div>
              <p>LONG-TERM SERVICES</p>
              <h2>长期订阅</h2>
            </div>
            <div className="module-heading-actions">
              <span className="module-heading-category-label">长期订阅</span>
              {moduleCount(counts.subscription)}
              {routeViewMode === "card" && (
                <CategoryViewToggle
                  count={counts.subscription}
                  mode={cardViewModes.subscription}
                  onChange={(mode) => setCardViewMode("subscription", mode)}
                />
              )}
              <button
                className="add-resource-button"
                type="button"
                onClick={() => openEditor("subscription")}
              >
                ＋ 添加
              </button>
              <button
                className="collapse-section-button"
                type="button"
                onClick={() => toggleRouteSection("subscription")}
                aria-expanded={!routeCollapsed.subscription}
                aria-label={routeCollapsed.subscription ? "展开长期订阅" : "折叠长期订阅"}
              >
                <span aria-hidden="true">⌄</span>
              </button>
            </div>
          </header>

          {!routeCollapsed.subscription && (
          <CardCollection
            category="subscription"
            className="infrastructure-grid subscription-grid"
            mode={routeCollectionMode("subscription")}
            activeIndex={cardPositions.subscription}
            onPrevious={(count) => previousCard("subscription", count)}
            onNext={(count) => nextCard("subscription", count)}
            onOpenCard={routeSummaryAction("subscription")}
          >
            {viewer.isOwner && !archivedBuiltIns.includes("cloudflare") && (
              <article className="resource-card glass-card subscription-card" data-card-effect="aurora">
                <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
                <div className="resource-topline">
                  <span className="resource-logo subscription" aria-hidden="true">R2</span>
                  <div>
                    <h3>Cloudflare R2</h3>
                    <div className="route-card-subline">
                      <span className="route-category-chip">长期订阅</span>
                      <span>云端壁纸库</span>
                    </div>
                  </div>
                  <span className="status-pill live"><i />使用中</span>
                </div>
                <div className="subscription-category-timeline" aria-label="长期订阅摘要">
                  <span><i aria-hidden="true" /><small>当前状态</small><strong>已激活</strong></span>
                  <span><i aria-hidden="true" /><small>订阅周期</small><strong>长期 · 按月结算</strong></span>
                  <span><i aria-hidden="true" /><small>当前费用</small><strong>免费额度内</strong></span>
                </div>
                <LineDetails label="订阅资料">
                  <div className="resource-hero">
                    <div><span>订阅周期</span><strong>长期 · 按月结算</strong></div>
                    <div><span>当前套餐</span><strong>免费额度内</strong></div>
                  </div>
                  <div className="card-actions three-actions">
                    <a href={DETAILS.cloudflare.purchaseUrl} target="_blank" rel="noreferrer">
                      打开管理 <span aria-hidden="true">↗</span>
                    </a>
                    <button type="button" onClick={() => setRoutePreview(DETAILS.cloudflare)}>
                      查看说明
                    </button>
                    <button
                      className="danger-action"
                      type="button"
                      onClick={() => setBuiltInArchived("cloudflare", true)}
                    >
                      删除
                    </button>
                  </div>
                </LineDetails>
              </article>
            )}
            {customCards("subscription")}
          </CardCollection>
          )}
        </section>
        )}

        {visitedPrimarySections.has("routes") && (
        <section
          className={`module-section ${
            routeCollapsed.residential ? "is-collapsed" : ""
          }`}
          id="residential"
          hidden={
            primarySection !== "routes" ||
            !routeSectionVisible("residential") ||
            dedicatedNodeCategory === "residential"
          }
        >
          <header className="module-heading">
            <span className="module-heading-icon residential" aria-hidden="true">⌁</span>
            <div>
              <p>ROTATING RESIDENTIAL</p>
              <h2>住宅代理（轮换）</h2>
            </div>
            <div className="module-heading-actions">
              <span className="module-heading-category-label">住宅代理</span>
              {moduleCount(counts.residential)}
              <button
                className="add-resource-button"
                type="button"
                onClick={() => openEditor("residential")}
              >
                ＋ 添加
              </button>
              <button
                className="collapse-section-button"
                type="button"
                onClick={() => toggleRouteSection("residential")}
                aria-expanded={!routeCollapsed.residential}
                aria-label={
                  routeCollapsed.residential
                    ? "展开住宅代理"
                    : "折叠住宅代理"
                }
              >
                <span aria-hidden="true">⌄</span>
              </button>
            </div>
          </header>

          {!routeCollapsed.residential && (
          <CardCollection
            category="residential"
            className="provider-list"
            mode={routeCollectionMode("residential")}
            disablePaging
            activeIndex={cardPositions.residential}
            onPrevious={(count) => previousCard("residential", count)}
            onNext={(count) => nextCard("residential", count)}
            onOpenCard={routeSummaryAction("residential")}
          >
            {visibleProviders.map((provider) => {
              const probeResult = residentialProbeResults[provider.id] ?? null;
              const isLow =
                provider.remainingGb !== null && provider.remainingGb < 1;
              const compactRisk = !probeResult
                ? "待检测"
                : probeResult.riskAvailable === false ||
                    typeof probeResult.purityScore !== "number"
                  ? "证据不足"
                  : probeResult.purityScore >= 75
                    ? "较纯净"
                    : probeResult.purityScore >= 55
                      ? "一般"
                      : "风险较高";
              const ratio =
                provider.totalGb && provider.remainingGb !== null
                  ? Math.min(100, (provider.remainingGb / provider.totalGb) * 100)
                  : null;
              return (
                <article
                  className="provider-card glass-card"
                  data-card-effect={provider.id === "kookeey" ? "nebula" : "meteor"}
                  key={provider.id}
                >
                  <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
                  <span
                    className={`residential-corner-balance ${isLow ? "is-low" : ""}`}
                    aria-label={`剩余流量 ${formatGb(provider.remainingGb)}`}
                  >
                    {formatRemainingBadge(provider.remainingGb)}
                  </span>
                  <div className="provider-topline">
                    <div className={`provider-logo ${provider.id}`}>
                      {provider.id === "kookeey" ? "K" : "DI"}
                    </div>
                    <div className="provider-title">
                      <h3 title={provider.name}>{provider.name}</h3>
                      <div className="route-card-subline">
                        <span className="route-category-chip">住宅 IP（轮换）</span>
                        <span>{frontPreferenceLabel("residential")}</span>
                      </div>
                    </div>
                    <span
                      className={`status-pill route-node-risk ${
                        probeResult?.purityScore !== undefined &&
                        probeResult.purityScore >= 75
                          ? "is-good"
                          : ""
                      }`}
                    >
                      <i />
                      {compactRisk}
                    </span>
                  </div>
                  <div className="residential-passport-glance">
                    <span>
                      <small>当前出口</small>
                      <strong>{probeResult?.ip || "需要时检测"}</strong>
                      <em>{probeResult?.locationZh || probeResult?.country || provider.plan || "全球住宅出口"}</em>
                    </span>
                    <span>
                      <small>出口属性</small>
                      <strong>{probeResult?.ipType || probeResult?.networkType || "轮换住宅"}</strong>
                      <em>{probeResult?.asnOwner || probeResult?.organization || "证据待采样"}</em>
                    </span>
                    <div className="residential-passport-meter" data-unknown={ratio === null ? "true" : "false"}>
                      <i style={{ width: `${ratio ?? 0}%` }} />
                    </div>
                    <footer>
                      <span>剩余 <strong>{formatGb(provider.remainingGb)}</strong></span>
                      <span>{compactRisk}</span>
                    </footer>
                  </div>
                  {lineConnectionAction(provider.id, provider.name)}
                  <button
                    className="residential-console-trigger"
                    type="button"
                    onClick={() => openResidentialControl(provider)}
                    aria-label={`打开 ${provider.name} 住宅 IP 控制台`}
                  >
                    <span aria-hidden="true">⌁</span>
                    出口控制台
                    <i aria-hidden="true">›</i>
                  </button>
                  <ResidentialExitProbe
                    providerId={provider.id}
                    providerName={provider.name}
                    vpsConnected={vps.connected}
                    vpsOnline={vps.online}
                    onResult={handleResidentialProbeResult}
                  />
                  <LineDetails label="流量与账户详情">
                  <span className="type-chip">{provider.typeLabel}</span>
                  <div className="provider-balance">
                    <div>
                      <span>剩余流量</span>
                      <strong className={isLow ? "low" : ""}>
                        {formatGb(provider.remainingGb)}
                      </strong>
                    </div>
                    <div className="provider-expiry">
                      <span>有效期</span>
                      <strong>
                        {pageViewReady
                          ? formatExpiry(provider.expiresAt)
                          : "同步中"}
                      </strong>
                    </div>
                  </div>
                  <div className="price-strip">
                    <span>参考单价</span>
                    <strong>{provider.priceLabel}</strong>
                    <small>{provider.priceNote}</small>
                  </div>
                  {ratio !== null ? (
                    <div className="progress-track">
                      <span
                        className={isLow ? "low" : ""}
                        style={{ width: `${ratio}%` }}
                      />
                    </div>
                  ) : (
                    <div className="snapshot-line"><span /></div>
                  )}
                  <footer className="provider-footer">
                    <span>{provider.note ?? "连接正常"}</span>
                    <span>
                      {pageViewReady ? formatTime(data.updatedAt) : "--:--"}
                    </span>
                  </footer>
                  <div className="card-actions three-actions">
                    <a
                      href={DETAILS[provider.id].purchaseUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      购买流量 <span aria-hidden="true">↗</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => setRoutePreview(DETAILS[provider.id])}
                    >
                      查看说明
                    </button>
                    <button
                      className="danger-action"
                      type="button"
                      onClick={() => setBuiltInArchived(provider.id, true)}
                    >
                      删除
                    </button>
                  </div>
                  </LineDetails>
                </article>
              );
            })}
            {customCards("residential")}
          </CardCollection>
          )}
        </section>
        )}

        {visitedPrimarySections.has("routes") && (
        <section
          className={`module-section ${
            routeCollapsed.isp ? "is-collapsed" : ""
          }`}
          id="isp"
          hidden={
            primarySection !== "routes" ||
            !routeSectionVisible("isp") ||
            dedicatedNodeCategory === "isp"
          }
        >
          <header className="module-heading">
            <span className="module-heading-icon isp" aria-hidden="true">◎</span>
            <div>
              <p>STATIC ISP</p>
              <h2>ISP</h2>
            </div>
            <div className="module-heading-actions">
              <span className="module-heading-category-label">ISP</span>
              {moduleCount(counts.isp)}
              {routeViewMode === "card" && (
                <CategoryViewToggle
                  count={counts.isp}
                  mode={cardViewModes.isp}
                  onChange={(mode) => setCardViewMode("isp", mode)}
                />
              )}
              <button
                className="add-resource-button"
                type="button"
                onClick={() => openEditor("isp")}
              >
                ＋ 添加
              </button>
              <button
                className="collapse-section-button"
                type="button"
                onClick={() => toggleRouteSection("isp")}
                aria-expanded={!routeCollapsed.isp}
                aria-label={routeCollapsed.isp ? "展开 ISP" : "折叠 ISP"}
              >
                <span aria-hidden="true">⌄</span>
              </button>
            </div>
          </header>

          {!routeCollapsed.isp && (
          <CardCollection
            category="isp"
            className="infrastructure-grid"
            mode={routeCollectionMode("isp")}
            activeIndex={cardPositions.isp}
            onPrevious={(count) => previousCard("isp", count)}
            onNext={(count) => nextCard("isp", count)}
            onOpenCard={routeSummaryAction("isp")}
          >
            {viewer.isOwner && !archivedBuiltIns.includes("isp") && (
              <article className="resource-card glass-card isp-card" data-card-effect="bronze">
              <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
              <div className="resource-topline">
                <span className="resource-logo isp" aria-hidden="true">ISP</span>
                <div>
                  <h3>Proxy-Seller ISP</h3>
                  <div className="route-card-subline">
                    <span className="route-category-chip">ISP</span>
                    <span>{frontPreferenceLabel("isp")}</span>
                  </div>
                </div>
                <span className="status-pill live"><i />活跃</span>
              </div>
              {lineConnectionAction("isp", "Proxy-Seller ISP")}
              <div className="isp-category-path" aria-label="ISP 前置链路摘要">
                <span><i aria-hidden="true">▤</i><small>前置节点</small><strong>{frontPreferenceLabel("isp")}</strong></span>
                <b aria-hidden="true">⌁</b>
                <span><i aria-hidden="true">◎</i><small>固定出口</small><strong>208.214.164.118</strong></span>
              </div>
              <button
                className="residential-console-trigger"
                type="button"
                onClick={() => openIspControl()}
                aria-label="打开 ISP 前置与出口控制台"
              >
                <span aria-hidden="true">◎</span>
                前置与出口控制
                <i aria-hidden="true">›</i>
              </button>
              <LineQualitySummary
                evidence="尚未运行当前出口 IP 质量检测"
              />
              <LineDetails label="节点与购买资料">
              <div className="resource-hero">
                <div><span>节点 IP</span><strong>208.214.164.118</strong></div>
                <div><span>到期时间</span><strong>2026/8/7</strong></div>
              </div>
              <div className="resource-data-grid">
                <div><span>ASN</span><strong>AS701</strong></div>
                <div><span>运营商</span><strong>Verizon Business</strong></div>
                <div><span>数据库位置</span><strong>美国 · California</strong></div>
                <div><span>当前价格</span><strong>$3 / IP</strong></div>
              </div>
              <div className="purity-strip is-unknown">
                <div><span className="purity-dot" /><strong>未生成实时结论</strong></div>
                <span>历史资料不能代替当前出口检测</span>
              </div>
              <div className="card-actions three-actions">
                <a href={DETAILS.isp.purchaseUrl} target="_blank" rel="noreferrer">
                  购买或续费 <span aria-hidden="true">↗</span>
                </a>
                <button type="button" onClick={() => setRoutePreview(DETAILS.isp)}>
                  查看说明
                </button>
                <button
                  className="danger-action"
                  type="button"
                  onClick={() => setBuiltInArchived("isp", true)}
                >
                  删除
                </button>
              </div>
              </LineDetails>
              </article>
            )}
            {customCards("isp")}
          </CardCollection>
          )}
        </section>
        )}

        {visitedPrimarySections.has("routes") && (
        <section
          className={`module-section ${
            routeCollapsed.vps ? "is-collapsed" : ""
          }`}
          id="vps"
          hidden={
            primarySection !== "routes" ||
            !routeSectionVisible("vps") ||
            dedicatedNodeCategory === "vps"
          }
        >
          <header className="module-heading">
            <span className="module-heading-icon vps" aria-hidden="true">◇</span>
            <div>
              <p>CLOUD SERVER</p>
              <h2>VPS</h2>
            </div>
            <div className="module-heading-actions">
              <span className="module-heading-category-label">VPS</span>
              {moduleCount(counts.vps)}
              {routeViewMode === "card" && (
                <CategoryViewToggle
                  count={counts.vps}
                  mode={cardViewModes.vps}
                  onChange={(mode) => setCardViewMode("vps", mode)}
                />
              )}
              <button
                className="add-resource-button"
                type="button"
                onClick={() => openEditor("vps")}
              >
                ＋ 添加
              </button>
              <button
                className="collapse-section-button"
                type="button"
                onClick={() => toggleRouteSection("vps")}
                aria-expanded={!routeCollapsed.vps}
                aria-label={routeCollapsed.vps ? "展开 VPS" : "折叠 VPS"}
              >
                <span aria-hidden="true">⌄</span>
              </button>
            </div>
          </header>

          {!routeCollapsed.vps && (
          <CardCollection
            category="vps"
            className="infrastructure-grid"
            mode={routeCollectionMode("vps")}
            activeIndex={cardPositions.vps}
            onPrevious={(count) => previousCard("vps", count)}
            onNext={(count) => nextCard("vps", count)}
            onOpenCard={routeSummaryAction("vps")}
          >
            {(viewer.isOwner || vps.connected) &&
              !archivedBuiltIns.includes("vps") && (
              <div className="vps-node-stack">
                <article className="vps-node-card glass-card" data-card-effect="aurora">
                  <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
                  <div className="vps-node-topline">
                    <span className="vps-node-flag" aria-hidden="true">🇺🇸</span>
                    <div>
                      <h3>
                        {viewer.isOwner ? "美国 · 洛杉矶" : "我的 VPS 节点"}
                      </h3>
                      <div className="route-card-subline">
                        <span className="route-category-chip">VPS</span>
                        <span>
                          {viewer.isOwner
                            ? "38.49.59.20 · ZgoCloud"
                            : "实时监控节点"}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`vps-node-state ${
                        vps.online
                          ? "is-online"
                          : vps.connected
                            ? "is-warning"
                            : ""
                      }`}
                    >
                      <i />
                      <strong>
                        {vps.online
                          ? "在线"
                          : vps.connected
                            ? "中断"
                            : "待连接"}
                      </strong>
                    </span>
                  </div>

                  {lineConnectionAction("vps", "美国 · 洛杉矶 VPS")}
                  <div className="vps-category-glance">
                    {[
                      ["CPU", vps.latest ? `${vps.latest.cpuPercent.toFixed(0)}%` : "—"],
                      ["内存", vps.latest ? `${vps.latest.memoryPercent.toFixed(0)}%` : "—"],
                      ["磁盘", vps.latest ? `${vps.latest.diskPercent.toFixed(0)}%` : "—"],
                      ["今日流量", vps.connected ? formatGb(vps.todayGb) : "—"],
                    ].map(([label, value]) => (
                      <span key={label}><small>{label}</small><strong>{value}</strong></span>
                    ))}
                  </div>
                  <LineQualitySummary
                    evidence="服务器在线不等于 IP 纯净"
                  />
                  <LineDetails
                    label="监控与服务器详情"
                    hint="实时流量、状态与套餐配置"
                  >

                  <div className="vps-node-tags">
                    <span>VPS</span>
                    {viewer.isOwner && <span>Ubuntu 22.04</span>}
                    {viewer.isOwner && <span>标称 300 Mbps</span>}
                    <span className={vps.online ? "is-live" : ""}>
                      {vps.online
                        ? "每分钟上报"
                        : vps.connected
                          ? "心跳中断"
                          : "未绑定监控"}
                    </span>
                  </div>

                  <div className="vps-node-divider" />

                  <div className="vps-node-overview">
                    <div>
                      <span>运行状态</span>
                      <strong>
                        {vps.diagnosticRunning
                          ? "后台诊断中"
                          : vps.online
                            ? "持续上报"
                            : vps.connected
                              ? "等待心跳"
                              : "尚未连接"}
                      </strong>
                    </div>
                    <div>
                      <span>今日流量</span>
                      <strong>
                        {vps.connected
                          ? formatGb(vps.todayGb)
                          : "—"}
                      </strong>
                    </div>
                  </div>

                  {viewer.isOwner && (
                    <div
                      className="vps-node-plan-progress"
                      role="progressbar"
                      aria-label="VPS 今日流量占套餐参考上限"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={vpsPlanPercent}
                    >
                      <span
                        style={{
                          width: `${
                            vpsPlanPercent > 0
                              ? Math.max(1.2, vpsPlanPercent)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                  )}

                  <div className="vps-node-actions is-monitor-only">
                    <button
                      type="button"
                      onClick={() => setVpsMonitorOpen((value) => !value)}
                      aria-expanded={vpsMonitorOpen}
                    >
                      {vpsMonitorOpen ? "收起监控" : "查看监控"}
                    </button>
                  </div>

                {vpsMonitorOpen && (
                  <section
                    className={`vps-monitor-card glass-card ${
                      vps.online ? "" : "is-stale"
                    }`}
                    aria-label="VPS 详细监控"
                  >
                    <header className="vps-monitor-heading">
                      <div>
                        <p>{vps.online ? "LIVE MONITOR" : "LAST SNAPSHOT"}</p>
                        <h3>
                          {vps.online
                            ? "实时监控"
                            : vps.connected
                              ? "最近一次监控"
                              : "监控尚未连接"}
                        </h3>
                      </div>
                      <span
                        className={
                          vps.online
                            ? "is-live"
                            : vps.connected
                              ? "is-warning"
                              : ""
                        }
                      >
                        <i />
                        {vps.online
                          ? "在线"
                          : vps.connected
                            ? "上报中断"
                            : "未绑定"}
                      </span>
                    </header>

                    <div className="vps-monitor-grid">
                      <article>
                        <span>今日总流量</span>
                        <strong>
                          {vps.connected
                            ? formatGb(vps.todayGb)
                            : "—"}
                        </strong>
                      </article>
                      <article>
                        <span>下载 RX</span>
                        <strong>
                          {vps.connected
                            ? formatGb(vps.todayRxGb)
                            : "—"}
                        </strong>
                      </article>
                      <article>
                        <span>上传 TX</span>
                        <strong>
                          {vps.connected
                            ? formatGb(vps.todayTxGb)
                            : "—"}
                        </strong>
                      </article>
                      {[
                        ["CPU", vps.latest?.cpuPercent],
                        ["内存", vps.latest?.memoryPercent],
                        ["磁盘", vps.latest?.diskPercent],
                      ].map(([label, rawValue]) => {
                        const value =
                          typeof rawValue === "number" ? rawValue : null;
                        return (
                          <article key={String(label)}>
                            <span>{label}</span>
                            <strong>
                              {value === null ? "—" : `${value.toFixed(1)}%`}
                            </strong>
                            <i>
                              <b
                                style={{
                                  width: `${
                                    value === null
                                      ? 0
                                      : Math.min(100, Math.max(0, value))
                                  }%`,
                                }}
                              />
                            </i>
                          </article>
                        );
                      })}
                    </div>

                    <div className="vps-monitor-heartbeat">
                      <span>
                        <small>最后心跳</small>
                        <strong>
                          {pageViewReady
                            ? formatHeartbeat(vps.lastSeenAt)
                            : "同步中"}
                        </strong>
                      </span>
                      <p>
                        {vps.connected
                          ? vps.diagnosticRunning
                            ? `后台任务：${
                                vps.diagnosticStage || "诊断中"
                              }，完成后补报基础流量。`
                            : "监控代理每分钟上报；连续约 3 分钟没有心跳才标记为中断。"
                          : "连接 VPS 监控后，这里才会显示服务器真实数据。"}
                      </p>
                    </div>

                    {viewer.isOwner && (
                      <details className="vps-monitor-specs">
                        <summary>
                          <span>
                            <strong>手动记录的套餐配置</strong>
                            <small>标称参数，购买其他 VPS 时用于对照</small>
                          </span>
                          <b>⌄</b>
                        </summary>
                        <div className="vps-monitor-spec-grid">
                          <span><small>系统</small><strong>Ubuntu 22.04</strong></span>
                          <span><small>CPU</small><strong>1 核</strong></span>
                          <span><small>内存</small><strong>1 GB</strong></span>
                          <span><small>硬盘</small><strong>25 GB</strong></span>
                          <span><small>标称带宽</small><strong>300 Mbps</strong></span>
                          <span><small>套餐流量</small><strong>1024 GB</strong></span>
                          <span><small>位置</small><strong>美国 · 洛杉矶</strong></span>
                          <span><small>记录到期</small><strong>2026/10/6</strong></span>
                        </div>
                      </details>
                    )}

                    <div className="vps-monitor-actions">
                      <button
                        type="button"
                        onClick={() => setPairingOpen(true)}
                      >
                        {vps.connected ? "管理监控" : "绑定监控"}
                      </button>
                      {viewer.isOwner && (
                        <a
                          href={DETAILS.vps.purchaseUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          续费 <span aria-hidden="true">↗</span>
                        </a>
                      )}
                      {viewer.isOwner && (
                        <button
                          type="button"
                          onClick={() => setRoutePreview(DETAILS.vps)}
                        >
                          说明
                        </button>
                      )}
                      <button
                        className="danger-action"
                        type="button"
                        onClick={() => setBuiltInArchived("vps", true)}
                      >
                        删除节点
                      </button>
                    </div>
                  </section>
                )}
                  </LineDetails>
                </article>
              </div>
            )}
            {customCards("vps")}
          </CardCollection>
          )}
        </section>
        )}

        {visitedPrimarySections.has("routes") && (
        <section
          className={`module-section ${
            routeCollapsed.vpn ? "is-collapsed" : ""
          }`}
          id="vpn"
          hidden={
            primarySection !== "routes" ||
            !routeSectionVisible("vpn") ||
            dedicatedNodeCategory === "vpn"
          }
        >
          <header className="module-heading">
            <span className="module-heading-icon vpn" aria-hidden="true">⌾</span>
            <div>
              <p>PRIVATE NETWORK</p>
              <h2>VPN</h2>
            </div>
            <div className="module-heading-actions">
              <span className="module-heading-category-label">VPN</span>
              {moduleCount(counts.vpn)}
              {routeViewMode === "card" && (
                <CategoryViewToggle
                  count={counts.vpn}
                  mode={cardViewModes.vpn}
                  onChange={(mode) => setCardViewMode("vpn", mode)}
                />
              )}
              <button
                className="add-resource-button"
                type="button"
                onClick={() => openEditor("vpn")}
              >
                ＋ 添加
              </button>
              <button
                className="collapse-section-button"
                type="button"
                onClick={() => toggleRouteSection("vpn")}
                aria-expanded={!routeCollapsed.vpn}
                aria-label={routeCollapsed.vpn ? "展开 VPN" : "折叠 VPN"}
              >
                <span aria-hidden="true">⌄</span>
              </button>
            </div>
          </header>

          {!routeCollapsed.vpn &&
          (resourcesByCategory.vpn.length === 0 ? (
            <article className="vpn-empty glass-card">
              <div className="empty-orb" aria-hidden="true"><span>⌾</span></div>
              <h3>添加你的第一个 VPN</h3>
              <p>服务商、套餐、节点、到期时间和登录信息都可以由你自己维护。</p>
              <button
                className="empty-action"
                type="button"
                onClick={() => openEditor("vpn")}
              >
                ＋ 添加 VPN
              </button>
            </article>
          ) : (
            <>
              <div className="vpn-directory-tools glass-card">
                <label>
                  <span aria-hidden="true">⌕</span>
                  <input
                    type="search"
                    value={vpnSearch}
                    onChange={(event) => setVpnSearch(event.target.value)}
                    placeholder="搜索国家、城市、服务商或节点"
                    aria-label="搜索 VPN 节点"
                  />
                </label>
                <span>{visibleVpnResources.length} 个节点</span>
              </div>
              {visibleVpnResources.length > 0 ? (
                <CardCollection
                  category="vpn"
                  className="infrastructure-grid vpn-directory-list"
                  mode="expanded"
                  activeIndex={cardPositions.vpn}
                  onPrevious={(count) => previousCard("vpn", count)}
                  onNext={(count) => nextCard("vpn", count)}
                >
                  {customCards("vpn", visibleVpnResources)}
                </CardCollection>
              ) : (
                <article className="vpn-search-empty glass-card">
                  <span aria-hidden="true">⌕</span>
                  <strong>没有匹配的 VPN 节点</strong>
                  <small>换一个国家、城市或服务商名称试试</small>
                </article>
              )}
            </>
          ))}
        </section>
        )}

        {visitedPrimarySections.has("routes") && (
          <div
            className="route-sidebar-clear"
            hidden={primarySection !== "routes"}
            aria-hidden="true"
          />
        )}
        </div>
      </section>

      <nav
        className={`primary-bottom-nav glass-panel ${navDragTarget !== null ? "is-dragging" : ""}`}
        aria-label="主要功能导航"
        onPointerDown={handlePrimaryNavPointerDown}
        onPointerMove={handlePrimaryNavPointerMove}
        onPointerUp={handlePrimaryNavPointerUp}
        onPointerCancel={handlePrimaryNavPointerCancel}
      >
        <span className="bottom-nav-art" aria-hidden="true"><i /><i /><i /></span>
        <span
          className="primary-nav-drag-pill"
          style={
            {
              "--nav-drag-index": navDragTarget ?? primarySectionIndex,
            } as CSSProperties
          }
          aria-hidden="true"
        />
        {PRIMARY_NAV_ITEMS.map((item) => (
          <button
            className={[
              visiblePrimarySection === item.id ? "is-active" : "",
              primarySpark === item.id ? "is-sparking" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            type="button"
            onClick={() => {
              if (navSuppressClick.current) return;
              selectPrimarySection(item.id);
            }}
            aria-current={primarySection === item.id ? "page" : undefined}
            aria-label={item.label}
            key={item.id}
          >
            <span className="primary-nav-icon" aria-hidden="true">
              {item.icon}
            </span>
            <strong>{item.label}</strong>
            <span className="primary-nav-spark" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
          </button>
        ))}
      </nav>

      <RouteQuickPeek
        details={routePreview}
        meta={routePreviewMeta}
        onClose={() =>
          runRouteTransition(() => setRoutePreview(null))
        }
        onManage={(details) => {
          const customItem = customResources.find(
            (item) => item.id === details.id,
          );
          if (customItem) {
            runRouteTransition(() => {
              setRoutePreview(null);
              openEditor(customItem.category, customItem);
            });
          } else openRouteDetails(details);
        }}
      />

      {message && <div className="toast" role="status">{message}</div>}

      {preparedResourceDetails && (
        <div
          className="resource-details-cache-shell"
          hidden={!selectedDetails}
        >
          <Suspense fallback={<DeferredPanelFallback label="节点资料" />}>
            <ResourceDetailsSheet
              details={preparedResourceDetails}
              open={Boolean(selectedDetails)}
              wallpaperUrl={`/api/wallpapers/${currentWallpaper.filename}`}
              vpsConnected={vps.connected}
              vpsTelemetry={vps}
              frontNodeLabel={frontPreferenceLabel("isp")}
              initialPanel={selectedDetailsPanel}
              onPanelChange={(panel) => setSelectedDetailsPanel(panel)}
              onDeleteResource={
                preparedResourceDetails.id.startsWith("custom_")
                  ? () => deleteImportedNode(preparedResourceDetails.id)
                  : undefined
              }
              onManage={preparedResourceDetails.id.startsWith("custom_") ? () => {
                const item = customResources.find(
                  (entry) => entry.id === preparedResourceDetails.id,
                );
                if (!item) return;
                runRouteTransition(() => {
                  setSelectedDetails(null);
                  setEditorItem(item);
                  setEditorCategory(item.category);
                });
              } : undefined}
              onClose={closeDetails}
            />
          </Suspense>
        </div>
      )}
      {editorCategory && (
        <Suspense fallback={<DeferredPanelFallback label="项目编辑" />}>
          <ResourceEditorSheet
            category={editorCategory}
            item={editorItem}
            wallpaperUrl={`/api/wallpapers/${currentWallpaper.filename}`}
            onClose={() => {
              runRouteTransition(() => {
                setEditorCategory(null);
                setEditorItem(null);
              });
            }}
            onSaved={handleResourceSaved}
          />
        </Suspense>
      )}
      {nodeImportOpen && (
        <Suspense fallback={<DeferredPanelFallback label="导入节点" />}>
          <NodeImportSheet
            open
            bridge={nativeProxy}
            username={viewer.username}
            wallpaperUrl={`/api/wallpapers/${currentWallpaper.filename}`}
            onClose={() => setNodeImportOpen(false)}
            onImported={(item, importMessage) => {
              handleResourceSaved(item, "saved");
              setPreferredConnectionId(item.id);
              setMessage(importMessage);
            }}
          />
        </Suspense>
      )}
      {pairingOpen && (
        <Suspense fallback={<DeferredPanelFallback label="VPS 绑定" />}>
          <VpsPairingSheet
            open
            connected={vps.connected}
            onClose={() => setPairingOpen(false)}
          />
        </Suspense>
      )}
      {residentialControlTarget && (
        <Suspense fallback={<DeferredPanelFallback label="住宅 IP 控制台" />}>
          <ResidentialControlSheet
            target={{
              ...residentialControlTarget,
              probe:
                residentialProbeResults[residentialControlTarget.id] ??
                residentialControlTarget.probe,
            }}
            wallpaperUrl={`/api/wallpapers/${currentWallpaper.filename}`}
            bridge={nativeProxy}
            username={viewer.username}
            frontNodes={frontNodeChoices}
            frontPreference={
              frontNodePreferences[
                residentialControlTarget.kind === "isp" ? "isp" : "residential"
              ]
            }
            onClose={() => setResidentialControlTarget(null)}
            onSaved={(copy) => setMessage(copy)}
            onFrontPreferenceSaved={(preference) =>
              setFrontNodePreferences((current) => ({
                ...current,
                [residentialControlTarget.kind === "isp" ? "isp" : "residential"]:
                  preference,
              }))
            }
            onRequestProbe={(providerId) => {
              if (!vps.connected || !vps.online) {
                setMessage("请先确认 VPS 监控在线，再启动住宅出口小探针");
                return;
              }
              window.dispatchEvent(
                new CustomEvent("tianxia-residential-probe-request", {
                  detail: { providerId },
                }),
              );
              setMessage("已启动低流量出口小探针，结果会自动回到工作台");
            }}
          />
        </Suspense>
      )}
      {appearanceOpen && (
        <div
          className="wallpaper-backdrop"
          role="presentation"
          onMouseDown={closeSettings}
        >
          <section
            className="wallpaper-settings"
            data-card-effect="prism"
            role="dialog"
            aria-modal="true"
            aria-labelledby="appearance-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
            <div className="sheet-handle" aria-hidden="true" />
            <header className="wallpaper-settings-header">
              <div>
                <p>SETTINGS</p>
                <h2 id="appearance-title">设置中心</h2>
              </div>
              <button
                type="button"
                onClick={closeSettings}
                aria-label="关闭设置中心"
              >
                ×
              </button>
            </header>

            <section className="settings-group" aria-labelledby="display-settings-title">
              <header className="settings-group-heading">
                <span className="settings-icon display" aria-hidden="true">▦</span>
                <div>
                  <strong id="display-settings-title">数据显示</strong>
                  <small>选择流量数值的显示方式</small>
                </div>
              </header>

              <div className="settings-row settings-row-stacked">
                <div>
                  <strong>流量单位</strong>
                  <span>
                    {trafficUnitMode === "both"
                      ? "同时显示 GB 与换算后的 MB"
                      : trafficUnitMode === "auto"
                        ? "根据流量大小自动选择单位"
                        : "统一只显示 GB"}
                  </span>
                </div>
                <div className="page-view-toggle traffic-unit-toggle">
                  <button
                    type="button"
                    className={trafficUnitMode === "both" ? "is-active" : ""}
                    onClick={() => setTrafficUnitMode("both")}
                    aria-pressed={trafficUnitMode === "both"}
                  >
                    GB + MB
                  </button>
                  <button
                    type="button"
                    className={trafficUnitMode === "auto" ? "is-active" : ""}
                    onClick={() => setTrafficUnitMode("auto")}
                    aria-pressed={trafficUnitMode === "auto"}
                  >
                    自动
                  </button>
                  <button
                    type="button"
                    className={trafficUnitMode === "gb" ? "is-active" : ""}
                    onClick={() => setTrafficUnitMode("gb")}
                    aria-pressed={trafficUnitMode === "gb"}
                  >
                    仅 GB
                  </button>
                </div>
                <p className="traffic-conversion-preview">
                  示例：0.07 GB ≈ 71.68 MB
                </p>
              </div>
              <div className="settings-row motion-settings-row">
                <div>
                  <strong>减少动态</strong>
                  <span>
                    {motionMode === "rich"
                      ? "当前动态拉满：星河、流体、粒子与触控光效全部开启"
                      : "已恢复简约：关闭持续动画，只保留静态层次"}
                  </span>
                </div>
                <button
                  type="button"
                  className={`switch ${motionMode !== "rich" ? "is-on" : ""}`}
                  role="switch"
                  aria-checked={motionMode !== "rich"}
                  onClick={() =>
                    setMotionMode((value) => value === "rich" ? "still" : "rich")
                  }
                >
                  <i />
                </button>
              </div>
              <div className="settings-row traffic-hint-setting">
                <div>
                  <strong>流量提示</strong>
                  <span>显示线路栏的已用与总流量；无法计量时明确提示</span>
                </div>
                <button
                  type="button"
                  className={`switch ${showTrafficHints ? "is-on" : ""}`}
                  role="switch"
                  aria-checked={showTrafficHints}
                  onClick={() => setShowTrafficHints((value) => !value)}
                >
                  <i />
                </button>
              </div>
            </section>

            <section className="settings-group" aria-labelledby="appearance-settings-title">
              <header className="settings-group-heading">
                <span className="settings-icon appearance" aria-hidden="true">◐</span>
                <div>
                  <strong id="appearance-settings-title">外观与壁纸</strong>
                  <small>背景、轮换频率和毛玻璃效果</small>
                </div>
              </header>

            <section className="meter-skin-control" aria-labelledby="meter-skin-title">
              <header>
                <div>
                  <strong id="meter-skin-title">流体能量条</strong>
                  <span>{activeMeterSkin.collection} · {activeMeterSkin.label}</span>
                </div>
                <b>
                  {String(activeMeterSkinIndex + 1).padStart(2, "0")} / {METER_SKIN_COUNT}
                </b>
              </header>
              <div
                className="route-current-flow meter-skin-preview"
                data-meter-pattern={activeMeterSkin.pattern}
                aria-hidden="true"
              >
                <svg
                  className="route-current-flow-ghost"
                  viewBox="0 0 100 20"
                  preserveAspectRatio="none"
                >
                  <path d="M0 10 C8 2 14 18 23 10 S39 3 49 10 S65 17 75 10 S91 4 100 10" />
                  <path d="M0 11 C10 6 15 14 25 9 S41 7 52 11 S68 13 79 9 S92 7 100 10" />
                  <path d="M0 9 C9 12 17 5 28 11 S45 13 57 8 S72 6 83 11 S94 12 100 9" />
                </svg>
                <div className="route-current-flow-art" aria-hidden="true" />
                <span style={{ width: "62%" }}>
                  <svg
                    className="route-current-flow-gold"
                    viewBox="0 0 100 20"
                    preserveAspectRatio="none"
                  >
                    <path d="M0 10 C8 2 14 18 23 10 S39 3 49 10 S65 17 75 10 S91 4 100 10" />
                    <path d="M0 11 C10 6 15 14 25 9 S41 7 52 11 S68 13 79 9 S92 7 100 10" />
                    <path d="M0 9 C9 12 17 5 28 11 S45 13 57 8 S72 6 83 11 S94 12 100 9" />
                  </svg>
                  <i /><i /><i /><i /><i /><i />
                </span>
                <b style={{ left: "62%" }} />
              </div>
              <div className="meter-skin-actions">
                <button type="button" onClick={() => moveMeterSkin(-1)}>← 上一款</button>
                <button
                  type="button"
                  onClick={() => {
                    const nextIndex = Math.floor(Math.random() * METER_SKINS.length);
                    setMeterSkinId(METER_SKINS[nextIndex].id);
                  }}
                >
                  随机
                </button>
                <button type="button" onClick={() => moveMeterSkin(1)}>下一款 →</button>
              </div>
            </section>

            <div
              className="wallpaper-preview"
              style={{
                backgroundImage: `url("/api/wallpapers/${currentWallpaper.filename}")`,
              }}
            >
              <span>
                {String(currentWallpaper.index).padStart(2, "0")} / {WALLPAPERS.length}
              </span>
              <div>
                <small>{CATEGORY_LABELS[currentWallpaper.category]}</small>
                <strong>{currentWallpaper.title}</strong>
              </div>
            </div>

            <div className="wallpaper-controls">
              <button type="button" onClick={() => moveWallpaper(-1)}>← 上一张</button>
              <button type="button" onClick={() => moveWallpaper(1)}>下一张 →</button>
            </div>

            <div className="wallpaper-option">
              <div>
                <strong>自动轮换</strong>
              </div>
              <button
                type="button"
                className={`switch ${wallpaperAuto ? "is-on" : ""}`}
                role="switch"
                aria-checked={wallpaperAuto}
                onClick={() => setWallpaperAuto((value) => !value)}
              >
                <i />
              </button>
            </div>

            <label className="wallpaper-interval">
              <span>轮换间隔</span>
              <select
                value={wallpaperInterval}
                onChange={(event) => setWallpaperInterval(Number(event.target.value))}
                disabled={!wallpaperAuto}
              >
                {WALLPAPER_INTERVALS.map((item) => (
                  <option value={item.value} key={item.value}>{item.label}</option>
                ))}
              </select>
            </label>

            <section className="glass-control" aria-labelledby="glass-control-title">
              <header>
                <div>
                  <strong id="glass-control-title">毛玻璃强度</strong>
                  <span>
                    {glassIntensity === 0
                      ? "已关闭磨砂"
                      : glassIntensity < 40
                        ? "轻透"
                        : glassIntensity < 75
                          ? "默认"
                          : "加重"}
                  </span>
                </div>
                <b>{glassIntensity}%</b>
              </header>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                value={glassIntensity}
                onChange={(event) => setGlassIntensity(Number(event.target.value))}
                aria-label="毛玻璃强度"
              />
              <div className="glass-presets">
                <button type="button" onClick={() => setGlassIntensity(0)}>关闭</button>
                <button type="button" onClick={() => setGlassIntensity(35)}>轻透</button>
                <button type="button" onClick={() => setGlassIntensity(58)}>默认</button>
                <button type="button" onClick={() => setGlassIntensity(88)}>加重</button>
              </div>
            </section>
            </section>

            {archivedBuiltIns.length > 0 && (
              <section className="archive-manager" aria-labelledby="archive-title">
                <header>
                  <div>
                    <strong id="archive-title">已删除项目</strong>
                    <span>删除不会清空说明与账号资料，可以随时恢复。</span>
                  </div>
                  <b>{archivedBuiltIns.length}</b>
                </header>
                <div>
                  {archivedBuiltIns.map((resourceId) => (
                    <button
                      type="button"
                      key={resourceId}
                      onClick={() => setBuiltInArchived(resourceId, false)}
                    >
                      <span>{BUILT_IN_LABELS[resourceId]}</span>
                      <strong>恢复</strong>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <a
              className="wallpaper-source"
              href={currentWallpaper.sourceUrl}
              target="_blank"
              rel="noreferrer"
            >
              图片来源：哲风壁纸 <span aria-hidden="true">↗</span>
            </a>
            <p className="wallpaper-note">
              外观、页面显示和流量单位只保存在当前设备；账号、订阅和自定义项目同步到云端。
            </p>
          </section>
        </div>
      )}
    </main>
  );
}

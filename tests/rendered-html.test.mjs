import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

test("ships the debug-app route home, dedicated categories and a residential exit probe", async () => {
  const [dashboard, billing, resourceSheet, workbench, probe, detector, styles, controlStyles] = await Promise.all([
    source("app/dashboard-client.tsx"),
    source("app/billing-center.tsx"),
    source("app/resource-details-sheet.tsx"),
    source("app/connection-profile-workbench.tsx"),
    source("app/residential-exit-probe.tsx"),
    source("app/ip-detector-widget.tsx"),
    source("app/globals.css"),
    source("app/control-center.css"),
  ]);

  const categoryLabels = [
    '"住宅代理（轮换）"',
    '"ISP"',
    '"VPS"',
    '"VPN"',
    '"长期订阅"',
  ];
  for (const label of categoryLabels) {
    assert.match(dashboard, new RegExp(label.replace(/[（）]/g, "\\$&")));
  }
  assert.match(dashboard, /type RouteViewMode = "orbit" \| "list" \| "card" \| "grid" \| "sidebar"/);
  assert.doesNotMatch(dashboard, /function RouteGalaxy/);
  assert.match(dashboard, /function RouteDebugHome/);
  assert.match(dashboard, /function ResidentialNodesPage/);
  assert.match(dashboard, /function IspNodesPage/);
  assert.match(dashboard, /function VpnNodesPage/);
  assert.match(dashboard, /function VpsNodesPage/);
  assert.match(dashboard, /function SubscriptionNodesPage/);
  assert.match(dashboard, /residential-node-passport/);
  assert.match(dashboard, /node-overflow-menu/);
  assert.doesNotMatch(dashboard, /左滑已导入节点/);
  assert.doesNotMatch(dashboard, /swipe-node-actions/);
  assert.doesNotMatch(dashboard, /is-featured/);
  assert.match(dashboard, /vpn-country-groups/);
  assert.match(dashboard, /vps-server-stack/);
  assert.match(dashboard, /dedicatedNodeCategory === "isp"/);
  assert.match(dashboard, /isp-node-ticket/);
  assert.match(dashboard, /subscription-ledger/);
  assert.match(dashboard, /前置偏好/);
  assert.match(dashboard, /天下无敌调试版线路主页/);
  assert.match(dashboard, /data-route-home-style="minimal"/);
  assert.match(dashboard, /routeViewMode === "orbit" && \(/);
  assert.doesNotMatch(dashboard, /routeHomeStyle/);
  assert.match(dashboard, /function RouteHomeConnectionCard/);
  assert.match(dashboard, /className="route-home-connection-details"/);
  assert.match(dashboard, /当前连接/);
  assert.match(dashboard, /资源同步/);
  assert.match(dashboard, /导入连接/);
  assert.match(dashboard, /仅同步名称、分类和协议元数据/);
  assert.match(dashboard, /className="route-debug-category-grid"/);
  assert.match(styles, /线路主页唯一版本：对齐天下无敌原生调试版/);
  assert.match(styles, /\.route-debug-home/);
  assert.match(styles, /\.route-debug-category-grid/);
  assert.doesNotMatch(dashboard, /线路星图连接总览|route-galaxy|galaxy-v2/);
  assert.doesNotMatch(styles, /线路星图连接总览|route-galaxy|galaxy-v2|route-minimal-index|galaxy-connection/);
  assert.match(styles, /三类节点页：住宅护照/);
  assert.match(styles, /isp-node-ticket/);
  assert.match(styles, /subscription-ledger/);
  assert.match(styles, /住宅 IP 视觉冻结卡 v1：唯一生效的住宅资源页结构/);
  assert.match(styles, /scroll-snap-type: x mandatory/);
  assert.doesNotMatch(dashboard, />资源星系</);
  assert.match(dashboard, /connecting \? "连接中" : "连接"/);
  assert.match(dashboard, /routeViewMode === "orbit"/);
  assert.match(dashboard, /onOpenCategory=\{\(category\)/);
  assert.match(dashboard, /tianxia_route_layout_v2/);
  assert.match(dashboard, /ROUTE_FILTER_ITEMS/);
  assert.doesNotMatch(dashboard, /className={`route-category-selector/);
  for (const label of ["住宅 IP", "ISP", "VPS", "VPN"]) {
    assert.match(dashboard, new RegExp(`label: "${label}"`));
  }
  const routeFilters = dashboard.slice(
    dashboard.indexOf("const ROUTE_FILTER_ITEMS"),
    dashboard.indexOf("const DEFAULT_ROUTE_COLLAPSED"),
  );
  assert.doesNotMatch(routeFilters, /长期订阅/);
  assert.match(dashboard, /routeCollapsed/);
  assert.doesNotMatch(routeFilters, /subscription/);
  assert.match(dashboard, /frontNodeChoices/);
  const frontNodeChoicesSource = dashboard.slice(
    dashboard.indexOf("const frontNodeChoices"),
    dashboard.indexOf("const selectedConnectionOption"),
  );
  assert.match(frontNodeChoicesSource, /option\.category === "vps"/);
  assert.match(frontNodeChoicesSource, /option\.category === "vpn"/);
  assert.doesNotMatch(frontNodeChoicesSource, /option\.category === "isp"/);
  assert.match(dashboard, /data-route-category=\{routeCategory\}/);
  assert.match(dashboard, /aria-expanded=\{!routeCollapsed\.residential\}/);
  assert.match(dashboard, /<BillingCenter/);
  assert.match(dashboard, /<ResidentialExitProbe/);
  assert.doesNotMatch(dashboard, /<CountryProbeWidget/);
  assert.doesNotMatch(dashboard, /<NetworkDiagnosticsWidget/);
  assert.match(dashboard, /currentOnly/);
  assert.match(dashboard, /节点连接/);
  assert.match(dashboard, /lineConnectionAction/);
  assert.match(dashboard, /route-current-card/);
  assert.match(dashboard, /handleQuickConnect/);
  assert.match(dashboard, /出口 IP/);
  assert.match(dashboard, /企业 \/ ASN 所有者/);
  assert.match(dashboard, /<small>剩余流量<\/small>/);
  assert.match(dashboard, /<small>总流量<\/small>/);
  assert.match(dashboard, /className="route-current-speed"/);
  assert.match(dashboard, /route-current-flow/);
  assert.match(dashboard, /route-card-details/);
  assert.match(dashboard, /route-quality-summary/);
  assert.match(dashboard, /quick-connect-dock/);
  assert.doesNotMatch(dashboard, /node-connection-backdrop/);
  assert.doesNotMatch(dashboard, /dashboard-quick-tools/);
  assert.doesNotMatch(dashboard, /<TrafficProtectionSheet/);
  assert.doesNotMatch(dashboard, /流量保险丝/);
  assert.doesNotMatch(dashboard, /module-nav-shell/);

  assert.match(billing, /账单与成本中心/);
  assert.match(billing, /记录新账单/);
  assert.match(billing, /所有网络资源与长期订阅/);
  assert.match(billing, /FIRST ENTRY/);
  assert.match(billing, /从第一笔开始建立账本/);
  assert.match(billing, /billing-detail-timeline/);
  assert.match(billing, /billing-detail-cost/);
  assert.match(billing, /每 GB 成本/);
  assert.match(billing, /embedded/);
  assert.match(resourceSheet, /resource-details-overflow/);
  assert.doesNotMatch(resourceSheet, />管理 \/ 删除</);
  assert.doesNotMatch(resourceSheet, />管理与删除</);
  assert.match(resourceSheet, /<strong>待检测<\/strong>/);
  assert.match(workbench, /5 秒后删除账号记录与手机本机加密配置/);
  assert.match(workbench, /撤销删除/);
  assert.match(probe, /本次住宅出口/);
  assert.match(probe, /\/api\/proxy-check\?jobId=/);
  assert.match(probe, /ownerCompanyRelation/);
  assert.match(probe, /riskAvailable === false/);
  assert.match(probe, /单次约数 KB/);
  assert.match(probe, /residential-probe-quality/);
  assert.match(detector, /currentOnly/);
  assert.match(styles, /\.line-connection-action/);
  assert.match(controlStyles, /\.quick-connect-dock/);
  assert.match(controlStyles, /\.billing-center-backdrop/);
  assert.match(controlStyles, /\.billing-empty-orbit/);
  assert.match(controlStyles, /billing-ledger-orbit/);
  assert.match(controlStyles, /账单时间轴与切角费用总览/);
  assert.match(styles, /节点视觉重建：切角、细金线与真实状态优先/);
  assert.match(styles, /\.route-view-switcher/);
  assert.match(dashboard, /setRouteViewMode\("orbit"\)/);
  assert.match(styles, /Four view signatures/);
  assert.match(styles, /txwd-list-arrive/);
  assert.match(styles, /txwd-card-arrive/);
  assert.match(styles, /txwd-grid-arrive/);
  assert.match(styles, /txwd-sidebar-arrive/);
  assert.match(styles, /Shared anti-clipping contract/);
  assert.match(styles, /\.quick-connect-card/);
  assert.match(styles, /\.route-card-details/);
  assert.match(dashboard, /route-category-chip">住宅 IP（轮换）/);
  assert.match(dashboard, /route-category-chip">ISP/);
  assert.match(dashboard, /route-category-chip">VPS/);
  assert.match(styles, /\.route-category-chip/);
  assert.match(styles, /--hairline-radius-main: 30px/);
  assert.match(styles, /--hairline-radius-secondary: 24px/);
  assert.match(styles, /--hairline-radius-inner: 20px/);
  assert.match(styles, /\[data-route-view="grid"\]/);
  assert.match(styles, /\[data-route-view="sidebar"\]/);
  assert.match(styles, /\.route-home-connection/);
  assert.match(
    styles,
    /\[data-route-view="sidebar"\]:not\(\[data-route-category="all"\]\)/,
  );
});

test("residential passport v1 keeps evidence-only data and the frozen double-column structure", async () => {
  const [dashboard, styles] = await Promise.all([
    source("app/dashboard-client.tsx"),
    source("app/globals.css"),
  ]);

  const pageSource = dashboard.slice(
    dashboard.indexOf("function ResidentialNodesPage"),
    dashboard.indexOf("function IspNodesPage"),
  );
  const mappingSource = dashboard.slice(
    dashboard.indexOf("const residentialNodeItemsBase"),
    dashboard.indexOf("const ispNodeItems"),
  );
  const canonicalStyles = styles.slice(
    styles.indexOf("住宅 IP 视觉冻结卡 v1：唯一生效的住宅资源页结构"),
    styles.indexOf(".node-page-footnote", styles.indexOf("住宅 IP 视觉冻结卡 v1：唯一生效的住宅资源页结构")),
  );

  const orderedClasses = [
    "residential-node-mark",
    "residential-node-identity",
    "residential-node-provider-row",
    "residential-node-type",
    "residential-node-breathing",
    "residential-node-quota",
  ];
  let lastIndex = -1;
  for (const className of orderedClasses) {
    const index = pageSource.indexOf(className);
    assert.ok(index > lastIndex, `${className} must keep the frozen vertical order`);
    lastIndex = index;
  }

  assert.match(pageSource, /node\.percent !== null &&/);
  assert.doesNotMatch(pageSource, /percent \?\?/);
  assert.doesNotMatch(pageSource, /data-unknown/);
  assert.match(pageSource, /data-ornament=\{index % 2 === 0 \? "fluid" : "constellation"\}/);
  assert.match(mappingSource, /residentialFlagFor\(probeLocation\)/);
  assert.doesNotMatch(mappingSource, /nodeFlagFor\(/);
  assert.doesNotMatch(mappingSource, /provider\.plan/);
  assert.doesNotMatch(mappingSource, /item\.primaryValue} \$\{item\.secondaryValue/);
  assert.match(mappingSource, /verifiedCustomRemaining\(item\)/);
  assert.match(dashboard, /process\.env\.NODE_ENV !== "production"/);
  assert.match(dashboard, /NEXT_PUBLIC_TXWD_RESIDENTIAL_QA === "stress"/);
  assert.doesNotMatch(mappingSource, /localStorage|sessionStorage|fetch\(/);

  assert.match(canonicalStyles, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(canonicalStyles, /aspect-ratio: 159 \/ 228/);
  assert.match(canonicalStyles, /data-ornament="fluid"/);
  assert.match(canonicalStyles, /data-ornament="constellation"/);
  assert.match(canonicalStyles, /\.residential-node-passport\.is-layout-1/);
  assert.match(canonicalStyles, /\.residential-node-passport\.is-layout-2/);
  assert.match(canonicalStyles, /\.residential-node-passport\.is-layout-3/);
  assert.doesNotMatch(canonicalStyles, /grid-template-columns: 1fr/);
  assert.match(styles, /未验收尝试（冻结，不生效）/);
});

test("keeps Android motion polished without scroll-time repaint storms", async () => {
  const [dashboard, layout, styles, activity, theme] = await Promise.all([
    source("app/dashboard-client.tsx"),
    source("app/layout.tsx"),
    source("app/globals.css"),
    source("android-app/app/src/main/java/cc/txwd/tianxiawudi/MainActivity.java"),
    source("android-app/app/src/main/res/values/styles.xml"),
  ]);

  assert.match(layout, /android-app-runtime/);
  assert.match(layout, /export const dynamic = "force-dynamic"/);
  assert.match(dashboard, /isAndroidAppRuntime/);
  assert.match(dashboard, /is-ui-interacting/);
  assert.match(dashboard, /is-resource-details-open/);
  assert.match(dashboard, /resource-details-cache-shell/);
  assert.match(dashboard, /open=\{Boolean\(selectedDetails\)\}/);
  assert.match(dashboard, /setRouteViewMode\("orbit"\)/);
  assert.match(styles, /精致到头发丝 · Android performance layer/);
  assert.match(styles, /animation-play-state: paused !important/);
  assert.match(styles, /view-transition-name: none !important/);
  assert.match(styles, /content-visibility: auto/);
  assert.match(styles, /hairline-hero-content-in/);
  assert.match(styles, /resource-hero-glint/);
  assert.match(styles, /resource-details-page/);
  assert.match(styles, /vps-flow-travel/);
  assert.match(activity, /OVER_SCROLL_NEVER/);
  assert.match(activity, /RENDERER_PRIORITY_IMPORTANT/);
  assert.match(theme, /#2A1B21/);
});

test("keeps subscription records in billing instead of the routes workspace", async () => {
  const [dashboard, billing, sheet, route, schema] = await Promise.all([
    source("app/dashboard-client.tsx"),
    source("app/billing-center.tsx"),
    source("app/resource-details-sheet.tsx"),
    source("app/api/resource-record/route.ts"),
    source("db/schema.ts"),
  ]);

  const routeVisibility = dashboard.slice(
    dashboard.indexOf("function routeSectionVisible"),
    dashboard.indexOf("function routeSummaryAction"),
  );
  assert.match(routeVisibility, /category !== "subscription"/);
  assert.match(dashboard, /BillingCenter[\s\S]*embedded/);
  assert.match(billing, /长期订阅/);
  assert.match(billing, /账单与成本中心/);

  assert.match(sheet, /订阅账号/);
  assert.match(sheet, /付款方式/);
  assert.match(sheet, /自动续费/);
  assert.match(sheet, /已同步到云端/);
  assert.match(sheet, /不要填写完整卡号/);

  assert.match(route, /getSessionUser/);
  assert.match(route, /encryptSecret/);
  assert.match(route, /ownerId/);
  assert.match(route, /\.onConflictDoUpdate/);
  assert.match(schema, /resource_records/);
  assert.match(schema, /subscription_account/);
  assert.match(schema, /payment_method/);
});

test("ships warm five-category branding and adjustable frosted glass", async () => {
  const [dashboard, layout, manifest, editor, resources, schema, styles] =
    await Promise.all([
    source("app/dashboard-client.tsx"),
    source("app/layout.tsx"),
    source("public/manifest.webmanifest"),
    source("app/resource-editor-sheet.tsx"),
    source("app/api/resources/route.ts"),
    source("db/schema.ts"),
    source("app/globals.css"),
  ]);

  assert.match(dashboard, /天下无敌/);
  assert.match(dashboard, /住宅代理/);
  assert.match(dashboard, /ISP/);
  assert.match(dashboard, /VPS/);
  assert.match(dashboard, /VPN/);
  assert.match(dashboard, /长期订阅/);
  assert.match(dashboard, /glassIntensity/);
  assert.match(dashboard, /关闭/);
  assert.match(dashboard, /轻透/);
  assert.match(dashboard, /加重/);
  assert.match(dashboard, /data-glass-off/);
  assert.match(dashboard, /openEditor/);
  assert.match(dashboard, /CategoryViewToggle/);
  assert.match(dashboard, /CardCollection/);
  assert.match(dashboard, /handlePointerDown/);
  assert.match(dashboard, /handlePointerUp/);
  assert.match(dashboard, /查看上一张卡片/);
  assert.match(dashboard, /查看下一张卡片/);
  assert.match(dashboard, /tianxia_card_views_v1/);
  assert.match(dashboard, /设置中心/);
  assert.match(dashboard, /数据显示/);
  assert.match(dashboard, /流量单位/);
  assert.match(dashboard, /0\.07 GB ≈ 71\.68 MB/);
  assert.match(dashboard, /共享与隐私/);
  assert.match(dashboard, /数据互相隔离/);
  assert.match(dashboard, /密码加密保存/);
  assert.match(dashboard, /trafficUnitMode/);
  assert.match(dashboard, /tianxia_page_view_v1/);
  assert.doesNotMatch(dashboard, /分类栏方向/);
  assert.doesNotMatch(dashboard, /分类页面/);
  assert.doesNotMatch(dashboard, /全部总览/);
  assert.doesNotMatch(dashboard, /安卓本机代理/);
  assert.doesNotMatch(dashboard, /IP 检测中心/);
  assert.match(styles, /\.card-collection\.is-stacked/);
  assert.match(styles, /\.card-stack-layer-middle/);
  assert.match(styles, /\.card-view-toggle/);
  assert.match(styles, /\.page-view-toggle/);
  assert.match(layout, /天下无敌/);
  assert.match(manifest, /天下无敌/);
  assert.match(manifest, /icon-192\.png/);
  assert.doesNotMatch(editor, /最多保存 99/);
  assert.match(resources, /current >= 99/);
  assert.match(resources, /getSessionUser/);
  assert.match(resources, /resourceItems\.ownerId/);
  assert.match(resources, /export async function PATCH/);
  assert.match(resources, /resourceArchives/);
  assert.match(schema, /resource_archives/);
  assert.match(dashboard, /setBuiltInArchived\(provider\.id, true\)/);
  assert.match(dashboard, /setBuiltInArchived\("isp", true\)/);
  assert.match(dashboard, /setBuiltInArchived\("vps", true\)/);
  assert.match(dashboard, /已删除项目/);
  assert.match(dashboard, /之后可以在设置中心底部恢复/);
  assert.match(styles, /\.status-pill\.snapshot/);
});

test("collects minute traffic history and secure VPS telemetry", async () => {
  const [dashboard, traffic, worker, config, pairing, telemetry, agent, details, styles] =
    await Promise.all([
      source("app/dashboard-client.tsx"),
      source("app/api/traffic/route.ts"),
      source("worker/index.ts"),
      source("wrangler.custom.jsonc"),
      source("app/api/vps-pairing/route.ts"),
      source("app/api/vps-telemetry/route.ts"),
      source("public/vps-agent.sh"),
      source("app/resource-details-sheet.tsx"),
      source("app/globals.css"),
    ]);

  assert.match(dashboard, /今日流量视图/);
  assert.match(dashboard, /住宅代理流量/);
  assert.match(dashboard, /VPS 流量/);
  assert.match(dashboard, /traffic-view-stack/);
  assert.match(dashboard, /<details/);
  assert.match(dashboard, /vps-node-card/);
  assert.match(dashboard, /美国 · 洛杉矶/);
  assert.match(dashboard, /38\.49\.59\.20 · ZgoCloud/);
  assert.match(dashboard, /lineConnectionAction\("vps", "美国 · 洛杉矶 VPS"\)/);
  assert.match(dashboard, /监控与服务器详情/);
  assert.match(dashboard, /已连接/);
  assert.match(dashboard, /查看监控/);
  assert.match(dashboard, /vps-server-stack/);
  assert.match(dashboard, /vps-infrastructure-monitor/);
  assert.doesNotMatch(dashboard, /vps-path-rail/);
  assert.match(dashboard, /绑定监控/);
  assert.match(dashboard, /vpsMonitorOpen/);
  assert.match(dashboard, /vps-monitor-card/);
  assert.match(dashboard, /实时监控/);
  assert.match(dashboard, /最后心跳/);
  assert.match(dashboard, /手动记录的套餐配置/);
  assert.match(dashboard, /购买其他 VPS 时用于对照/);
  assert.match(dashboard, /1024 GB/);
  assert.match(dashboard, /连续约 3 分钟没有心跳才标记为中断/);
  assert.match(dashboard, /todayRxGb/);
  assert.match(dashboard, /todayTxGb/);
  assert.match(dashboard, /formatTrafficMb/);
  assert.match(dashboard, /TrafficAmount/);
  assert.match(dashboard, /cpuPercent/);
  assert.match(dashboard, /memoryPercent/);
  assert.match(details, /VPS 是独立服务器监控/);
  assert.match(details, /resource-vps-healthline/);
  assert.match(details, /resource-isp-facts/);
  assert.match(details, /resource-subscription-manage/);
  assert.match(styles, /VPS 不展示链式路径/);
  assert.match(dashboard, /diskPercent/);
  assert.doesNotMatch(dashboard, /套餐流量网页快照/);
  assert.match(dashboard, /每分钟/);
  assert.match(traffic, /refreshSeconds: 60/);
  assert.match(traffic, /trafficSamples/);
  assert.match(traffic, /trafficCache/);
  assert.match(worker, /scheduled/);
  assert.match(worker, /CRON_SECRET/);
  assert.match(config, /\* \* \* \* \*/);
  assert.match(pairing, /SHA-256/);
  assert.match(telemetry, /Bearer/);
  assert.match(telemetry, /todayGb/);
  assert.match(telemetry, /todayRxGb/);
  assert.match(telemetry, /todayTxGb/);
  assert.match(telemetry, /history/);
  assert.match(telemetry, /usedGb/);
  assert.match(telemetry, /lastSeenAt/);
  assert.match(telemetry, /networkDiagnosticJobs/);
  assert.match(telemetry, /diagnosticRunning/);
  assert.match(dashboard, /后台诊断中/);
  assert.match(agent, /OnUnitActiveSec=60/);
  assert.match(agent, /rx \+= \$2; tx \+= \$10/);
});

test("ships five-function navigation with tactile feedback and traffic evidence sheets", async () => {
  const [dashboard, trafficDetails, styles, layout] = await Promise.all([
    source("app/dashboard-client.tsx"),
    source("app/traffic-details-sheet.tsx"),
    source("app/globals.css"),
    source("app/layout.tsx"),
  ]);

  for (const label of ["线路", "检测", "统计", "账单", "我的"]) {
    assert.match(dashboard, new RegExp(`label: "${label}"`));
  }
  assert.match(dashboard, /type PrimarySection/);
  assert.match(dashboard, /primary-bottom-nav/);
  assert.match(dashboard, /primary-nav-spark/);
  assert.match(dashboard, /navigator\.vibrate/);
  assert.match(dashboard, /toggleTrafficDetails\("residential"\)/);
  assert.match(dashboard, /toggleTrafficDetails\("vps"\)/);
  assert.match(dashboard, /<TrafficDetailsSheet/);
  assert.match(dashboard, /visitedPrimarySections\.has\("diagnostics"\)/);
  assert.match(dashboard, /hidden=\{primarySection !== "diagnostics"\}/);
  assert.match(dashboard, /startTransition/);
  assert.match(dashboard, /function NavLiveScreenPreview/);
  assert.match(dashboard, /data-primary-section=\{primarySection\}/);
  assert.match(dashboard, /data-current-section=\{primarySection\}/);
  assert.doesNotMatch(dashboard, /data-primary-section=\{visiblePrimarySection\}/);
  assert.match(dashboard, /navPreviewSection/);
  assert.match(dashboard, /data-nav-previewing/);
  assert.match(dashboard, /setNavPreviewSection\(PRIMARY_NAV_ITEMS\[targetIndex\]\.id\)/);
  assert.doesNotMatch(dashboard, /flushSync\(\(\) => setNavPreviewSection/);
  assert.match(dashboard, /}, 42\)/);
  assert.match(dashboard, /}, 170\)/);
  assert.match(dashboard, /primary-profile-screen/);
  assert.match(dashboard, /设置中心/);
  assert.match(dashboard, /setAppearanceOpen\(true\)/);
  assert.match(dashboard, /type PrimaryContentSection = PrimarySection/);
  assert.match(dashboard, /traffic-chart-hint/);
  assert.match(dashboard, /handlePrimaryNavPointerDown/);
  assert.match(dashboard, /handlePrimaryNavPointerMove/);
  assert.match(dashboard, /navDragTarget/);
  assert.match(dashboard, /primary-nav-drag-pill/);
  assert.doesNotMatch(dashboard, /按住滑动，松手切换页面|松开进入/);
  assert.match(dashboard, /NAV_EFFECT_FAMILIES/);
  assert.match(dashboard, /data-nav-effect/);
  assert.match(dashboard, /const BillingCenter = lazy/);
  assert.match(dashboard, /const IpDetectorWidget = lazy/);
  assert.match(dashboard, /requestIdleCallback/);
  assert.match(dashboard, /nextImage\.fetchPriority = "low"/);
  assert.match(styles, /bottom-galaxy-drift/);
  assert.match(styles, /nav-live-screen-preview/);
  assert.match(styles, /nav-energy-breathe/);
  assert.match(styles, /primary-cached-screen\[hidden\]/);
  assert.match(styles, /route-layout-card-settle/);
  assert.match(styles, /data-nav-previewing="true"/);

  assert.match(trafficDetails, /约合金额/);
  assert.match(trafficDetails, /账单中心记录的套餐均价/);
  assert.match(trafficDetails, /不等于最终账单/);
  assert.match(trafficDetails, /监控状态/);
  assert.match(trafficDetails, /每 GB 等效摊销/);
  assert.match(trafficDetails, /不是今日新增扣费/);
  assert.match(trafficDetails, /billingRequestVersion/);
  assert.match(trafficDetails, /不等于 SSH、代理端口或业务进程全部正常/);
  assert.match(trafficDetails, /流量来自服务器网卡计数/);
  assert.match(trafficDetails, /traffic-detail-hero/);
  assert.match(trafficDetails, /traffic-detail-surface/);
  assert.match(trafficDetails, /traffic-detail-disclosure/);
  assert.match(trafficDetails, /主要消耗与费用/);
  assert.match(trafficDetails, /近 7 天用量/);
  assert.match(trafficDetails, /traffic-period-columns/);
  assert.doesNotMatch(trafficDetails, /traffic-daily-wave/);
  assert.doesNotMatch(trafficDetails, /traffic-swipe-deck|左右滑动查看其他视图/);
  assert.match(trafficDetails, /服务商未提供网站明细/);

  assert.match(styles, /\.primary-bottom-nav/);
  assert.match(styles, /\.primary-bottom-nav button:active/);
  assert.match(styles, /primary-star-converge/);
  assert.match(styles, /\.traffic-chart-button:active/);
  assert.match(styles, /\.traffic-details-inline/);
  assert.match(styles, /traffic-inline-in/);
  assert.match(styles, /nav-ripple-effect/);
  assert.match(styles, /nav-comet-effect/);
  assert.match(styles, /nav-aurora-effect/);
  assert.match(styles, /\.primary-bottom-nav\.is-dragging \.primary-nav-drag-pill/);
  assert.doesNotMatch(layout, /maximumScale/);
});

test("keeps connection compact, uses a route peek and disables residential paging", async () => {
  const [dashboard, nativeWidget, trafficDetails, styles, controlStyles] =
    await Promise.all([
      source("app/dashboard-client.tsx"),
      source("app/native-proxy-widget.tsx"),
      source("app/traffic-details-sheet.tsx"),
      source("app/globals.css"),
      source("app/control-center.css"),
    ]);

  assert.match(dashboard, /function handleQuickConnect\(\)[\s\S]*?openConnectionCard\(quickConnectOption\.id\)/);
  assert.match(dashboard, /id="quick-connect-dock"/);
  assert.match(dashboard, /routeCardAwake/);
  assert.match(dashboard, /compact/);
  assert.doesNotMatch(dashboard, /className="node-connection-backdrop"/);
  assert.match(controlStyles, /@keyframes quick-connect-dock-in/);
  assert.match(styles, /@keyframes quick-network-collapse/);

  assert.match(dashboard, /function openRouteCard/);
  assert.match(dashboard, /setSelectedDetails\(details\)/);
  assert.match(dashboard, /function RouteQuickPeek/);
  assert.match(dashboard, /className="route-quick-peek glass-panel"/);
  assert.doesNotMatch(dashboard, /className={`connection-profile-rail liquid-variant-/);
  assert.match(dashboard, /route-current-flow-gold/);
  assert.match(dashboard, /meta=\{routePreviewMeta\}/);
  assert.match(styles, /--route-card-inline-gutter/);
  assert.match(
    styles,
    /\.route-current-card \.route-current-flow\[data-meter-pattern="thread"\]/,
  );
  assert.match(
    styles,
    /html\.android-app-runtime \.route-current-flow\[data-meter-pattern="thread"\]/,
  );
  assert.match(dashboard, /tianxia_preferred_connection_v1/);
  assert.doesNotMatch(
    dashboard,
    /option\) => routeCategory !== "all" && option\.category === routeCategory/,
  );
  assert.match(dashboard, /return \(index: number\) => openRouteCard\(category, index\)/);
  assert.doesNotMatch(dashboard, /routeReturnView/);
  assert.doesNotMatch(dashboard, /returnFromRouteCard/);
  assert.doesNotMatch(dashboard, /id="route-view-controls"/);
  assert.match(styles, /\.summary-open-card/);
  assert.match(styles, /\.route-quick-peek/);
  assert.match(styles, /route-quick-peek-in/);

  assert.match(trafficDetails, /className=\{`traffic-details-inline \$\{kind\}`\}/);
  assert.doesNotMatch(trafficDetails, /traffic-sheet-backdrop/);
  assert.doesNotMatch(trafficDetails, /aria-modal/);
  assert.match(trafficDetails, /traffic-detail-disclosure/);
  assert.match(trafficDetails, /traffic-detail-selection/);
  assert.match(trafficDetails, /timelineCursor/);
  assert.match(trafficDetails, /id=\{`traffic-details-\$\{kind\}`\}/);
  assert.match(trafficDetails, /点击查看完整统计/);
  assert.match(styles, /\.traffic-detail-disclosure/);
  assert.match(styles, /position: fixed;/);
  assert.match(dashboard, /trafficDetailsKind && renderTrafficDetails\(trafficDetailsKind\)/);
  assert.match(dashboard, /<h2>轮换住宅流量<\/h2>/);
  assert.match(dashboard, /轮换住宅总剩余/);
  assert.match(dashboard, /function selectTrafficPoint/);
  assert.match(dashboard, /traffic-chart-selection/);
  assert.match(styles, /\.traffic-chart-selection/);
  assert.match(styles, /\.traffic-chart-frame/);
  assert.match(styles, /\.traffic-period-columns/);
  assert.match(styles, /route-category-selector\.is-sidebar/);
  assert.doesNotMatch(dashboard, /className="overview-card/);

  assert.match(dashboard, /if \(category === "residential"\) return "expanded"/);
  assert.match(dashboard, /category="residential"[\s\S]*?disablePaging/);

  assert.match(nativeWidget, /setQrReady\(true\)/);
  assert.match(nativeWidget, /saveProfile\(true\)/);
  assert.match(nativeWidget, /导入并连接/);
  assert.match(nativeWidget, /if \(compact\)/);
  assert.match(nativeWidget, /className="native-protection-overview"/);
  assert.doesNotMatch(dashboard, /节点导入与安全配置/);
  assert.doesNotMatch(dashboard, /proxySettingsOpen/);
  assert.match(dashboard, /减少动态/);
  assert.match(dashboard, /data-card-effect/);
  assert.doesNotMatch(dashboard, /选择独立连接配置/);
  assert.match(dashboard, /流量提示/);
  assert.match(nativeWidget, /bridge\.capabilities\?\.vpnAvailable === true/);
  assert.match(nativeWidget, /没有伪装成已连接/);
});

test("ships persistent multi-source IP intelligence with capped proxy traffic", async () => {
  const [
    dashboard,
    widget,
    reportDeck,
    intelligence,
    currentRoute,
    checkRoute,
    agentRoute,
    profileRoute,
    traffic,
    agent,
    androidActivity,
    androidBuild,
    schema,
    migration,
    diagnostics,
    diagnosticsRoute,
    diagnosticsAgentRoute,
    diagnosticsMigration,
  ] =
    await Promise.all([
      source("app/dashboard-client.tsx"),
      source("app/ip-detector-widget.tsx"),
      source("app/ip-report-deck.tsx"),
      source("app/ip-intelligence.ts"),
      source("app/api/ip-check/route.ts"),
      source("app/api/proxy-check/route.ts"),
      source("app/api/proxy-check-agent/route.ts"),
      source("app/api/proxy-profile/route.ts"),
      source("app/api/traffic/route.ts"),
      source("public/vps-agent.sh"),
      source(
        "android-app/app/src/main/java/cc/txwd/tianxiawudi/MainActivity.java",
      ),
      source("android-app/app/build.gradle.kts"),
      source("db/schema.ts"),
      source("drizzle/0005_neat_martin_li.sql"),
      source("app/network-diagnostics-widget.tsx"),
      source("app/api/network-diagnostics/route.ts"),
      source("app/api/network-diagnostics-agent/route.ts"),
      source("drizzle/0006_round_thunderbird.sql"),
    ]);

  assert.match(dashboard, /IpDetectorWidget/);
  assert.match(dashboard, /currentOnly/);
  assert.match(dashboard, /ResidentialExitProbe/);
  assert.match(dashboard, /流量详情/);
  assert.match(dashboard, /无法分类/);
  assert.doesNotMatch(dashboard, /<NetworkDiagnosticsWidget/);
  assert.match(dashboard, /force=1/);
  assert.match(widget, /参考纯净度/);
  assert.match(widget, /用 VPS 检测出口/);
  assert.match(widget, /响应硬限制 64 KB/);
  assert.match(widget, /scope=recent/);
  assert.match(widget, /后台运行/);
  assert.match(widget, /检测错误日志/);
  assert.match(widget, /收起不常驻 IP/);
  assert.match(reportDeck, /ASN 所有者/);
  assert.match(reportDeck, /企业/);
  assert.match(reportDeck, /IP 类型/);
  assert.match(reportDeck, /IP 位置/);
  assert.match(reportDeck, /风控值/);
  assert.match(reportDeck, /欺诈值/);
  assert.match(reportDeck, /所有者与企业/);
  assert.match(reportDeck, /aria-label="IP 综合检测报告"/);
  assert.match(reportDeck, /最终总结/);
  assert.match(reportDeck, /综合分析/);
  assert.match(reportDeck, /数据来源与证据/);
  assert.match(reportDeck, /generatedReports\.map/);
  assert.match(reportDeck, /sourceReports\.map/);
  assert.match(reportDeck, /成功 \{successfulSources\} \/ 尝试/);
  assert.doesNotMatch(reportDeck, /aria-roledescription="carousel"/);
  assert.doesNotMatch(reportDeck, /ip-report-controls/);
  assert.doesNotMatch(reportDeck, /ip-report-dots/);
  assert.doesNotMatch(reportDeck, /handlePointerUp/);
  assert.doesNotMatch(reportDeck, /safeHttpsUrl/);
  assert.doesNotMatch(reportDeck, /externalChecks/);
  assert.doesNotMatch(reportDeck, /target="_blank"/);
  assert.doesNotMatch(reportDeck, /href=/);
  assert.match(intelligence, /proxycheck\.io/);
  assert.match(intelligence, /ipwho\.is/);
  assert.match(intelligence, /Promise\.allSettled/);
  assert.match(intelligence, /sourceReports/);
  assert.match(intelligence, /generatedReports/);
  assert.match(intelligence, /cSegmentPortrait/);
  assert.match(intelligence, /fraudAssessment/);
  assert.match(intelligence, /ownerCompanyAssessment/);
  assert.match(intelligence, /被动情报抽样，不扫描端口/);
  assert.match(intelligence, /VIRUSTOTAL_API_KEY/);
  assert.match(intelligence, /virustotal\.com\/api\/v3\/ip_addresses/);
  assert.match(intelligence, /riskAvailable/);
  assert.match(intelligence, /并非 Google 官方评分/);
  assert.match(currentRoute, /cf-connecting-ip/);
  assert.match(currentRoute, /proxyCheckJobs/);
  assert.match(checkRoute, /scope === "recent"/);
  assert.match(checkRoute, /VPS 未及时领取检测任务/);
  assert.match(
    agentRoute,
    /maxResponseBytes: job\.mode === "proxy" \? 8 \* 1024 : 65_536/,
  );
  assert.match(agentRoute, /profile: "light"/);
  assert.match(agentRoute, /lookupIpIntelligence/);
  assert.match(agentRoute, /withGoogleProbe/);
  assert.match(profileRoute, /encryptSecret/);
  assert.match(profileRoute, /auto_configure/);
  assert.match(profileRoute, /user\.role !== "owner"/);
  assert.match(profileRoute, /gw\.dataimpulse\.com/);
  assert.match(profileRoute, /gate\.kookeey\.info/);
  assert.match(traffic, /loadActivities/);
  assert.match(agent, /max-filesize/);
  assert.match(agent, /proxy-check-agent/);
  assert.match(agent, /generate_204/);
  assert.match(agent, /trap cleanup_probe_files EXIT/);
  assert.match(androidActivity, /返回应用/);
  assert.match(
    androidActivity,
    /externalWebView\.loadUrl\(uri\.toString\(\)\)/,
  );
  assert.match(androidActivity, /returnToReport/);
  assert.match(androidActivity, /web_cache_version/);
  assert.match(androidBuild, /versionCode = 12/);
  assert.match(androidBuild, /\?app=1\.4\.4/);
  assert.match(schema, /proxyCheckJobs/);
  assert.match(schema, /proxyProfiles/);
  assert.match(schema, /networkDiagnosticJobs/);
  assert.match(migration, /CREATE TABLE `proxy_check_jobs`/);
  assert.match(migration, /CREATE TABLE `proxy_profiles`/);
  assert.match(diagnostics, /VPS 后台运行 · 切换页面或锁屏不会中断/);
  assert.match(diagnostics, /约 160 MB/);
  assert.match(diagnostics, /左右滑动查看历史任务/);
  assert.match(diagnostics, /handlePointerUp/);
  assert.match(diagnostics, /不会单次判定“虚标”/);
  assert.match(diagnosticsRoute, /后台诊断超过 45 分钟/);
  assert.match(diagnosticsRoute, /proxyProfiles/);
  assert.match(diagnosticsRoute, /链式测速仅用于 ISP 节点/);
  assert.match(diagnosticsAgentRoute, /SPEED_PROFILES/);
  assert.match(diagnosticsAgentRoute, /speed\.cloudflare\.com\/__down/);
  assert.match(diagnosticsAgentRoute, /action === "progress"/);
  assert.match(diagnosticsAgentRoute, /96 \* 1024/);
  assert.match(agent, /network-diagnostics-agent/);
  assert.match(agent, /Cloudflare 官方公开测速端点/);
  assert.match(agent, /collect_routes/);
  assert.match(agent, /disk_benchmark/);
  assert.match(diagnosticsMigration, /CREATE TABLE `network_diagnostic_jobs`/);
});

test("supports self-registration with isolated user-owned data", async () => {
  const [
    session,
    register,
    schema,
    resources,
    records,
    secrets,
    pairing,
    telemetry,
    migration,
    loginForm,
  ] = await Promise.all([
    source("app/session.ts"),
    source("app/api/register/route.ts"),
    source("db/schema.ts"),
    source("app/api/resources/route.ts"),
    source("app/api/resource-record/route.ts"),
    source("app/api/resource-secret/route.ts"),
    source("app/api/vps-pairing/route.ts"),
    source("app/api/vps-telemetry/route.ts"),
    source("drizzle/0004_luxuriant_loa.sql"),
    source("app/login/login-form.tsx"),
  ]);

  assert.match(session, /PBKDF2/);
  assert.match(session, /100_000/);
  assert.match(session, /createUserAccount/);
  assert.match(session, /getSessionUser/);
  assert.match(session, /owner_txwd/);
  assert.match(register, /createUserAccount/);
  assert.match(register, /createSessionCookie/);
  assert.match(schema, /export const users/);
  assert.match(schema, /passwordHash/);
  assert.match(schema, /ownerId/);
  assert.match(resources, /eq\(resourceItems\.ownerId, user\.id\)/);
  assert.match(records, /eq\(resourceRecords\.ownerId, user\.id\)/);
  assert.match(records, /encryptSecret/);
  assert.match(secrets, /decryptSecret/);
  assert.match(pairing, /eq\(vpsAgents\.ownerId, user\.id\)/);
  assert.match(telemetry, /eq\(vpsAgents\.ownerId, user\.id\)/);
  assert.match(migration, /owner_txwd/);
  assert.match(loginForm, /创建账号/);
  assert.match(loginForm, /新账号从空白模板开始/);
});

test("ships a protected 100-image rotating wallpaper library", async () => {
  const [dashboard, wallpapers, route, worker, hosting] = await Promise.all([
    source("app/dashboard-client.tsx"),
    source("app/wallpapers.ts"),
    source("app/api/wallpapers/[name]/route.ts"),
    source("worker/index.ts"),
    source(".openai/hosting.json"),
  ]);

  assert.equal((wallpapers.match(/"filename": "\d{3}\.webp"/g) ?? []).length, 100);
  assert.equal((wallpapers.match(/"category": "scenic"/g) ?? []).length, 50);
  assert.equal((wallpapers.match(/"category": "beauty"/g) ?? []).length, 30);
  assert.equal((wallpapers.match(/"category": "anime"/g) ?? []).length, 20);

  assert.match(dashboard, /自动轮换/);
  assert.match(dashboard, /WALLPAPER_ROTATION/);
  assert.doesNotMatch(dashboard, /人物 70% · 风景 20% · 动漫 10%/);
  assert.match(dashboard, /图片来源：哲风壁纸/);
  assert.match(route, /hasValidSession/);
  assert.match(route, /env\.WALLPAPERS/);
  assert.match(worker, /WALLPAPERS: R2Bucket/);
  assert.match(hosting, /"r2": "WALLPAPERS"/);
  assert.match(hosting, /"d1": "DB"/);
});

test("ships a curated set of distinct traffic meter skins without duplicate recolours", async () => {
  const [dashboard, skins, styles] = await Promise.all([
    source("app/dashboard-client.tsx"),
    source("app/meter-skins.ts"),
    source("app/globals.css"),
  ]);

  const selection = skins.slice(
    skins.indexOf("export const METER_SKINS"),
    skins.indexOf("export const DEFAULT_METER_SKIN_ID"),
  );
  const skinIds = selection.match(/\n    id: "/g) ?? [];
  const patterns = selection.match(/\n    pattern: "/g) ?? [];

  assert.equal(skinIds.length, 24);
  assert.equal(patterns.length, 24);
  assert.doesNotMatch(skins, /PALETTES\.flatMap/);
  assert.match(skins, /DEFAULT_METER_SKIN_ID = "gold-thread"/);
  assert.match(skins, /Expected 24 distinct meter skins/);
  assert.match(dashboard, /流体能量条/);
  assert.match(dashboard, /METER_SKIN_COUNT/);
  assert.match(styles, /data-meter-pattern="thread"/);
  assert.match(dashboard, /data-meter-idle/);
  assert.match(styles, /gold-thread-idle/);
  assert.match(styles, /hairline-meteor-glint/);
  assert.match(styles, /节点名可显示两行/);
  for (const pattern of ["aurora", "brush", "orbit", "harp", "circuit", "ripple", "bridge", "meteor-rain", "pearl", "meridian", "filigree"]) {
    assert.match(skins, new RegExp(`pattern: "${pattern}"`));
  }
});

test("ships a residential preference console without pretending provider settings changed", async () => {
  const [dashboard, consoleSheet, styles] = await Promise.all([
    source("app/dashboard-client.tsx"),
    source("app/residential-control-sheet.tsx"),
    source("app/globals.css"),
  ]);

  assert.match(dashboard, /ResidentialControlSheet/);
  assert.match(dashboard, /住宅 IP 控制台/);
  assert.match(dashboard, /openResidentialControl/);
  assert.match(consoleSheet, /出口偏好/);
  assert.match(consoleSheet, /先导入一个 VPS 或 VPN 节点/);
  assert.match(consoleSheet, /REGION_OPTIONS/);
  assert.match(consoleSheet, /CITY_OPTIONS/);
  assert.match(consoleSheet, /renderPreferencePicker/);
  assert.match(consoleSheet, /随机/);
  assert.match(consoleSheet, /粘性/);
  assert.match(consoleSheet, /本机偏好层/);
  assert.match(consoleSheet, /不会伪造切换结果/);
  assert.doesNotMatch(consoleSheet, /password|authorization|代理账号/i);
  assert.match(consoleSheet, /residential-console-wallpaper/);
  assert.match(consoleSheet, /residential-console-gold-thread/);
  assert.match(consoleSheet, /检测出口/);
  assert.match(dashboard, /tianxia-residential-probe-request/);
  assert.match(styles, /residential-control-sheet/);
  assert.match(styles, /residential-console-choice-picker/);
  assert.match(styles, /住宅工作台：使用同一张壁纸/);
  assert.match(styles, /residential-console-gold-thread/);
});

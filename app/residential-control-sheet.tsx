"use client";

import { useEffect, useMemo, useState } from "react";
import type { NativeProxyBridge } from "./native-proxy-bridge";
import type { ResidentialProbeSnapshot } from "./residential-exit-probe";

export type ResidentialControlTarget = {
  id: string;
  name: string;
  typeLabel: string;
  kind?: "residential" | "isp";
  remainingGb: number | null;
  totalGb: number | null;
  probe: ResidentialProbeSnapshot | null;
  parameterizedControl?: boolean;
};

export type FrontNodeChoice = {
  id: string;
  label: string;
  typeLabel: string;
};

export type FrontNodePreference = {
  mode: "auto" | "manual";
  nodeId: string | null;
};

type PreferenceMenu = "worldRegion" | "region" | "city" | "stickyMinutes" | null;

type ResidentialPreferences = {
  worldRegion: string;
  country: string;
  region: string;
  city: string;
  mode: "random" | "sticky";
  stickyMinutes: string;
  protocol: "http" | "socks5";
  keepRegion: boolean;
};

const DEFAULT_PREFERENCES: ResidentialPreferences = {
  worldRegion: "全部地区",
  country: "全球随机",
  region: "自动匹配",
  city: "自动选择",
  mode: "random",
  stickyMinutes: "10",
  protocol: "http",
  keepRegion: true,
};

const ISO_REGION_CODES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split(" ");

const REGION_DISPLAY =
  typeof Intl !== "undefined" && "DisplayNames" in Intl
    ? new Intl.DisplayNames(["zh-Hans"], { type: "region" })
    : null;

const COUNTRY_OPTIONS = [
  { code: "", name: "全球随机" },
  ...ISO_REGION_CODES.map((code) => ({
    code,
    name: REGION_DISPLAY?.of(code) ?? code,
  })),
].sort((left, right) => {
  if (!left.code) return -1;
  if (!right.code) return 1;
  return left.name.localeCompare(right.name, "zh-Hans");
});
const WORLD_REGION_OPTIONS = ["全部地区", "亚洲", "欧洲", "北美洲", "南美洲", "非洲", "大洋洲"] as const;
const WORLD_REGION_CODES: Record<(typeof WORLD_REGION_OPTIONS)[number], Set<string> | null> = {
  全部地区: null,
  亚洲: new Set("AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE".split(" ")),
  欧洲: new Set("AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA".split(" ")),
  北美洲: new Set("AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MX NI PA PM PR SV SX TC TT US VC VG VI".split(" ")),
  南美洲: new Set("AR BO BR CL CO EC FK GF GS GY PE PY SR UY VE".split(" ")),
  非洲: new Set("AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW".split(" ")),
  大洋洲: new Set("AS AU CC CK CX FJ FM GU HM KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS".split(" ")),
};
const STICKY_MINUTES = ["5", "10", "30", "60"];
const REGION_OPTIONS_BY_COUNTRY: Record<string, readonly string[]> = {
  US: ["自动匹配", "California", "New York", "Texas", "Florida", "Washington"],
  CN: ["自动匹配", "北京", "上海", "广东", "浙江", "江苏", "四川"],
  JP: ["自动匹配", "东京都", "大阪府", "神奈川县", "爱知县"],
  CA: ["自动匹配", "Ontario", "British Columbia", "Quebec", "Alberta"],
  AU: ["自动匹配", "New South Wales", "Victoria", "Queensland", "Western Australia"],
};
const CITY_OPTIONS_BY_COUNTRY: Record<string, readonly string[]> = {
  US: ["自动选择", "Los Angeles", "New York", "San Francisco", "Chicago", "Seattle", "Dallas", "Miami"],
  CN: ["自动选择", "北京", "上海", "广州", "深圳", "杭州", "成都"],
  JP: ["自动选择", "东京", "大阪", "横滨", "名古屋", "福冈"],
  GB: ["自动选择", "London", "Manchester", "Birmingham", "Edinburgh"],
  DE: ["自动选择", "Frankfurt", "Berlin", "Munich", "Hamburg"],
  CA: ["自动选择", "Toronto", "Vancouver", "Montreal", "Calgary"],
  AU: ["自动选择", "Sydney", "Melbourne", "Brisbane", "Perth"],
  SG: ["自动选择", "Singapore"],
  HK: ["自动选择", "Hong Kong"],
};

function preferenceKey(id: string) {
  return `tianxia_residential_preference_v1_${id}`;
}

function countryCodeFor(name: string) {
  return COUNTRY_OPTIONS.find((country) => country.name === name)?.code ?? "";
}

function locationLabel(probe: ResidentialProbeSnapshot | null) {
  if (!probe) return "尚未探查";
  return (
    probe.locationZh ||
    [probe.country, probe.region, probe.city].filter(Boolean).join(" · ") ||
    "尚未取得地区证据"
  );
}

function formatGb(value: number | null) {
  return value === null ? "—" : `${value.toFixed(value < 1 ? 2 : 1)} GB`;
}

export default function ResidentialControlSheet({
  target,
  open = true,
  wallpaperUrl,
  bridge,
  username,
  frontNodes,
  frontPreference,
  onClose,
  onSaved,
  onFrontPreferenceSaved,
  onRequestProbe,
}: {
  target: ResidentialControlTarget | null;
  open?: boolean;
  wallpaperUrl?: string;
  bridge: NativeProxyBridge;
  username: string;
  frontNodes: FrontNodeChoice[];
  frontPreference: FrontNodePreference;
  onClose: () => void;
  onSaved?: (message: string) => void;
  onFrontPreferenceSaved?: (preference: FrontNodePreference) => void;
  onRequestProbe?: (providerId: string) => void;
}) {
  const [preferences, setPreferences] =
    useState<ResidentialPreferences>(DEFAULT_PREFERENCES);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [countryQuery, setCountryQuery] = useState("");
  const [countryLimit, setCountryLimit] = useState(60);
  const [preferenceMenu, setPreferenceMenu] = useState<PreferenceMenu>(null);
  const [frontMode, setFrontMode] = useState<FrontNodePreference["mode"]>("auto");
  const [frontNodeId, setFrontNodeId] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    let next = DEFAULT_PREFERENCES;
    try {
      const stored = window.localStorage.getItem(preferenceKey(target.id));
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<ResidentialPreferences>;
        next = {
          ...DEFAULT_PREFERENCES,
          ...parsed,
          mode: parsed.mode === "sticky" ? "sticky" : "random",
          protocol: parsed.protocol === "socks5" ? "socks5" : "http",
        };
      }
    } catch {}
    window.queueMicrotask(() => {
      setPreferences(next);
      setSaveState("idle");
      setCountryPickerOpen(false);
      setCountryQuery("");
      setCountryLimit(60);
      setPreferenceMenu(null);
      setFrontMode(frontPreference.mode);
      setFrontNodeId(frontPreference.nodeId);
    });
  }, [frontPreference.mode, frontPreference.nodeId, target]);

  useEffect(() => {
    if (!target || !open) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.body.classList.add("sheet-open");
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.classList.remove("sheet-open");
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [onClose, open, target]);

  const targetProbe = target?.probe ?? null;
  const kind = target?.kind ?? "residential";
  const isIsp = kind === "isp";
  const ownership = targetProbe?.ownerCompanyRelation || "尚无探针证据";
  const attribution = targetProbe?.ipType || targetProbe?.networkType || "等待出口探查";
  const purity =
    targetProbe?.riskAvailable === false
      ? "证据不足"
      : typeof targetProbe?.purityScore === "number"
        ? `${targetProbe.purityScore} · ${targetProbe.purityLabel || "综合参考"}`
        : "尚未评分";
  const usedGb =
    target?.totalGb !== null &&
    target?.remainingGb !== null &&
    target?.totalGb !== undefined &&
    target?.remainingGb !== undefined
      ? Math.max(0, target.totalGb - target.remainingGb)
      : null;
  const saveCopy = useMemo(
    () =>
      preferences.mode === "sticky"
        ? `已保留 ${preferences.country} · 粘性 ${preferences.stickyMinutes} 分钟的本机偏好`
        : `已保留 ${preferences.country} · 随机轮换的本机偏好`,
    [preferences],
  );

  if (!target) return null;
  const targetId = target.id;
  const parameterizedControl = target.parameterizedControl === true;
  const availableFrontNodes = frontNodes.filter((node) => node.id !== targetId);
  const selectedFrontNode = availableFrontNodes.find((node) => node.id === frontNodeId) ?? null;
  const automaticFrontNode = availableFrontNodes[0] ?? null;
  const effectiveFrontNode = frontMode === "manual" ? selectedFrontNode : automaticFrontNode;
  const visibleCountries = COUNTRY_OPTIONS.filter((country) => {
    const query = countryQuery.trim().toLocaleLowerCase("zh-Hans");
    const regionCodes = WORLD_REGION_CODES[preferences.worldRegion as keyof typeof WORLD_REGION_CODES] ?? null;
    const matchesRegion = !country.code || !regionCodes || regionCodes.has(country.code);
    const matchesQuery = !query || country.name.toLocaleLowerCase("zh-Hans").includes(query) || country.code.toLowerCase().includes(query);
    return matchesRegion && matchesQuery;
  });
  const renderedCountries = visibleCountries.slice(0, countryLimit);
  const selectedCountryCode = countryCodeFor(preferences.country);
  const regionOptions = REGION_OPTIONS_BY_COUNTRY[selectedCountryCode] ?? ["自动匹配"];
  const cityOptions = CITY_OPTIONS_BY_COUNTRY[selectedCountryCode] ?? ["自动选择"];

  function update<K extends keyof ResidentialPreferences>(
    key: K,
    value: ResidentialPreferences[K],
  ) {
    setPreferences((current) => ({ ...current, [key]: value }));
  }

  function saveFrontPreference() {
    const next: FrontNodePreference = {
      mode: frontMode,
      nodeId: frontMode === "manual" ? selectedFrontNode?.id ?? null : null,
    };
    onFrontPreferenceSaved?.(next);
    return next;
  }

  function renderPreferencePicker(
    menu: Exclude<PreferenceMenu, null>,
    label: string,
    value: string,
    options: readonly string[],
    onSelect: (next: string) => void,
  ) {
    const pickerId = `residential-${menu}-list`;
    const isOpen = preferenceMenu === menu;
    return (
      <div className={`residential-console-choice ${isOpen ? "is-open" : ""}`}>
        <button
          type="button"
          className="residential-console-choice-trigger"
          onClick={() => {
            // The country list is positioned above the compact preference rows.
            // Keep one selector open at a time so a previously opened city list
            // cannot cover the country trigger or its results.
            setCountryPickerOpen(false);
            setPreferenceMenu((current) => (current === menu ? null : menu));
          }}
          aria-expanded={isOpen}
          aria-controls={pickerId}
        >
          <span>{label}</span>
          <strong>{value}</strong>
          <i aria-hidden="true">⌄</i>
        </button>
        {isOpen && (
          <div className="residential-console-choice-picker" id={pickerId} role="listbox" aria-label={label}>
            {options.map((option) => (
              <button
                type="button"
                role="option"
                aria-selected={value === option}
                className={value === option ? "is-selected" : ""}
                key={option}
                onClick={() => {
                  onSelect(option);
                  setPreferenceMenu(null);
                }}
              >
                <span>{option}</span>
                <i aria-hidden="true">{value === option ? "✓" : "›"}</i>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  async function savePreferences() {
    if (availableFrontNodes.length === 0) {
      onSaved?.(`${isIsp ? "ISP" : "住宅 IP"}需要先导入一个 VPS 或 VPN 节点作为前置节点。`);
      return;
    }
    const savedFront = saveFrontPreference();
    try {
      window.localStorage.setItem(preferenceKey(targetId), JSON.stringify(preferences));
    } catch {}
    if (parameterizedControl && bridge.ready) {
      setSaveState("saving");
      try {
        await bridge.sendCommand("apply_residential_parameters", {
          owner: username,
          providerId: targetId,
          countryCode: countryCodeFor(preferences.country),
          mode: preferences.mode,
          stickyMinutes: Number(preferences.stickyMinutes),
        });
        setSaveState("saved");
        onSaved?.(`已安全写入住宅入口参数；前置节点${savedFront.mode === "auto" ? "保持自动优选" : "已保存"}，下次连接会使用新的地区、粘性与时长。`);
      } catch (error) {
        setSaveState("idle");
        onSaved?.(error instanceof Error ? error.message : "住宅入口参数暂时未写入");
        return;
      }
    } else {
      setSaveState("saved");
      const savedPreferenceCopy = isIsp
        ? `已保留 ISP 的${savedFront.mode === "auto" ? "自动优选" : "手动前置"}偏好`
        : saveCopy;
      onSaved?.(
        parameterizedControl
          ? `${savedPreferenceCopy}；前置节点偏好已保存，请在天下无敌 Android App 内应用到已导入的本机配置。`
          : `${savedPreferenceCopy}；前置节点偏好已保存，尚未推送到供应商。`,
      );
    }
    try {
      navigator.vibrate?.(9);
    } catch {}
    window.setTimeout(() => setSaveState("idle"), 2200);
  }

  return (
    <div
      className="sheet-backdrop residential-control-backdrop"
      role="presentation"
      onMouseDown={onClose}
    >
      <section
        className="residential-control-sheet"
        data-card-effect="constellation"
        role="dialog"
        aria-modal="true"
        aria-labelledby="residential-control-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        {wallpaperUrl && (
          <span
            className="residential-console-wallpaper"
            style={{ backgroundImage: `url("${wallpaperUrl}")` }}
            aria-hidden="true"
          />
        )}
        <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
        <header
          className="residential-control-hero"
        >
          <button className="residential-control-back" type="button" onClick={onClose} aria-label="返回线路">‹</button>
          <div>
            <p>线路 / {isIsp ? "ISP" : "住宅 IP"}</p>
            <h2 id="residential-control-title">{target.name} · {isIsp ? "静态出口" : "全球住宅"}</h2>
            <span><i />{targetProbe?.ip ? "已检测 · 当前出口已采样" : "等待检测 · 不自动消耗流量"}</span>
          </div>
          <button
            className="residential-control-probe"
            type="button"
            onClick={() => onRequestProbe?.(targetId)}
            aria-label="检测当前出口"
          >
            检测出口
          </button>
        </header>

        <section className="residential-console-identity" aria-label={`${isIsp ? "ISP" : "住宅"}服务状态`}>
          <span className="residential-console-mark" aria-hidden="true">{target.name.slice(0, 1).toUpperCase()}</span>
          <div>
            <small>当前服务</small>
            <strong>{target.name}</strong>
            <em>{isIsp ? "ISP · 前置路径与出口控制" : target.parameterizedControl ? "住宅 IP（轮换） · 参数型入口" : "住宅 IP（轮换） · 本机偏好控制"}</em>
          </div>
          <span className="residential-console-balance">
              <small>{isIsp ? "出口" : "剩余"}</small>
            <strong>{isIsp ? "固定" : formatGb(target.remainingGb)}</strong>
          </span>
        </section>

        <section className="residential-console-exit" aria-labelledby="residential-exit-title">
          <header>
            <div>
              <small>当前出口 · 仅来自手动小探针</small>
              <strong id="residential-exit-title">{targetProbe?.ip || "等待小探针"}</strong>
              <em>{locationLabel(targetProbe)}</em>
            </div>
            <span className="residential-console-exit-constellation" aria-hidden="true"><i /><i /><i /><i /><i /></span>
          </header>
          <div className="residential-console-gold-thread" aria-hidden="true"><i /><i /><i /></div>
          <div className="residential-console-exit-usage">
            <span><small>已用</small><strong>{formatGb(usedGb)}</strong></span>
            <b aria-hidden="true" />
            <span><small>剩余 / 总量</small><strong>{formatGb(target.remainingGb)} / {formatGb(target.totalGb)}</strong></span>
          </div>
          <div className="residential-console-exit-grid">
            <span><small>地区</small><strong>{locationLabel(targetProbe)}</strong></span>
            <span><small>IP 属性</small><strong>{attribution}</strong></span>
            <span><small>企业 / ASN</small><strong>{ownership}</strong></span>
            <span><small>纯净度参考</small><strong>{purity}</strong></span>
          </div>
          <p>“检测出口”才会启动一次低流量小探针；打开工作台不会自动探查。</p>
        </section>

        <section className="residential-console-upstream" aria-labelledby="upstream-preference-title">
          <header>
            <div>
              <small>UPSTREAM PATH</small>
              <strong id="upstream-preference-title">前置节点</strong>
            </div>
            <span>{effectiveFrontNode ? effectiveFrontNode.label : "尚未导入可用前置"}</span>
          </header>
          <div className="residential-console-upstream-mode" role="group" aria-label="前置节点选择方式">
            <button
              className={frontMode === "auto" ? "is-active" : ""}
              type="button"
              onClick={() => setFrontMode("auto")}
              aria-pressed={frontMode === "auto"}
            >
              <i aria-hidden="true">✦</i>
              自动优选
              <small>仅在 VPS / VPN 中保存偏好</small>
            </button>
            <button
              className={frontMode === "manual" ? "is-active" : ""}
              type="button"
              disabled={availableFrontNodes.length === 0}
              onClick={() => {
                setFrontMode("manual");
                if (!frontNodeId && availableFrontNodes[0]) setFrontNodeId(availableFrontNodes[0].id);
              }}
              aria-pressed={frontMode === "manual"}
            >
              <i aria-hidden="true">⌁</i>
              手动指定
              <small>固定一条前置线路</small>
            </button>
          </div>
          {availableFrontNodes.length === 0 ? (
            <p className="residential-console-upstream-required">先导入一个 VPS 或 VPN 节点，才可作为前置节点。</p>
          ) : frontMode === "manual" && (
            <div className="residential-console-front-list" role="list" aria-label="可用前置节点">
              {availableFrontNodes.map((node) => (
                <button
                  type="button"
                  key={node.id}
                  className={frontNodeId === node.id ? "is-selected" : ""}
                  onClick={() => setFrontNodeId(node.id)}
                  aria-pressed={frontNodeId === node.id}
                >
                  <span><strong>{node.label}</strong><small>{node.typeLabel}</small></span>
                  <i aria-hidden="true">{frontNodeId === node.id ? "✓" : "›"}</i>
                </button>
              ))}
            </div>
          )}
          <p className="residential-console-upstream-note">
            自动优选会保存为前置偏好。当前 Android 原生核心仍是单出口实现，未启用两跳时不会假装已经链式连接；链式核心接入后会沿用此选择。
          </p>
        </section>

        {!isIsp && <section className="residential-console-preferences" aria-labelledby="residential-preferences-title">
          <header>
            <div>
              <small>EXIT PREFERENCE</small>
              <strong id="residential-preferences-title">出口偏好</strong>
            </div>
            <span>保存后生效</span>
          </header>
          {renderPreferencePicker(
            "worldRegion",
            "地区",
            preferences.worldRegion,
            WORLD_REGION_OPTIONS,
            (next) => {
              update("worldRegion", next);
              const codes = WORLD_REGION_CODES[next as keyof typeof WORLD_REGION_CODES];
              const currentCode = countryCodeFor(preferences.country);
              if (codes && currentCode && !codes.has(currentCode)) {
                update("country", "全球随机");
                update("region", "自动匹配");
                update("city", "自动选择");
              }
              setCountryLimit(60);
            },
          )}
          <div className={`residential-console-country ${countryPickerOpen ? "is-open" : ""}`}>
            <button
              type="button"
              className="residential-console-country-trigger"
              onClick={() => {
                // Country and city/region menus deliberately share one visual
                // layer. Closing the compact menu first prevents overlap on a
                // narrow Android viewport.
                setPreferenceMenu(null);
                setCountryLimit(60);
                setCountryPickerOpen((current) => !current);
              }}
              aria-expanded={countryPickerOpen}
              aria-controls="residential-country-list"
            >
              <span>国家 / 地区</span>
              <strong>{preferences.country}</strong>
              <i aria-hidden="true">⌄</i>
            </button>
            {countryPickerOpen && (
              <div className="residential-console-country-picker" id="residential-country-list">
                <label>
                  <span className="sr-only">搜索国家或 ISO 代码</span>
                  <input
                    autoFocus
                    value={countryQuery}
                    onChange={(event) => {
                      setCountryQuery(event.target.value);
                      setCountryLimit(60);
                    }}
                    placeholder="搜索国家 / ISO 代码"
                  />
                </label>
                <div role="listbox" aria-label="全部国家和地区">
                  {renderedCountries.map((country) => (
                    <button
                      type="button"
                      role="option"
                      aria-selected={preferences.country === country.name}
                      className={preferences.country === country.name ? "is-selected" : ""}
                      key={country.code || "global"}
                      onClick={() => {
                        update("country", country.name);
                        update("region", "自动匹配");
                        update("city", "自动选择");
                        setPreferenceMenu(null);
                        setCountryPickerOpen(false);
                        setCountryQuery("");
                      }}
                    >
                      <span>{country.name}</span>
                      <small>{country.code || "AUTO"}</small>
                    </button>
                  ))}
                  {visibleCountries.length > renderedCountries.length && (
                    <button
                      type="button"
                      className="residential-country-more"
                      onClick={() => setCountryLimit((current) => current + 60)}
                    >
                      <span>显示更多国家 / 地区</span>
                      <small>{visibleCountries.length - renderedCountries.length}</small>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
          {renderPreferencePicker(
            "region",
            "省州 / 区域",
            preferences.region,
            regionOptions,
            (next) => update("region", next),
          )}
          {renderPreferencePicker(
            "city",
            "城市",
            preferences.city,
            cityOptions,
            (next) => update("city", next),
          )}
          <div className="residential-console-mode" role="group" aria-label="IP 轮换模式">
            <span>轮换模式</span>
            <div>
              <button
                className={preferences.mode === "random" ? "is-active" : ""}
                type="button"
                onClick={() => update("mode", "random")}
                aria-pressed={preferences.mode === "random"}
              >随机</button>
              <button
                className={preferences.mode === "sticky" ? "is-active" : ""}
                type="button"
                onClick={() => update("mode", "sticky")}
                aria-pressed={preferences.mode === "sticky"}
              >粘性</button>
            </div>
          </div>
          {preferences.mode === "sticky" && (
            renderPreferencePicker(
              "stickyMinutes",
              "粘性时长",
              `${preferences.stickyMinutes} 分钟`,
              STICKY_MINUTES.map((minutes) => `${minutes} 分钟`),
              (next) => update("stickyMinutes", next.replace(" 分钟", "")),
            )
          )}
          <div className="residential-console-advanced">
            <span>
              <strong>高级偏好</strong>
              <small>协议与地区保持仅写入本机，不触碰账号或密码。</small>
            </span>
            <div>
              <button
                className={preferences.protocol === "http" ? "is-active" : ""}
                type="button"
                onClick={() => update("protocol", "http")}
              >HTTP</button>
              <button
                className={preferences.protocol === "socks5" ? "is-active" : ""}
                type="button"
                onClick={() => update("protocol", "socks5")}
              >SOCKS5</button>
              <button
                className={preferences.keepRegion ? "is-active" : ""}
                type="button"
                onClick={() => update("keepRegion", !preferences.keepRegion)}
                aria-pressed={preferences.keepRegion}
              >保持地区</button>
            </div>
          </div>
        </section>}

        <aside className="residential-console-boundary">
          <span aria-hidden="true">✦</span>
          <p>
            {isIsp ? (
              <><strong>这是 ISP 的前置与出口偏好层。</strong>前置选择会安全保存在当前账号的本机偏好中；固定 ISP 的服务商参数不会被伪造修改。</>
            ) : target.parameterizedControl ? (
              <><strong>这是已识别的参数型住宅入口。</strong>保存会只在 Android 加密配置中修改 geo / sid / ttl，下一次连接生效；不会读取或显示账号密码。</>
            ) : (
              <><strong>这是本机偏好层。</strong>当前供应商的改国家、城市与粘性接口尚未绑定；保存不会伪造切换结果，也不会泄露连接资料。</>
            )}
          </p>
        </aside>

        <footer className="residential-console-actions">
          <button className="residential-console-close" type="button" onClick={onClose}>返回线路</button>
          <button className="residential-console-save" type="button" disabled={saveState === "saving"} onClick={() => void savePreferences()}>
            {saveState === "saving" ? "正在安全应用…" : saveState === "saved" ? target.parameterizedControl ? "已应用到下一次连接" : "已保存本机偏好" : target.parameterizedControl ? "应用到下一次连接" : "保存偏好"}
          </button>
        </footer>
      </section>
    </div>
  );
}

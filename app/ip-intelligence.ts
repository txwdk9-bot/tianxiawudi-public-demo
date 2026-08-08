export type IpSourceReportDetail = {
  label: string;
  value: string;
};

export type IpSourceReport = {
  sourceId: string;
  sourceName: string;
  status: "success" | "failed";
  checkedAt: string;
  riskScore: number | null;
  riskLabel: string;
  confidenceScore: number | null;
  summary: string;
  details: IpSourceReportDetail[];
};

export type IpGeneratedReport = {
  id: "identity" | "risk" | "c-segment" | "scenarios";
  title: string;
  eyebrow: string;
  status: "success" | "partial" | "unavailable";
  checkedAt: string;
  score: number | null;
  scoreLabel: string;
  confidenceScore: number | null;
  summary: string;
  details: IpSourceReportDetail[];
  signals: string[];
  note: string;
};

export type IpScenarioAssessment = {
  id: "google" | "ai" | "social" | "commerce" | "streaming";
  name: string;
  score: number | null;
  riskLevel: string;
  suitability: string;
  reason: string;
};

export type IpCSegmentPortrait = {
  status: "complete" | "partial" | "unavailable";
  cidr: string;
  checkedAt: string;
  sampled: number;
  validSamples: number;
  dominantAsn: string;
  dominantCompany: string;
  sameAsnPercent: number | null;
  sameCompanyPercent: number | null;
  sameCountryPercent: number | null;
  datacenterPercent: number | null;
  ispPercent: number | null;
  riskyNeighborPercent: number | null;
  proxyCount: number;
  vpnCount: number;
  torCount: number;
  abuserCount: number;
  riskScore: number | null;
  riskLabel: string;
  confidenceScore: number;
  summary: string;
  signals: string[];
};

export type IpIntelligence = {
  ip: string;
  country: string;
  countryCode: string;
  region: string;
  city: string;
  timezone: string;
  asn: string;
  organization: string;
  networkType: string;
  isMobile: boolean;
  isDatacenter: boolean;
  isProxy: boolean;
  isVpn: boolean;
  isTor: boolean;
  isAbuser: boolean;
  purityScore: number;
  purityLabel: string;
  source: string;
  checkedAt: string;
  asnOwner: string;
  company: string;
  companyDomain: string;
  networkCidr: string;
  netname: string;
  ipType: string;
  locationZh: string;
  latitude: string;
  longitude: string;
  rir: string;
  asnCountryCode: string;
  asnDomain: string;
  networkRange: string;
  locationAccuracy: string;
  abuseEmail: string;
  ownerCompanyRelation: string;
  ownerCompanyMatch: boolean;
  riskScore: number;
  riskLabel: string;
  riskAvailable: boolean;
  riskEvidenceCount: number;
  fraudScore: number;
  fraudLabel: string;
  fraudAvailable: boolean;
  fraudEvidenceCount: number;
  confidenceScore: number;
  nativeLikelihood: number;
  nativeLabel: string;
  sharedEstimate: string;
  googleRiskScore: number;
  googleRiskLabel: string;
  googleRiskAvailable: boolean;
  googleReasons: string[];
  scenarioAssessments: IpScenarioAssessment[];
  cSegment: IpCSegmentPortrait;
  generatedReports: IpGeneratedReport[];
  sourceReports: IpSourceReport[];
};

type Fallback = Partial<
  Pick<
    IpIntelligence,
    | "country"
    | "countryCode"
    | "region"
    | "city"
    | "timezone"
    | "asn"
    | "organization"
  >
>;

export type IpLookupOptions = {
  profile?: "full" | "light";
};

type RiskFlags = {
  isMobile: boolean;
  isDatacenter: boolean;
  isProxy: boolean;
  isVpn: boolean;
  isTor: boolean;
  isAbuser: boolean;
};

type PartialRiskFlags = Partial<RiskFlags>;

type NetworkClass =
  | "residential"
  | "isp"
  | "mobile"
  | "hosting"
  | "business"
  | "education"
  | "government"
  | "proxy"
  | "vpn"
  | "tor"
  | "unknown";

type SourceId =
  | "ipapi"
  | "ipwhois"
  | "proxycheck"
  | "ipqs"
  | "abuseipdb"
  | "ipinfo"
  | "virustotal";

type SourceSnapshot = {
  sourceId: SourceId;
  sourceName: string;
  checkedAt: string;
  country: string;
  countryCode: string;
  region: string;
  city: string;
  timezone: string;
  asn: string;
  asnOwner: string;
  company: string;
  companyDomain: string;
  networkCidr: string;
  netname: string;
  asnCountryCode: string;
  networkClass: NetworkClass;
  flags: PartialRiskFlags;
  riskScore: number | null;
  riskLabel: string;
  confidenceScore: number | null;
  sharedAddressEstimate: number | null;
  sharedSignal: boolean | null;
  dynamicSignal: boolean | null;
  summary: string;
  details: IpSourceReportDetail[];
  latitude?: string;
  longitude?: string;
  rir?: string;
  asnDomain?: string;
  networkRange?: string;
  locationAccuracy?: string;
  abuseEmail?: string;
};

type SourceTask = {
  sourceId: SourceId;
  sourceName: string;
  task: Promise<SourceSnapshot>;
};

type CloudflareRequestInit = RequestInit & {
  cf?: {
    cacheTtl?: number;
  };
};

const REQUEST_TIMEOUT_MS = 6500;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function safeText(value: unknown, fallback = "") {
  if (typeof value === "string") {
    return value.trim().slice(0, 180);
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return fallback;
}

function safeNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function unixTimestamp(value: unknown) {
  const seconds = safeNumber(value);
  if (seconds === null || seconds <= 0) return "";
  const date = new Date(seconds * 1000);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function clamp(value: number, minimum = 0, maximum = 100) {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeAsn(value: unknown) {
  const raw = safeText(value);
  if (!raw) return "";
  return /^AS/i.test(raw)
    ? raw.replace(/^AS/i, "AS")
    : /^\d+$/.test(raw)
      ? `AS${raw}`
      : raw;
}

function normalizeCountryCode(value: unknown) {
  return safeText(value).toUpperCase().slice(0, 3);
}

function classifyNetwork(value: unknown): NetworkClass {
  const raw = safeText(value).toLowerCase();
  if (!raw) return "unknown";
  if (raw.includes("tor")) return "tor";
  if (raw.includes("vpn")) return "vpn";
  if (raw.includes("proxy")) return "proxy";
  if (
    raw.includes("hosting") ||
    raw.includes("datacenter") ||
    raw.includes("data center") ||
    raw.includes("content delivery") ||
    raw.includes("transit")
  ) {
    return "hosting";
  }
  if (raw.includes("mobile") || raw.includes("wireless")) return "mobile";
  if (
    raw.includes("residential") ||
    raw.includes("fixed line") ||
    raw.includes("broadband")
  ) {
    return "residential";
  }
  if (raw.includes("education") || raw.includes("university")) {
    return "education";
  }
  if (raw.includes("government") || raw.includes("military")) {
    return "government";
  }
  if (raw === "isp" || raw.includes("internet service")) return "isp";
  if (
    raw.includes("business") ||
    raw.includes("commercial") ||
    raw.includes("organization") ||
    raw.includes("corporate")
  ) {
    return "business";
  }
  return "unknown";
}

function booleanLabel(value: boolean | undefined) {
  if (value === undefined) return "";
  return value ? "是" : "否";
}

function deviceEstimateLabel(value: number | null) {
  if (value === null) return "";
  const estimate = Math.max(0, Math.round(value));
  if (estimate <= 1) return "约 1 台设备量级（非人数）";
  if (estimate <= 10) return "1–10 台设备量级（非人数）";
  if (estimate <= 100) return "10–100 台设备量级（非人数）";
  if (estimate <= 1000) return "100–1,000 台设备量级（非人数）";
  return "1,000 台以上设备量级（非人数）";
}

function makeDetails(
  values: Array<[label: string, value: unknown]>,
): IpSourceReportDetail[] {
  return values.flatMap(([label, value]) => {
    const text = safeText(value);
    return text ? [{ label, value: text }] : [];
  });
}

function riskLabel(score: number) {
  if (score >= 67) return "高风险";
  if (score >= 34) return "中风险";
  return "低风险";
}

function purityLabel(score: number) {
  if (score >= 90) return "优秀";
  if (score >= 75) return "良好";
  if (score >= 55) return "一般";
  return "风险偏高";
}

const REGION_ZH: Record<string, string> = {
  california: "加利福尼亚州",
  "new york": "纽约州",
  texas: "得克萨斯州",
  florida: "佛罗里达州",
  washington: "华盛顿州",
  illinois: "伊利诺伊州",
  virginia: "弗吉尼亚州",
  georgia: "佐治亚州",
  arizona: "亚利桑那州",
  colorado: "科罗拉多州",
  oregon: "俄勒冈州",
  nevada: "内华达州",
  ohio: "俄亥俄州",
  pennsylvania: "宾夕法尼亚州",
  "new jersey": "新泽西州",
  massachusetts: "马萨诸塞州",
  maryland: "马里兰州",
  michigan: "密歇根州",
  "north carolina": "北卡罗来纳州",
  "south carolina": "南卡罗来纳州",
  tennessee: "田纳西州",
  utah: "犹他州",
  missouri: "密苏里州",
  kansas: "堪萨斯州",
  minnesota: "明尼苏达州",
  wisconsin: "威斯康星州",
  indiana: "印第安纳州",
  kentucky: "肯塔基州",
  louisiana: "路易斯安那州",
  oklahoma: "俄克拉何马州",
  connecticut: "康涅狄格州",
  delaware: "特拉华州",
  hawaii: "夏威夷州",
  alaska: "阿拉斯加州",
};

const CITY_ZH: Record<string, string> = {
  "los angeles": "洛杉矶",
  "san francisco": "旧金山",
  "san jose": "圣何塞",
  "new york": "纽约",
  chicago: "芝加哥",
  dallas: "达拉斯",
  seattle: "西雅图",
  miami: "迈阿密",
  ashburn: "阿什本",
  atlanta: "亚特兰大",
  buffalo: "布法罗",
  phoenix: "菲尼克斯",
  denver: "丹佛",
  portland: "波特兰",
  "las vegas": "拉斯维加斯",
  houston: "休斯敦",
  boston: "波士顿",
  "salt lake city": "盐湖城",
  "kansas city": "堪萨斯城",
  london: "伦敦",
  frankfurt: "法兰克福",
  amsterdam: "阿姆斯特丹",
  paris: "巴黎",
  tokyo: "东京",
  osaka: "大阪",
  singapore: "新加坡",
  "hong kong": "香港",
  taipei: "台北",
  sydney: "悉尼",
  toronto: "多伦多",
  vancouver: "温哥华",
};

function displayCountryZh(countryCode: string, fallback: string) {
  const code = normalizeCountryCode(countryCode);
  if (code.length === 2) {
    try {
      const display = new Intl.DisplayNames(["zh-CN"], { type: "region" }).of(
        code,
      );
      if (display) return display;
    } catch {
      // Older runtimes can fall back to the provider's country name.
    }
  }
  return safeText(fallback) || code;
}

function localizedPart(value: string, dictionary: Record<string, string>) {
  const normalized = safeText(value);
  if (!normalized) return "";
  return dictionary[normalized.toLocaleLowerCase()] ?? normalized;
}

function chineseLocation(
  countryCode: string,
  country: string,
  region: string,
  city: string,
) {
  return [
    displayCountryZh(countryCode, country),
    localizedPart(region, REGION_ZH),
    localizedPart(city, CITY_ZH),
  ]
    .filter(Boolean)
    .join(" · ");
}

function normalizedOrganization(value: string) {
  return safeText(value)
    .toLocaleLowerCase()
    .replace(
      /\b(incorporated|inc|llc|ltd|limited|corp|corporation|company|co)\b/g,
      " ",
    )
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, " ")
    .trim();
}

function ownerCompanyAssessment(
  asnOwner: string,
  company: string,
  asnDomain: string,
  companyDomain: string,
) {
  const owner = normalizedOrganization(asnOwner);
  const operator = normalizedOrganization(company);
  const ownerDomain = safeText(asnDomain).toLocaleLowerCase();
  const operatorDomain = safeText(companyDomain).toLocaleLowerCase();
  if (!owner || !operator) {
    return {
      match: false,
      label: "资料不足，暂时无法比对",
    };
  }
  if (owner === operator) {
    return { match: true, label: "名称一致：ASN 与实际运营企业相同" };
  }
  if (
    owner.includes(operator) ||
    operator.includes(owner) ||
    (ownerDomain && operatorDomain && ownerDomain === operatorDomain)
  ) {
    return { match: true, label: "高度相关：名称或企业域名一致" };
  }
  return {
    match: false,
    label: "名称不同：可能是上游 ASN 与实际运营企业",
  };
}

function purityFrom(flags: RiskFlags) {
  let score = 100;
  if (flags.isDatacenter) score -= 18;
  if (flags.isProxy) score -= 22;
  if (flags.isVpn) score -= 18;
  if (flags.isTor) score -= 32;
  if (flags.isAbuser) score -= 42;
  score = Math.max(0, score);
  return { score, label: purityLabel(score) };
}

function networkType(flags: RiskFlags, classes: NetworkClass[]) {
  if (flags.isTor) return "Tor 出口";
  if (flags.isVpn) return "VPN 出口";
  if (flags.isProxy) return "代理出口";
  if (flags.isDatacenter || classes.includes("hosting")) return "机房/托管";
  if (flags.isMobile || classes.includes("mobile")) return "移动网络";
  if (classes.includes("residential")) return "住宅 IP";
  if (classes.includes("isp")) return "住宅/ISP";
  if (classes.includes("education")) return "教育网络";
  if (classes.includes("government")) return "政府网络";
  if (classes.includes("business")) return "商业网络";
  return "网络类型未知";
}

function consensus(values: Array<string | undefined>, fallback = "") {
  const candidates = values
    .map((value) => safeText(value))
    .filter((value) => value.length > 0);
  if (candidates.length === 0) return safeText(fallback);

  const counts = new Map<string, { count: number; value: string; first: number }>();
  candidates.forEach((value, index) => {
    const key = value.toLocaleLowerCase();
    const current = counts.get(key);
    if (current) {
      current.count += 1;
    } else {
      counts.set(key, { count: 1, value, first: index });
    }
  });
  return [...counts.values()].sort(
    (left, right) => right.count - left.count || left.first - right.first,
  )[0]?.value ?? safeText(fallback);
}

function agreement(values: string[]) {
  const candidates = values.map((value) => safeText(value)).filter(Boolean);
  if (candidates.length < 2) return null;
  const counts = new Map<string, number>();
  for (const value of candidates) {
    const key = value.toLocaleLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Math.max(...counts.values()) / candidates.length;
}

async function fetchJson(
  url: URL,
  init: RequestInit = {},
  cacheTtl = 600,
) {
  const headers = new Headers(init.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");
  const response = await fetch(url, {
    ...init,
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cf: { cacheTtl },
  } as CloudflareRequestInit);
  const body = asRecord(await response.json().catch(() => null));
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  if (Object.keys(body).length === 0) {
    throw new Error("返回内容不是有效 JSON");
  }
  return body;
}

function activeFlagSummary(flags: PartialRiskFlags) {
  const labels = [
    flags.isProxy && "代理",
    flags.isVpn && "VPN",
    flags.isTor && "Tor",
    flags.isDatacenter && "机房",
    flags.isAbuser && "滥用",
    flags.isMobile && "移动网络",
  ].filter((value): value is string => typeof value === "string");
  return labels.length > 0 ? labels.join("、") : "未发现常见风险标记";
}

async function fetchIpapi(ip: string): Promise<SourceSnapshot> {
  const url = new URL("https://api.ipapi.is");
  url.searchParams.set("q", ip);
  const apiKey = safeText(process.env.IPAPI_IS_KEY);
  if (apiKey) url.searchParams.set("key", apiKey);
  const body = await fetchJson(url, {}, 1800);
  if (body.error) throw new Error(safeText(body.error, "查询失败"));

  const location = asRecord(body.location);
  const asn = asRecord(body.asn);
  const company = asRecord(body.company);
  const abuse = asRecord(body.abuse);
  const flags: PartialRiskFlags = {
    isMobile: optionalBoolean(body.is_mobile),
    isDatacenter: optionalBoolean(body.is_datacenter),
    isProxy: optionalBoolean(body.is_proxy),
    isVpn: optionalBoolean(body.is_vpn),
    isTor: optionalBoolean(body.is_tor),
    isAbuser: optionalBoolean(body.is_abuser),
  };
  const companyType = safeText(company.type);
  const asnType = safeText(asn.type);
  const networkAbuseText =
    safeText(company.abuser_score) || safeText(asn.abuser_score);
  const accuracy = safeText(location.accuracy);
  const accuracyScore =
    accuracy === "VERY_HIGH"
      ? 95
      : accuracy === "HIGH"
        ? 85
        : accuracy === "MEDIUM"
          ? 70
          : accuracy
            ? 55
            : null;

  return {
    sourceId: "ipapi",
    sourceName: "ipapi.is",
    checkedAt: new Date().toISOString(),
    country: safeText(location.country) || safeText(location.country_name),
    countryCode: normalizeCountryCode(location.country_code),
    region: safeText(location.state) || safeText(location.region),
    city: safeText(location.city),
    timezone: safeText(location.timezone),
    asn: normalizeAsn(asn.asn),
    asnOwner: safeText(asn.org) || safeText(asn.organization),
    company: safeText(company.name),
    companyDomain: safeText(company.domain),
    networkCidr: safeText(asn.route),
    netname: safeText(company.netname),
    asnCountryCode: normalizeCountryCode(asn.country),
    networkClass: classifyNetwork(companyType || asnType),
    flags,
    riskScore: null,
    riskLabel: "标记型判断",
    confidenceScore: accuracyScore,
    sharedAddressEstimate: null,
    sharedSignal: null,
    dynamicSignal: null,
    summary: activeFlagSummary(flags),
    details: makeDetails([
      ["ASN", normalizeAsn(asn.asn)],
      ["ASN 所有者", safeText(asn.org) || safeText(asn.organization)],
      ["企业", safeText(company.name)],
      ["企业域名", safeText(company.domain)],
      ["企业类型", companyType || asnType],
      ["网络 CIDR", safeText(asn.route)],
      ["Netname", safeText(company.netname)],
      ["RIR", safeText(body.rir) || safeText(asn.rir)],
      ["ASN 注册国家", normalizeCountryCode(asn.country)],
      ["ASN 域名", safeText(asn.domain)],
      ["ASN 创建时间", safeText(asn.created)],
      ["ASN 更新时间", safeText(asn.updated)],
      ["企业管理网段", safeText(company.network)],
      ["经度", safeText(location.longitude)],
      ["纬度", safeText(location.latitude)],
      ["滥用联系邮箱", safeText(abuse.email) || safeText(asn.abuse)],
      ["企业/ASN 网段滥用占比", networkAbuseText],
      ["代理", booleanLabel(flags.isProxy)],
      ["VPN", booleanLabel(flags.isVpn)],
      ["Tor", booleanLabel(flags.isTor)],
      ["机房", booleanLabel(flags.isDatacenter)],
      ["滥用标记", booleanLabel(flags.isAbuser)],
      ["定位可信度", accuracy],
    ]),
    latitude: safeText(location.latitude),
    longitude: safeText(location.longitude),
    rir: safeText(body.rir) || safeText(asn.rir),
    asnDomain: safeText(asn.domain),
    networkRange: safeText(company.network),
    locationAccuracy: accuracy,
    abuseEmail: safeText(abuse.email) || safeText(asn.abuse),
  };
}

async function fetchIpwhois(ip: string): Promise<SourceSnapshot> {
  const url = new URL(`https://ipwho.is/${encodeURIComponent(ip)}`);
  const body = await fetchJson(url, {}, 1800);
  if (body.success === false) {
    throw new Error(safeText(body.message, "查询失败"));
  }

  const connection = asRecord(body.connection);
  const timezone = asRecord(body.timezone);
  const asnOwner = safeText(connection.isp) || safeText(connection.org);
  const company = safeText(connection.org) || asnOwner;

  return {
    sourceId: "ipwhois",
    sourceName: "IPWhois",
    checkedAt: new Date().toISOString(),
    country: safeText(body.country),
    countryCode: normalizeCountryCode(body.country_code),
    region: safeText(body.region),
    city: safeText(body.city),
    timezone: safeText(timezone.id),
    asn: normalizeAsn(connection.asn),
    asnOwner,
    company,
    companyDomain: safeText(connection.domain),
    networkCidr: "",
    netname: "",
    asnCountryCode: "",
    networkClass: "unknown",
    flags: {},
    riskScore: null,
    riskLabel: "基础资料校验",
    confidenceScore: null,
    sharedAddressEstimate: null,
    sharedSignal: null,
    dynamicSignal: null,
    summary: "用于交叉核对地理位置、ASN 与企业，不提供免费风险评分",
    details: makeDetails([
      ["地址类型", safeText(body.type)],
      ["国家", safeText(body.country)],
      ["地区", safeText(body.region)],
      ["城市", safeText(body.city)],
      ["时区", safeText(timezone.id)],
      ["ASN", normalizeAsn(connection.asn)],
      ["ASN 所有者 / ISP", asnOwner],
      ["企业 / 上游组织", company],
      ["企业域名", safeText(connection.domain)],
    ]),
  };
}

function proxycheckResult(body: Record<string, unknown>, ip: string) {
  const exact = asRecord(body[ip]);
  if (Object.keys(exact).length > 0) return exact;
  for (const [key, value] of Object.entries(body)) {
    if (key === "status" || key === "query_time") continue;
    const candidate = asRecord(value);
    if (Object.keys(candidate).length > 0) return candidate;
  }
  return {};
}

async function fetchProxycheck(ip: string): Promise<SourceSnapshot> {
  const url = new URL(`https://proxycheck.io/v3/${encodeURIComponent(ip)}`);
  url.searchParams.set("days", "7");
  const key = safeText(process.env.PROXYCHECK_API_KEY);
  if (key) url.searchParams.set("key", key);
  const body = await fetchJson(url, {}, 300);
  const status = safeText(body.status).toLowerCase();
  if (status !== "ok" && status !== "warning") {
    throw new Error(safeText(body.message, "查询失败"));
  }

  const result = proxycheckResult(body, ip);
  if (Object.keys(result).length === 0) throw new Error("缺少 IP 查询结果");
  const network = asRecord(result.network);
  const location = asRecord(result.location);
  const detections = asRecord(result.detections);
  const deviceEstimate = asRecord(result.device_estimate);
  const risk = safeNumber(detections.risk);
  const confidence = safeNumber(detections.confidence);
  const addressEstimate = safeNumber(deviceEstimate.address);
  const flags: PartialRiskFlags = {
    isDatacenter:
      optionalBoolean(detections.hosting) === true ||
      classifyNetwork(network.type) === "hosting",
    isProxy: optionalBoolean(detections.proxy),
    isVpn: optionalBoolean(detections.vpn),
    isTor: optionalBoolean(detections.tor),
    isAbuser:
      optionalBoolean(detections.compromised) === true ||
      optionalBoolean(detections.scraper) === true,
  };

  return {
    sourceId: "proxycheck",
    sourceName: "proxycheck.io v3",
    checkedAt: safeText(result.last_updated) || new Date().toISOString(),
    country: safeText(location.country_name),
    countryCode: normalizeCountryCode(location.country_code),
    region: safeText(location.region_name),
    city: safeText(location.city_name),
    timezone: safeText(location.timezone),
    asn: normalizeAsn(network.asn),
    asnOwner: safeText(network.provider),
    company: safeText(network.organisation),
    companyDomain: "",
    networkCidr: safeText(network.range),
    netname: "",
    asnCountryCode: "",
    networkClass: classifyNetwork(network.type),
    flags,
    riskScore: risk === null ? null : clamp(Math.round(risk)),
    riskLabel: risk === null ? "未提供数值评分" : riskLabel(risk),
    confidenceScore:
      confidence === null ? null : clamp(Math.round(confidence)),
    sharedAddressEstimate:
      addressEstimate === null ? null : Math.max(0, Math.round(addressEstimate)),
    sharedSignal:
      addressEstimate === null ? null : Math.round(addressEstimate) > 1,
    dynamicSignal: null,
    summary: activeFlagSummary(flags),
    details: makeDetails([
      ["ASN", normalizeAsn(network.asn)],
      ["ASN 所有者", safeText(network.provider)],
      ["企业", safeText(network.organisation)],
      ["网络类型", safeText(network.type)],
      ["网络 CIDR", safeText(network.range)],
      ["风险分", risk],
      ["检测置信度", confidence],
      ["单地址设备估算", deviceEstimateLabel(addressEstimate)],
      ["代理", booleanLabel(flags.isProxy)],
      ["VPN", booleanLabel(flags.isVpn)],
      ["Tor", booleanLabel(flags.isTor)],
      ["机房", booleanLabel(flags.isDatacenter)],
      ["受控/滥用", booleanLabel(flags.isAbuser)],
    ]),
  };
}

async function fetchIpqs(ip: string, key: string): Promise<SourceSnapshot> {
  const url = new URL(
    `https://ipqualityscore.com/api/json/ip/${encodeURIComponent(key)}/${encodeURIComponent(ip)}`,
  );
  url.searchParams.set("strictness", "1");
  url.searchParams.set("allow_public_access_points", "true");
  const body = await fetchJson(url, {}, 300);
  if (body.success === false) {
    throw new Error(safeText(body.message, "查询失败"));
  }

  const connectionClass = classifyNetwork(body.connection_type);
  const risk = safeNumber(body.fraud_score);
  const shared = optionalBoolean(body.shared_connection);
  const dynamic = optionalBoolean(body.dynamic_connection);
  const flags: PartialRiskFlags = {
    isMobile: optionalBoolean(body.mobile),
    isDatacenter: connectionClass === "hosting",
    isProxy: optionalBoolean(body.proxy),
    isVpn:
      optionalBoolean(body.vpn) === true ||
      optionalBoolean(body.active_vpn) === true,
    isTor:
      optionalBoolean(body.tor) === true ||
      optionalBoolean(body.active_tor) === true,
    isAbuser:
      optionalBoolean(body.recent_abuse) === true ||
      optionalBoolean(body.frequent_abuser) === true ||
      optionalBoolean(body.high_risk_attacks) === true,
  };

  return {
    sourceId: "ipqs",
    sourceName: "IPQualityScore",
    checkedAt: new Date().toISOString(),
    country: "",
    countryCode: normalizeCountryCode(body.country_code),
    region: safeText(body.region),
    city: safeText(body.city),
    timezone: safeText(body.timezone),
    asn: normalizeAsn(body.ASN),
    asnOwner: safeText(body.ISP),
    company: safeText(body.organization),
    companyDomain: "",
    networkCidr: "",
    netname: "",
    asnCountryCode: "",
    networkClass: connectionClass,
    flags,
    riskScore: risk === null ? null : clamp(Math.round(risk)),
    riskLabel: risk === null ? "未提供数值评分" : riskLabel(risk),
    confidenceScore: null,
    sharedAddressEstimate: null,
    sharedSignal: shared ?? null,
    dynamicSignal: dynamic ?? null,
    summary: activeFlagSummary(flags),
    details: makeDetails([
      ["ASN", normalizeAsn(body.ASN)],
      ["ISP / ASN 所有者", safeText(body.ISP)],
      ["企业", safeText(body.organization)],
      ["连接类型", safeText(body.connection_type)],
      ["Fraud Score", risk],
      ["代理", booleanLabel(flags.isProxy)],
      ["VPN", booleanLabel(flags.isVpn)],
      ["Tor", booleanLabel(flags.isTor)],
      ["近期滥用", booleanLabel(optionalBoolean(body.recent_abuse))],
      ["高风险攻击", booleanLabel(optionalBoolean(body.high_risk_attacks))],
      ["共享连接", booleanLabel(shared)],
      ["动态连接", booleanLabel(dynamic)],
      ["可信网络", booleanLabel(optionalBoolean(body.trusted_network))],
    ]),
  };
}

async function fetchAbuseIpdb(
  ip: string,
  key: string,
): Promise<SourceSnapshot> {
  const url = new URL("https://api.abuseipdb.com/api/v2/check");
  url.searchParams.set("ipAddress", ip);
  url.searchParams.set("maxAgeInDays", "90");
  const body = await fetchJson(
    url,
    {
      headers: {
        Key: key,
        Accept: "application/json",
      },
    },
    600,
  );
  const data = asRecord(body.data);
  if (Object.keys(data).length === 0) throw new Error("缺少 IP 查询结果");
  const risk = safeNumber(data.abuseConfidenceScore);
  const isTor = optionalBoolean(data.isTor);
  const usageType = safeText(data.usageType);
  const flags: PartialRiskFlags = {
    isTor,
    isDatacenter: classifyNetwork(usageType) === "hosting",
    isAbuser: risk === null ? undefined : risk > 0,
  };

  return {
    sourceId: "abuseipdb",
    sourceName: "AbuseIPDB",
    checkedAt: new Date().toISOString(),
    country: "",
    countryCode: normalizeCountryCode(data.countryCode),
    region: "",
    city: "",
    timezone: "",
    asn: "",
    asnOwner: safeText(data.isp),
    company: "",
    companyDomain: safeText(data.domain),
    networkCidr: "",
    netname: "",
    asnCountryCode: "",
    networkClass: classifyNetwork(usageType),
    flags,
    riskScore: risk === null ? null : clamp(Math.round(risk)),
    riskLabel:
      risk === null ? "未提供数值评分" : `滥用置信度 ${Math.round(risk)}`,
    confidenceScore: null,
    sharedAddressEstimate: null,
    sharedSignal: null,
    dynamicSignal: null,
    summary:
      risk === null || risk === 0
        ? "近 90 天未返回明确滥用置信度"
        : `近 90 天滥用置信度 ${Math.round(risk)}`,
    details: makeDetails([
      ["使用类型", usageType],
      ["ISP", safeText(data.isp)],
      ["域名", safeText(data.domain)],
      ["滥用置信度", risk],
      ["举报总数", safeNumber(data.totalReports)],
      ["不同举报来源（非共享人数）", safeNumber(data.numDistinctUsers)],
      ["最近举报", safeText(data.lastReportedAt)],
      ["Tor", booleanLabel(isTor)],
    ]),
  };
}

async function fetchIpinfo(ip: string, token: string): Promise<SourceSnapshot> {
  const url = new URL(
    `https://api.ipinfo.io/lite/${encodeURIComponent(ip)}`,
  );
  url.searchParams.set("token", token);
  const body = await fetchJson(url, {}, 1800);
  if (body.error) {
    const error = asRecord(body.error);
    throw new Error(safeText(error.message, "查询失败"));
  }

  return {
    sourceId: "ipinfo",
    sourceName: "IPinfo Lite",
    checkedAt: new Date().toISOString(),
    country: safeText(body.country),
    countryCode: normalizeCountryCode(body.country_code),
    region: "",
    city: "",
    timezone: "",
    asn: normalizeAsn(body.asn),
    asnOwner: safeText(body.as_name),
    company: "",
    companyDomain: safeText(body.as_domain),
    networkCidr: "",
    netname: "",
    asnCountryCode: "",
    networkClass: "unknown",
    flags: {},
    riskScore: null,
    riskLabel: "基础资料校验",
    confidenceScore: null,
    sharedAddressEstimate: null,
    sharedSignal: null,
    dynamicSignal: null,
    summary: "用于交叉核对国家与 ASN，不提供免费风险评分",
    details: makeDetails([
      ["国家", safeText(body.country)],
      ["国家代码", normalizeCountryCode(body.country_code)],
      ["ASN", normalizeAsn(body.asn)],
      ["ASN 所有者", safeText(body.as_name)],
      ["ASN 域名", safeText(body.as_domain)],
    ]),
  };
}

async function fetchVirusTotal(
  ip: string,
  key: string,
): Promise<SourceSnapshot> {
  const url = new URL(
    `https://www.virustotal.com/api/v3/ip_addresses/${encodeURIComponent(ip)}`,
  );
  const body = await fetchJson(
    url,
    {
      headers: {
        "x-apikey": key,
        Accept: "application/json",
      },
    },
    600,
  );
  const data = asRecord(body.data);
  const attributes = asRecord(data.attributes);
  if (Object.keys(attributes).length === 0) {
    throw new Error("缺少 IP 查询结果");
  }

  const stats = asRecord(attributes.last_analysis_stats);
  const malicious = Math.max(0, safeNumber(stats.malicious) ?? 0);
  const suspicious = Math.max(0, safeNumber(stats.suspicious) ?? 0);
  const harmless = Math.max(0, safeNumber(stats.harmless) ?? 0);
  const undetected = Math.max(0, safeNumber(stats.undetected) ?? 0);
  const timeout = Math.max(0, safeNumber(stats.timeout) ?? 0);
  const analysisTotal =
    malicious + suspicious + harmless + undetected + timeout;
  const risk =
    analysisTotal > 0
      ? clamp(
          Math.round(
            ((malicious + suspicious * 0.5) / analysisTotal) * 100,
          ),
        )
      : null;
  const reputation = safeNumber(attributes.reputation);
  const tags = Array.isArray(attributes.tags)
    ? attributes.tags.map((tag) => safeText(tag)).filter(Boolean)
    : [];
  const normalizedTags = tags.map((tag) => tag.toLowerCase());
  const tagIncludes = (needle: string) =>
    normalizedTags.some((tag) => tag.includes(needle));
  const isProxy = tagIncludes("proxy");
  const isVpn = tagIncludes("vpn");
  const isTor = tagIncludes("tor");
  const isDatacenter = [
    "hosting",
    "datacenter",
    "data-center",
    "cloud",
    "cdn",
  ].some(tagIncludes);
  const flags: PartialRiskFlags = {
    isProxy,
    isVpn,
    isTor,
    isDatacenter,
    isAbuser:
      malicious > 0 ||
      suspicious > 0 ||
      (reputation !== null && reputation < 0),
  };
  const networkClass: NetworkClass = isTor
    ? "tor"
    : isVpn
      ? "vpn"
      : isProxy
        ? "proxy"
        : isDatacenter
          ? "hosting"
          : classifyNetwork(tags.join(" "));
  const lastAnalysisAt = unixTimestamp(attributes.last_analysis_date);

  return {
    sourceId: "virustotal",
    sourceName: "VirusTotal",
    checkedAt: new Date().toISOString(),
    country: "",
    countryCode: normalizeCountryCode(attributes.country),
    region: "",
    city: "",
    timezone: "",
    asn: normalizeAsn(attributes.asn),
    asnOwner: safeText(attributes.as_owner),
    company: safeText(attributes.as_owner),
    companyDomain: "",
    networkCidr: safeText(attributes.network),
    netname: "",
    asnCountryCode: "",
    networkClass,
    flags,
    riskScore: risk,
    riskLabel:
      risk === null ? "未提供多引擎统计" : `多引擎命中率 ${risk}%`,
    confidenceScore: null,
    sharedAddressEstimate: null,
    sharedSignal: null,
    dynamicSignal: null,
    summary:
      analysisTotal === 0
        ? "暂未返回多引擎分析统计"
        : malicious > 0 || suspicious > 0
        ? `${malicious} 个恶意、${suspicious} 个可疑引擎命中`
        : "未发现恶意/可疑引擎命中",
    details: makeDetails([
      ["ASN", normalizeAsn(attributes.asn)],
      ["ASN 所有者", safeText(attributes.as_owner)],
      ["网络 CIDR", safeText(attributes.network)],
      ["国家代码", normalizeCountryCode(attributes.country)],
      ["社区 Reputation", reputation],
      ["恶意引擎", malicious],
      ["可疑引擎", suspicious],
      ["无害引擎", harmless],
      ["未检出引擎", undetected],
      ["超时引擎", timeout],
      ["标签", tags.join("、")],
      ["最近多引擎分析", lastAnalysisAt],
    ]),
  };
}

function mergeFlags(snapshots: SourceSnapshot[]): RiskFlags {
  const flag = (key: keyof RiskFlags) =>
    snapshots.some((snapshot) => snapshot.flags[key] === true);
  return {
    isMobile: flag("isMobile"),
    isDatacenter: flag("isDatacenter"),
    isProxy: flag("isProxy"),
    isVpn: flag("isVpn"),
    isTor: flag("isTor"),
    isAbuser: flag("isAbuser"),
  };
}

function compositeRisk(snapshots: SourceSnapshot[], flags: RiskFlags) {
  const evidenceSources = snapshots.filter(
    (snapshot) =>
      snapshot.riskScore !== null ||
      Object.values(snapshot.flags).some(
        (value) => typeof value === "boolean",
      ),
  );
  const flagRisk = 100 - purityFrom(flags).score;
  const comparableScores = snapshots.flatMap((snapshot) => {
    if (snapshot.riskScore === null) return [];
    if (snapshot.sourceId === "abuseipdb") {
      // AbuseIPDB measures report confidence, not transaction fraud risk.
      return [Math.round(snapshot.riskScore * 0.8)];
    }
    if (
      snapshot.sourceId === "proxycheck" ||
      snapshot.sourceId === "ipqs"
    ) {
      return [snapshot.riskScore];
    }
    return [];
  });
  const strongestProvider =
    comparableScores.length > 0 ? Math.max(...comparableScores) : 0;
  const highRiskAgreement = comparableScores.filter((score) => score >= 60);
  const consensusAdjustment = highRiskAgreement.length >= 2 ? 5 : 0;
  return {
    score: clamp(
      Math.round(Math.max(flagRisk, strongestProvider) + consensusAdjustment),
    ),
    available: evidenceSources.length > 0,
    evidenceCount: evidenceSources.length,
  };
}

function fraudAssessment(snapshots: SourceSnapshot[]) {
  const scores = snapshots.flatMap((snapshot) =>
    (snapshot.sourceId === "proxycheck" || snapshot.sourceId === "ipqs") &&
    snapshot.riskScore !== null
      ? [snapshot.riskScore]
      : [],
  );
  if (scores.length === 0) {
    return {
      available: false,
      score: 0,
      label: "证据不足",
      evidenceCount: 0,
    };
  }
  const score = clamp(
    Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length),
  );
  return {
    available: true,
    score,
    label:
      scores.length === 1
        ? `${riskLabel(score)}（单源）`
        : riskLabel(score),
    evidenceCount: scores.length,
  };
}

function compositeConfidence(
  snapshots: SourceSnapshot[],
  attemptedSourceCount: number,
) {
  if (snapshots.length === 0) return 20;
  const coverage = snapshots.length / Math.max(1, attemptedSourceCount);
  let score = 35 + coverage * 30 + Math.min(5, snapshots.length) * 4;
  const groups = [
    snapshots.map((snapshot) => snapshot.asn).filter(Boolean),
    snapshots.map((snapshot) => snapshot.countryCode).filter(Boolean),
    snapshots
      .map((snapshot) => snapshot.networkClass)
      .filter((value) => value !== "unknown"),
  ];
  for (const values of groups) {
    const ratio = agreement(values);
    if (ratio === null) continue;
    if (ratio >= 0.75) score += 6;
    else if (ratio <= 0.5) score -= 7;
  }
  const providerConfidences = snapshots.flatMap((snapshot) =>
    snapshot.confidenceScore === null ? [] : [snapshot.confidenceScore],
  );
  if (providerConfidences.length > 0) {
    const average =
      providerConfidences.reduce((sum, value) => sum + value, 0) /
      providerConfidences.length;
    score += (average - 50) * 0.1;
  }
  return clamp(Math.round(score));
}

function nativeAssessment(
  snapshots: SourceSnapshot[],
  flags: RiskFlags,
) {
  let score = 50;

  const countryCode = consensus(
    snapshots.map((snapshot) => snapshot.countryCode),
  );
  const registrationCountries = snapshots
    .map((snapshot) => snapshot.asnCountryCode)
    .filter(Boolean);
  if (countryCode && registrationCountries.length > 0) {
    if (registrationCountries.some((value) => value === countryCode)) {
      score += 28;
    } else {
      score -= 32;
    }
  }
  const locationAgreement = agreement(
    snapshots.map((snapshot) => snapshot.countryCode).filter(Boolean),
  );
  if (locationAgreement !== null) {
    if (locationAgreement >= 0.75) score += 10;
    else if (locationAgreement <= 0.5) score -= 14;
  }
  if (flags.isTor) score -= 12;
  else if (flags.isProxy || flags.isVpn) score -= 6;
  score = clamp(Math.round(score));
  return {
    score,
    label:
      score >= 70
        ? "原生 IP（推定）"
        : score >= 45
          ? "原生属性待核实（推定）"
          : "广播/跨区 IP（推定）",
  };
}

function sharedEstimate(snapshots: SourceSnapshot[]) {
  const addressEstimates = snapshots.flatMap((snapshot) =>
    snapshot.sharedAddressEstimate === null
      ? []
      : [snapshot.sharedAddressEstimate],
  );
  const hasSharedSignal = snapshots.some(
    (snapshot) => snapshot.sharedSignal === true,
  );
  const hasUnsharedSignal = snapshots.some(
    (snapshot) => snapshot.sharedSignal === false,
  );
  if (hasSharedSignal && hasUnsharedSignal) {
    return "来源判断有分歧；存在共享信号，无法可靠估算人数";
  }
  if (addressEstimates.length > 0) {
    const estimate = Math.max(...addressEstimates);
    if (estimate <= 1) return "低共享：约 1 台设备量级（非人数）";
    if (estimate <= 10) return "低共享：1–10 台设备量级（非人数）";
    if (estimate <= 100) return "中度共享：10–100 台设备量级（非人数）";
    if (estimate <= 1000) {
      return "高度共享：100–1,000 台设备量级（非人数）";
    }
    return "大规模共享：1,000 台以上设备量级（非人数）";
  }
  if (hasSharedSignal) return "检测到共享连接；数据源未提供可靠人数";
  if (hasUnsharedSignal) return "未发现明显共享信号（不代表独享）";
  return "暂无可靠共享估算";
}

function googleAssessment(
  risk: number,
  flags: RiskFlags,
  snapshots: SourceSnapshot[],
  shared: string,
  riskAvailable: boolean,
) {
  let contextPenalty = 0;
  const reasons = [
    "这是本应用依据公开 IP 情报生成的参考估算，并非 Google 官方评分。",
  ];
  if (flags.isTor) {
    contextPenalty += 15;
    reasons.push("检测到 Tor 出口，登录或访问更可能触发额外验证。");
  }
  if (flags.isProxy) {
    contextPenalty += 9;
    reasons.push("检测到代理出口，平台可能要求补充验证。");
  }
  if (flags.isVpn) {
    contextPenalty += 7;
    reasons.push("检测到 VPN 信号，风险会受节点历史和设备环境影响。");
  }
  if (flags.isDatacenter) {
    contextPenalty += 8;
    reasons.push("检测到机房/托管属性，与普通家庭网络特征不同。");
  }
  if (flags.isAbuser) {
    contextPenalty += 12;
    reasons.push("至少一个来源返回滥用或受控网络信号。");
  }
  if (snapshots.some((snapshot) => snapshot.dynamicSignal === true)) {
    contextPenalty += 5;
    reasons.push("检测到动态连接，短时间频繁更换出口可能增加验证概率。");
  }
  if (shared.includes("共享") && !shared.startsWith("低共享")) {
    contextPenalty += 4;
    reasons.push("存在共享连接信号，其他用户的行为可能影响 IP 信誉。");
  }
  if (!riskAvailable) {
    reasons.push(
      "风险数据源暂未返回有效证据，因此当前无法判断 Google 使用风险。",
    );
  } else if (
    !flags.isTor &&
    !flags.isProxy &&
    !flags.isVpn &&
    !flags.isDatacenter &&
    !flags.isAbuser
  ) {
    reasons.push("当前数据源未发现常见匿名、机房或滥用标记。");
  }
  reasons.push(
    "Google 的实际判断还会考虑账号历史、设备、Cookie、行为和登录地点，本报告无法覆盖这些因素。",
  );
  const score = clamp(Math.round(risk * 0.72 + contextPenalty));
  return {
    score,
    label:
      score >= 75
        ? "高参考风险（非官方）"
        : score >= 50
          ? "较高参考风险（非官方）"
          : score >= 25
            ? "中等参考风险（非官方）"
            : "较低参考风险（非官方）",
    reasons,
  };
}

function scenarioAssessments(
  risk: number,
  flags: RiskFlags,
  shared: string,
  riskAvailable: boolean,
  google: ReturnType<typeof googleAssessment>,
): IpScenarioAssessment[] {
  const sharedPenalty =
    shared.includes("共享") && !shared.startsWith("低共享") ? 7 : 0;
  const common =
    (flags.isTor ? 22 : 0) +
    (flags.isProxy ? 12 : 0) +
    (flags.isVpn ? 8 : 0) +
    (flags.isAbuser ? 20 : 0) +
    sharedPenalty;
  const build = (
    id: IpScenarioAssessment["id"],
    name: string,
    score: number,
    reason: string,
  ): IpScenarioAssessment => {
    if (!riskAvailable) {
      return {
        id,
        name,
        score: null,
        riskLevel: "证据不足",
        suitability: "暂不可判断",
        reason: "风险数据源不足，暂不做肯定结论。",
      };
    }
    const normalized = clamp(Math.round(score));
    return {
      id,
      name,
      score: normalized,
      riskLevel: riskLabel(normalized),
      suitability:
        normalized >= 67
          ? "不建议作为长期账号出口"
          : normalized >= 34
            ? "可试用，建议固定设备与地区"
            : "较适合，仍需保持环境稳定",
      reason,
    };
  };
  return [
    build(
      "google",
      "Google / Gmail",
      google.score,
      "参考 IP 信誉、匿名网络、机房属性与共享信号；不是 Google 官方结论。",
    ),
    build(
      "ai",
      "AI 服务（ChatGPT / Claude / Gemini）",
      risk * 0.72 + common + (flags.isDatacenter ? 7 : 0),
      "AI 服务通常还会结合账号地区、付款方式、设备与登录轨迹。",
    ),
    build(
      "social",
      "TikTok / 社交媒体",
      risk * 0.78 + common + (flags.isMobile ? -4 : 0),
      "频繁更换地区、设备或出口会比单次 IP 分数更容易触发验证。",
    ),
    build(
      "commerce",
      "跨境电商 / 支付",
      risk * 0.82 + common + (flags.isDatacenter ? 16 : 0),
      "支付和商户风控通常对机房、代理、共享出口与资料地区一致性更敏感。",
    ),
    build(
      "streaming",
      "流媒体 / 地区解锁",
      risk * 0.58 +
        (flags.isDatacenter ? 14 : 0) +
        (flags.isProxy ? 10 : 0) +
        (flags.isVpn ? 8 : 0),
      "能否播放还取决于平台版权地区与其自有代理库，本报告只评估网络侧风险。",
    ),
  ];
}

type CSegmentSample = {
  ip: string;
  asn: string;
  company: string;
  countryCode: string;
  networkClass: NetworkClass;
  isDatacenter: boolean;
  isProxy: boolean;
  isVpn: boolean;
  isTor: boolean;
  isAbuser: boolean;
};

function ipv4Octets(ip: string) {
  const parts = ip.split(".");
  if (
    parts.length !== 4 ||
    !parts.every(
      (part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255,
    )
  ) {
    return null;
  }
  return parts.map(Number);
}

function cSegmentAddresses(ip: string) {
  const parts = ipv4Octets(ip);
  if (!parts) return null;
  const base = `${parts[0]}.${parts[1]}.${parts[2]}`;
  const octets = [1, 32, 64, 96, 128, 160, 192, 224, 254, parts[3]];
  return {
    cidr: `${base}.0/24`,
    addresses: [...new Set(octets.map((last) => `${base}.${last}`))],
  };
}

function dominant(values: string[]) {
  const counts = new Map<string, { value: string; count: number }>();
  for (const value of values.map((entry) => safeText(entry)).filter(Boolean)) {
    const key = value.toLocaleLowerCase();
    const current = counts.get(key);
    if (current) current.count += 1;
    else counts.set(key, { value, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0] ?? null;
}

async function fetchCSegmentSample(ip: string): Promise<CSegmentSample> {
  const url = new URL("https://api.ipapi.is");
  url.searchParams.set("q", ip);
  const apiKey = safeText(process.env.IPAPI_IS_KEY);
  if (apiKey) url.searchParams.set("key", apiKey);
  const body = await fetchJson(url, {}, 21_600);
  if (body.error) throw new Error(safeText(body.error, "查询失败"));
  const asn = asRecord(body.asn);
  const company = asRecord(body.company);
  const location = asRecord(body.location);
  return {
    ip,
    asn: normalizeAsn(asn.asn),
    company: safeText(company.name),
    countryCode: normalizeCountryCode(location.country_code),
    networkClass: classifyNetwork(safeText(company.type) || safeText(asn.type)),
    isDatacenter: body.is_datacenter === true,
    isProxy: body.is_proxy === true,
    isVpn: body.is_vpn === true,
    isTor: body.is_tor === true,
    isAbuser: body.is_abuser === true,
  };
}

async function cSegmentPortrait(ip: string): Promise<IpCSegmentPortrait> {
  const segment = cSegmentAddresses(ip);
  const checkedAt = new Date().toISOString();
  if (!segment) {
    return {
      status: "unavailable",
      cidr: "IPv6 暂不做 /24 抽样",
      checkedAt,
      sampled: 0,
      validSamples: 0,
      dominantAsn: "",
      dominantCompany: "",
      sameAsnPercent: null,
      sameCompanyPercent: null,
      sameCountryPercent: null,
      datacenterPercent: null,
      ispPercent: null,
      riskyNeighborPercent: null,
      proxyCount: 0,
      vpnCount: 0,
      torCount: 0,
      abuserCount: 0,
      riskScore: null,
      riskLabel: "暂不支持",
      confidenceScore: 0,
      summary: "IPv6 地址空间不适合套用 IPv4 C 段概念。",
      signals: [],
    };
  }

  const settled = await Promise.allSettled(
    segment.addresses.map((address) => fetchCSegmentSample(address)),
  );
  const samples = settled.flatMap((result) =>
    result.status === "fulfilled" ? [result.value] : [],
  );
  const sampled = segment.addresses.length;
  const validSamples = samples.length;
  if (validSamples < 3) {
    return {
      status: "unavailable",
      cidr: segment.cidr,
      checkedAt,
      sampled,
      validSamples,
      dominantAsn: "",
      dominantCompany: "",
      sameAsnPercent: null,
      sameCompanyPercent: null,
      sameCountryPercent: null,
      datacenterPercent: null,
      ispPercent: null,
      riskyNeighborPercent: null,
      proxyCount: 0,
      vpnCount: 0,
      torCount: 0,
      abuserCount: 0,
      riskScore: null,
      riskLabel: "证据不足",
      confidenceScore: clamp(Math.round((validSamples / sampled) * 45)),
      summary: "有效样本太少，本次不生成 C 段结论。",
      signals: ["不进行端口扫描", "失败不影响单 IP 报告"],
    };
  }

  const asn = dominant(samples.map((sample) => sample.asn));
  const company = dominant(samples.map((sample) => sample.company));
  const country = dominant(samples.map((sample) => sample.countryCode));
  const percent = (count: number) => Math.round((count / validSamples) * 100);
  const proxyCount = samples.filter((sample) => sample.isProxy).length;
  const vpnCount = samples.filter((sample) => sample.isVpn).length;
  const torCount = samples.filter((sample) => sample.isTor).length;
  const abuserCount = samples.filter((sample) => sample.isAbuser).length;
  const riskyCount = samples.filter(
    (sample) =>
      sample.isProxy || sample.isVpn || sample.isTor || sample.isAbuser,
  ).length;
  const datacenterCount = samples.filter((sample) => sample.isDatacenter).length;
  const ispCount = samples.filter(
    (sample) =>
      sample.networkClass === "isp" ||
      sample.networkClass === "residential" ||
      sample.networkClass === "mobile",
  ).length;
  const riskyNeighborPercent = percent(riskyCount);
  const homogeneityPenalty =
    asn && asn.count / validSamples < 0.75 ? 12 : 0;
  const riskScore = clamp(
    Math.round(
      riskyNeighborPercent * 0.82 +
        percent(datacenterCount) * 0.1 +
        homogeneityPenalty,
    ),
  );
  const coverage = validSamples / sampled;
  const confidenceScore = clamp(
    Math.round(45 + coverage * 35 + Math.min(validSamples, 10) * 2),
  );
  const signals = [
    riskyCount === 0 ? "样本未见代理/VPN/Tor/滥用标记" : `${riskyCount} 个风险样本`,
    `${datacenterCount} 个机房样本`,
    asn && asn.count === validSamples ? "样本 ASN 完全一致" : "样本 ASN 存在差异",
    "被动情报抽样，不扫描端口",
  ];
  return {
    status: validSamples === sampled ? "complete" : "partial",
    cidr: segment.cidr,
    checkedAt,
    sampled,
    validSamples,
    dominantAsn: asn?.value ?? "",
    dominantCompany: company?.value ?? "",
    sameAsnPercent: asn ? percent(asn.count) : null,
    sameCompanyPercent: company ? percent(company.count) : null,
    sameCountryPercent: country ? percent(country.count) : null,
    datacenterPercent: percent(datacenterCount),
    ispPercent: percent(ispCount),
    riskyNeighborPercent,
    proxyCount,
    vpnCount,
    torCount,
    abuserCount,
    riskScore,
    riskLabel: riskLabel(riskScore),
    confidenceScore,
    summary:
      riskyCount === 0
        ? `抽样 ${validSamples} 个地址，未发现常见匿名或滥用标记。`
        : `抽样 ${validSamples} 个地址，其中 ${riskyCount} 个带有代理、VPN、Tor 或滥用标记。`,
    signals,
  };
}

function skippedCSegmentPortrait(ip: string): IpCSegmentPortrait {
  const parts = ipv4Octets(ip);
  return {
    status: "unavailable",
    cidr: parts ? `${parts[0]}.${parts[1]}.${parts[2]}.0/24` : "IPv6",
    checkedAt: new Date().toISOString(),
    sampled: 0,
    validSamples: 0,
    dominantAsn: "",
    dominantCompany: "",
    sameAsnPercent: null,
    sameCompanyPercent: null,
    sameCountryPercent: null,
    datacenterPercent: null,
    ispPercent: null,
    riskyNeighborPercent: null,
    proxyCount: 0,
    vpnCount: 0,
    torCount: 0,
    abuserCount: 0,
    riskScore: null,
    riskLabel: "省流批量模式",
    confidenceScore: 0,
    summary: "十国出口体检只检查单个出口，不额外抽样 C 段。",
    signals: ["不扫描端口", "不消耗住宅代理流量查询邻居地址"],
  };
}

function sourceReport(snapshot: SourceSnapshot): IpSourceReport {
  return {
    sourceId: snapshot.sourceId,
    sourceName: snapshot.sourceName,
    status: "success",
    checkedAt: snapshot.checkedAt,
    riskScore: snapshot.riskScore,
    riskLabel: snapshot.riskLabel,
    confidenceScore: snapshot.confidenceScore,
    summary: snapshot.summary,
    details: snapshot.details,
  };
}

function failedSourceReport(task: SourceTask, reason: unknown): IpSourceReport {
  const message =
    reason instanceof Error ? safeText(reason.message) : "暂时无法查询";
  return {
    sourceId: task.sourceId,
    sourceName: task.sourceName,
    status: "failed",
    checkedAt: new Date().toISOString(),
    riskScore: null,
    riskLabel: "未完成",
    confidenceScore: null,
    summary: `${message || "暂时无法查询"}；不影响综合报告中的其他证据`,
    details: [],
  };
}

export async function lookupIpIntelligence(
  ip: string,
  fallback: Fallback = {},
  options: IpLookupOptions = {},
): Promise<IpIntelligence> {
  const lightProfile = options.profile === "light";
  const tasks: SourceTask[] = [
    {
      sourceId: "ipapi",
      sourceName: "ipapi.is",
      task: fetchIpapi(ip),
    },
    {
      sourceId: "proxycheck",
      sourceName: "proxycheck.io v3",
      task: fetchProxycheck(ip),
    },
  ];
  if (!lightProfile) {
    tasks.splice(1, 0, {
      sourceId: "ipwhois",
      sourceName: "IPWhois",
      task: fetchIpwhois(ip),
    });
  }

  const ipqsKey = lightProfile ? "" : safeText(process.env.IPQS_API_KEY);
  if (ipqsKey) {
    tasks.push({
      sourceId: "ipqs",
      sourceName: "IPQualityScore",
      task: fetchIpqs(ip, ipqsKey),
    });
  }
  const abuseIpdbKey = lightProfile
    ? ""
    : safeText(process.env.ABUSEIPDB_API_KEY);
  if (abuseIpdbKey) {
    tasks.push({
      sourceId: "abuseipdb",
      sourceName: "AbuseIPDB",
      task: fetchAbuseIpdb(ip, abuseIpdbKey),
    });
  }
  const ipinfoToken = lightProfile ? "" : safeText(process.env.IPINFO_TOKEN);
  if (ipinfoToken) {
    tasks.push({
      sourceId: "ipinfo",
      sourceName: "IPinfo Lite",
      task: fetchIpinfo(ip, ipinfoToken),
    });
  }
  const virusTotalKey = lightProfile
    ? ""
    : safeText(process.env.VIRUSTOTAL_API_KEY);
  if (virusTotalKey) {
    tasks.push({
      sourceId: "virustotal",
      sourceName: "VirusTotal",
      task: fetchVirusTotal(ip, virusTotalKey),
    });
  }

  const [settled, cSegment] = await Promise.all([
    Promise.allSettled(tasks.map((entry) => entry.task)),
    lightProfile
      ? Promise.resolve(skippedCSegmentPortrait(ip))
      : cSegmentPortrait(ip),
  ]);
  const snapshots: SourceSnapshot[] = [];
  const reports: IpSourceReport[] = [];
  settled.forEach((result, index) => {
    const task = tasks[index];
    if (!task) return;
    if (result.status === "fulfilled") {
      snapshots.push(result.value);
      reports.push(sourceReport(result.value));
    } else {
      reports.push(failedSourceReport(task, result.reason));
    }
  });

  const flags = mergeFlags(snapshots);
  const classes = snapshots
    .map((snapshot) => snapshot.networkClass)
    .filter((value) => value !== "unknown");
  const ipType = networkType(flags, classes);
  const risk = compositeRisk(snapshots, flags);
  const fraud = fraudAssessment(snapshots);
  const aggregateRisk = risk.score;
  const purityScore = 100 - aggregateRisk;
  const baseConfidenceScore = compositeConfidence(snapshots, tasks.length);
  const confidenceScore = !risk.available
    ? Math.min(baseConfidenceScore, 30)
    : risk.evidenceCount === 1
      ? Math.min(baseConfidenceScore, 58)
      : baseConfidenceScore;
  const native = nativeAssessment(snapshots, flags);
  const sharing = sharedEstimate(snapshots);
  const google = googleAssessment(
    aggregateRisk,
    flags,
    snapshots,
    sharing,
    risk.available,
  );
  const asnOwner = consensus(
    snapshots.map((snapshot) => snapshot.asnOwner),
    fallback.organization,
  );
  const company = consensus(
    snapshots.map((snapshot) => snapshot.company),
    asnOwner,
  );
  const country = consensus(
    snapshots.map((snapshot) => snapshot.country),
    fallback.country,
  );
  const countryCode = normalizeCountryCode(
    consensus(
      snapshots.map((snapshot) => snapshot.countryCode),
      fallback.countryCode,
    ),
  );
  const region = consensus(
    snapshots.map((snapshot) => snapshot.region),
    fallback.region,
  );
  const city = consensus(
    snapshots.map((snapshot) => snapshot.city),
    fallback.city,
  );
  const timezone = consensus(
    snapshots.map((snapshot) => snapshot.timezone),
    fallback.timezone,
  );
  const asn = normalizeAsn(
    consensus(
      snapshots.map((snapshot) => snapshot.asn),
      fallback.asn,
    ),
  );
  const companyDomain = consensus(
    snapshots.map((snapshot) => snapshot.companyDomain),
  );
  const asnDomain = consensus(
    snapshots.map((snapshot) => snapshot.asnDomain),
  );
  const networkCidr = consensus(
    snapshots.map((snapshot) => snapshot.networkCidr),
  );
  const netname = consensus(snapshots.map((snapshot) => snapshot.netname));
  const latitude = consensus(
    snapshots.map((snapshot) => snapshot.latitude),
  );
  const longitude = consensus(
    snapshots.map((snapshot) => snapshot.longitude),
  );
  const rir = consensus(snapshots.map((snapshot) => snapshot.rir));
  const asnCountryCode = normalizeCountryCode(
    consensus(snapshots.map((snapshot) => snapshot.asnCountryCode)),
  );
  const networkRange = consensus(
    snapshots.map((snapshot) => snapshot.networkRange),
  );
  const locationAccuracy = consensus(
    snapshots.map((snapshot) => snapshot.locationAccuracy),
  );
  const abuseEmail = consensus(
    snapshots.map((snapshot) => snapshot.abuseEmail),
  );
  const locationZh = chineseLocation(countryCode, country, region, city);
  const ownerCompany = ownerCompanyAssessment(
    asnOwner,
    company,
    asnDomain,
    companyDomain,
  );
  const scenarios = scenarioAssessments(
    aggregateRisk,
    flags,
    sharing,
    risk.available,
    google,
  );
  const checkedAt = new Date().toISOString();
  const riskSignals = [
    flags.isProxy && "检测到代理信号",
    flags.isVpn && "检测到 VPN 信号",
    flags.isTor && "检测到 Tor 出口",
    flags.isAbuser && "检测到滥用/受控信号",
    flags.isDatacenter && "属于机房/托管网络",
    flags.isMobile && "属于移动网络",
  ].filter((value): value is string => Boolean(value));
  const generatedReports: IpGeneratedReport[] = [
    {
      id: "identity",
      title: "IP 身份画像",
      eyebrow: "中文位置 · ASN · 企业关系",
      status: snapshots.length > 0 ? "success" : "partial",
      checkedAt,
      score: native.score,
      scoreLabel: native.label,
      confidenceScore,
      summary: ownerCompany.label,
      details: makeDetails([
        ["IP 地址", ip],
        ["IP 位置", locationZh],
        ["ASN", asn],
        ["ASN 所有者", asnOwner],
        ["企业", company],
        ["所有者 / 企业关系", ownerCompany.label],
        ["ASN 域名", asnDomain],
        ["企业域名", companyDomain],
        ["IP 类型", ipType],
        ["原生属性", native.label],
        ["网络 CIDR", networkCidr],
        ["企业管理网段", networkRange],
        ["NetName", netname],
        ["RIR", rir],
        ["ASN 注册国家", asnCountryCode],
        ["经度", longitude],
        ["纬度", latitude],
        ["定位可信度", locationAccuracy],
        ["时区", timezone],
      ]),
      signals: [
        ownerCompany.label,
        `${ipType} · ${native.label}`,
      ],
      note: "原生属性依据注册国家、实际位置与多源一致性推定，不代表运营商官方承诺。",
    },
    {
      id: "risk",
      title: "信誉与欺诈风险",
      eyebrow: "三档风控 · 可解释证据",
      status: risk.available ? "success" : "partial",
      checkedAt,
      score: risk.available ? aggregateRisk : null,
      scoreLabel: risk.available ? riskLabel(aggregateRisk) : "证据不足",
      confidenceScore,
      summary:
        riskSignals.length > 0
          ? riskSignals.join("；")
          : risk.available
            ? "当前来源未发现常见代理、VPN、Tor 或滥用标记。"
            : "风险来源不足，本次不做肯定结论。",
      details: makeDetails([
        ["综合风控值", risk.available ? aggregateRisk : ""],
        ["风控档位", risk.available ? riskLabel(aggregateRisk) : "证据不足"],
        ["欺诈值", fraud.available ? fraud.score : "暂无"],
        ["欺诈档位", fraud.available ? fraud.label : "证据不足"],
        ["风险证据来源", risk.evidenceCount],
        ["欺诈值来源", fraud.evidenceCount],
        ["纯净度", risk.available ? purityScore : ""],
        ["代理", booleanLabel(flags.isProxy)],
        ["VPN", booleanLabel(flags.isVpn)],
        ["Tor", booleanLabel(flags.isTor)],
        ["机房 / 托管", booleanLabel(flags.isDatacenter)],
        ["滥用记录", booleanLabel(flags.isAbuser)],
        ["共享情况", sharing],
        ["滥用联系邮箱", abuseEmail],
      ]),
      signals:
        riskSignals.length > 0
          ? riskSignals
          : ["未发现常见高风险标记"],
      note: "欺诈值只合并可比的反欺诈来源；滥用举报、机房属性和多引擎命中不会冒充同一种分数。",
    },
    {
      id: "c-segment",
      title: "C 段画像",
      eyebrow: "IPv4 /24 被动信誉抽样",
      status:
        cSegment.status === "complete"
          ? "success"
          : cSegment.status === "partial"
            ? "partial"
            : "unavailable",
      checkedAt: cSegment.checkedAt,
      score: cSegment.riskScore,
      scoreLabel: cSegment.riskLabel,
      confidenceScore: cSegment.confidenceScore,
      summary: cSegment.summary,
      details: makeDetails([
        ["C 段", cSegment.cidr],
        ["有效样本", `${cSegment.validSamples} / ${cSegment.sampled}`],
        ["主导 ASN", cSegment.dominantAsn],
        ["主导企业", cSegment.dominantCompany],
        ["ASN 一致率", cSegment.sameAsnPercent === null ? "" : `${cSegment.sameAsnPercent}%`],
        ["企业一致率", cSegment.sameCompanyPercent === null ? "" : `${cSegment.sameCompanyPercent}%`],
        ["国家一致率", cSegment.sameCountryPercent === null ? "" : `${cSegment.sameCountryPercent}%`],
        ["风险邻居占比", cSegment.riskyNeighborPercent === null ? "" : `${cSegment.riskyNeighborPercent}%`],
        ["机房样本占比", cSegment.datacenterPercent === null ? "" : `${cSegment.datacenterPercent}%`],
        ["ISP / 住宅样本占比", cSegment.ispPercent === null ? "" : `${cSegment.ispPercent}%`],
        ["代理样本", cSegment.proxyCount],
        ["VPN 样本", cSegment.vpnCount],
        ["Tor 样本", cSegment.torCount],
        ["滥用样本", cSegment.abuserCount],
      ]),
      signals: cSegment.signals,
      note: "只查询被动情报数据库，不连接邻居 IP，不扫描端口；抽样结果不代表该 /24 的全部 256 个地址。",
    },
    {
      id: "scenarios",
      title: "使用场景建议",
      eyebrow: "需要代理的常见场景",
      status: risk.available ? "success" : "partial",
      checkedAt,
      score: google.score,
      scoreLabel: risk.available ? google.label : "证据不足",
      confidenceScore,
      summary: "场景分数只评估网络出口，不覆盖账号、设备、Cookie、付款资料和操作行为。",
      details: scenarios.map((scenario) => ({
        label: scenario.name,
        value:
          scenario.score === null
            ? scenario.suitability
            : `${scenario.riskLevel} ${scenario.score}/100 · ${scenario.suitability}`,
      })),
      signals: scenarios.map(
        (scenario) => `${scenario.name}：${scenario.riskLevel}`,
      ),
      note: "所有场景判断均为本应用的非官方参考；平台规则会变化，真实结果以实际登录和使用为准。",
    },
  ];

  return {
    ip,
    country,
    countryCode,
    region,
    city,
    timezone,
    asn,
    organization: asnOwner || company || safeText(fallback.organization),
    networkType: ipType,
    ...flags,
    purityScore,
    purityLabel: risk.available ? purityLabel(purityScore) : "证据不足",
    source: ["Cloudflare", ...snapshots.map((snapshot) => snapshot.sourceName)]
      .filter((value, index, values) => values.indexOf(value) === index)
      .join(" + "),
    checkedAt,
    asnOwner,
    company,
    companyDomain,
    networkCidr,
    netname,
    ipType,
    locationZh,
    latitude,
    longitude,
    rir,
    asnCountryCode,
    asnDomain,
    networkRange,
    locationAccuracy,
    abuseEmail,
    ownerCompanyRelation: ownerCompany.label,
    ownerCompanyMatch: ownerCompany.match,
    riskScore: aggregateRisk,
    riskLabel: risk.available
      ? risk.evidenceCount === 1
        ? `${riskLabel(aggregateRisk)}（单源参考）`
        : riskLabel(aggregateRisk)
      : "证据不足",
    riskAvailable: risk.available,
    riskEvidenceCount: risk.evidenceCount,
    fraudScore: fraud.score,
    fraudLabel: fraud.label,
    fraudAvailable: fraud.available,
    fraudEvidenceCount: fraud.evidenceCount,
    confidenceScore,
    nativeLikelihood: native.score,
    nativeLabel: native.label,
    sharedEstimate: sharing,
    googleRiskScore: google.score,
    googleRiskLabel: risk.available
      ? google.label
      : "暂不可判断（非官方）",
    googleRiskAvailable: risk.available,
    googleReasons: google.reasons,
    scenarioAssessments: scenarios,
    cSegment,
    generatedReports,
    sourceReports: reports,
  };
}

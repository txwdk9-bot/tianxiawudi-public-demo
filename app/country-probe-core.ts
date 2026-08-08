import type { IpIntelligence } from "./ip-intelligence";

export const COUNTRY_PROBE_MAX_COUNTRIES = 10;
export const COUNTRY_PROBE_MAX_ATTEMPTS = 2;
export const COUNTRY_PROBE_MAX_CONCURRENCY = 2;
export const COUNTRY_PROBE_DEFAULT_CONCURRENCY = 1;
export const COUNTRY_PROBE_MAX_RESPONSE_BYTES = 8 * 1024;
export const COUNTRY_PROBE_DEFAULT_BUDGET_BYTES = 512 * 1024;
export const COUNTRY_PROBE_MAX_BUDGET_BYTES = 1024 * 1024;
export const COUNTRY_PROBE_MIN_BUDGET_BYTES = 32 * 1024;

export type CountryProbeConfig = {
  kind: "country-probe-config";
  version: 1;
  countries: string[];
  totalBudgetBytes: number;
  perCountryBudgetBytes: number;
  maxResponseBytes: number;
  maxAttempts: number;
  concurrency: number;
};

export type CountryProbeAgentInput = {
  countryCode: string;
  echo?: Record<string, unknown>;
  bytesUsed?: unknown;
  attempts?: unknown;
  error?: unknown;
};

export type CountryProbeResult = {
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

export type CountryProbeSummary = {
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

export type CountryProbeStoredResult = {
  kind: "country-probe-result";
  version: 1;
  countries: CountryProbeResult[];
  summary: CountryProbeSummary;
  budgetBytes: number;
  completedAt: string;
  budgetExceeded: boolean;
};

export class CountryProbeInputError extends Error {}

function boundedInteger(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(parsed)));
}

function safeText(value: unknown, maximum = 180) {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

export function normalizeCountryCodes(value: unknown) {
  if (!Array.isArray(value)) {
    throw new CountryProbeInputError("请选择需要检测的国家");
  }
  const countries = [
    ...new Set(
      value.map((entry) => safeText(entry, 8).toUpperCase()).filter(Boolean),
    ),
  ];
  if (countries.length === 0) {
    throw new CountryProbeInputError("请至少选择一个国家");
  }
  if (countries.length > COUNTRY_PROBE_MAX_COUNTRIES) {
    throw new CountryProbeInputError("一次最多检测 10 个国家");
  }
  if (countries.some((country) => !/^[A-Z]{2}$/.test(country))) {
    throw new CountryProbeInputError("国家代码必须使用两位 ISO 代码");
  }
  return countries;
}

export function createCountryProbeConfig(
  countriesValue: unknown,
  options: { totalBudgetBytes?: unknown; concurrency?: unknown } = {},
): CountryProbeConfig {
  const countries = normalizeCountryCodes(countriesValue);
  const totalBudgetBytes = boundedInteger(
    options.totalBudgetBytes,
    COUNTRY_PROBE_DEFAULT_BUDGET_BYTES,
    COUNTRY_PROBE_MIN_BUDGET_BYTES,
    COUNTRY_PROBE_MAX_BUDGET_BYTES,
  );
  const concurrency = boundedInteger(
    options.concurrency,
    COUNTRY_PROBE_DEFAULT_CONCURRENCY,
    1,
    COUNTRY_PROBE_MAX_CONCURRENCY,
  );
  return {
    kind: "country-probe-config",
    version: 1,
    countries,
    totalBudgetBytes,
    perCountryBudgetBytes: Math.max(
      COUNTRY_PROBE_MAX_RESPONSE_BYTES * 2,
      Math.floor(totalBudgetBytes / countries.length),
    ),
    maxResponseBytes: COUNTRY_PROBE_MAX_RESPONSE_BYTES,
    maxAttempts: COUNTRY_PROBE_MAX_ATTEMPTS,
    concurrency,
  };
}

export function parseCountryProbeConfig(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const input = value as Partial<CountryProbeConfig>;
  if (input.kind !== "country-probe-config" || input.version !== 1) return null;
  try {
    return createCountryProbeConfig(input.countries, {
      totalBudgetBytes: input.totalBudgetBytes,
      concurrency: input.concurrency,
    });
  } catch {
    return null;
  }
}

export function parseCountryProbeStoredJson(value: string) {
  if (!value) return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

export function countryProbeSessionId(jobId: string, countryCode: string) {
  const nonce = jobId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(-20);
  const country = normalizeCountryCodes([countryCode])[0]?.toLowerCase() ?? "xx";
  return `tx${nonce}${country}`.slice(0, 32);
}

export function buildDataImpulseUsername(
  storedUsername: string,
  countryCode: string,
  sessionId: string,
) {
  const login = safeText(storedUsername, 300).split("__", 1)[0] ?? "";
  if (!login || /[\r\n:@]/.test(login)) {
    throw new CountryProbeInputError("DataImpulse 登录名格式不正确");
  }
  const country = normalizeCountryCodes([countryCode])[0]?.toLowerCase();
  const session = safeText(sessionId, 48)
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "");
  if (!country || !session) {
    throw new CountryProbeInputError("国家或粘性会话参数不正确");
  }
  return `${login}__cr.${country};sessid.${session}`;
}

export function sanitizeProbeError(value: unknown) {
  const text = safeText(value, 180)
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/https?:\/\/[^@\s]+@/gi, "https://")
    .replace(/\b(Basic|Bearer)\s+[a-z0-9._~+/=-]+/gi, "$1 [已隐藏]")
    .replace(
      /(password|passwd|proxy-user|authorization|token|secret)\s*[=:]\s*\S+/gi,
      "$1=[已隐藏]",
    );
  return text || "该国家出口检测失败";
}

export function boundedProbeBytes(value: unknown, maximum: number) {
  return boundedInteger(value, 0, 0, maximum);
}

export function boundedProbeAttempts(value: unknown) {
  return boundedInteger(value, 1, 1, COUNTRY_PROBE_MAX_ATTEMPTS);
}

function riskBucket(score: number | null) {
  if (score === null) return "unknown";
  if (score >= 67) return "high";
  if (score >= 34) return "medium";
  return "low";
}

export function projectCountryProbeResult(
  countryCode: string,
  intelligence: IpIntelligence,
  bytesUsed: number,
  attempts: number,
): CountryProbeResult {
  const actualCountry = safeText(intelligence.countryCode, 3).toUpperCase();
  return {
    countryCode,
    status: "success",
    targetMatched: actualCountry ? actualCountry === countryCode : null,
    ip: safeText(intelligence.ip, 64),
    location: safeText(intelligence.locationZh, 180),
    asn: safeText(intelligence.asn, 32),
    asnOwner: safeText(intelligence.asnOwner, 180),
    company: safeText(intelligence.company, 180),
    ownerCompanyMatch:
      intelligence.asnOwner && intelligence.company
        ? intelligence.ownerCompanyMatch
        : null,
    networkType: safeText(intelligence.networkType, 80),
    ipType: safeText(intelligence.ipType, 80),
    nativeLabel: safeText(intelligence.nativeLabel, 80),
    riskScore: intelligence.riskAvailable ? intelligence.riskScore : null,
    riskLabel: intelligence.riskAvailable
      ? safeText(intelligence.riskLabel, 80)
      : "证据不足",
    purityScore: intelligence.riskAvailable
      ? intelligence.purityScore
      : null,
    purityLabel: intelligence.riskAvailable
      ? safeText(intelligence.purityLabel, 80)
      : "证据不足",
    confidenceScore: intelligence.confidenceScore,
    bytesUsed,
    attempts,
    checkedAt: intelligence.checkedAt,
    error: "",
  };
}

export function failedCountryProbeResult(
  countryCode: string,
  bytesUsed: number,
  attempts: number,
  error: unknown,
): CountryProbeResult {
  return {
    countryCode,
    status: "failed",
    targetMatched: null,
    ip: "",
    location: "",
    asn: "",
    asnOwner: "",
    company: "",
    ownerCompanyMatch: null,
    networkType: "",
    ipType: "",
    nativeLabel: "",
    riskScore: null,
    riskLabel: "未完成",
    purityScore: null,
    purityLabel: "未完成",
    confidenceScore: null,
    bytesUsed,
    attempts,
    checkedAt: new Date().toISOString(),
    error: sanitizeProbeError(error),
  };
}

export function summarizeCountryProbe(
  countries: CountryProbeResult[],
): CountryProbeSummary {
  const successful = countries.filter((entry) => entry.status === "success");
  const failed = countries.length - successful.length;
  const targetMatched = successful.filter(
    (entry) => entry.targetMatched === true,
  ).length;
  const targetMismatch = successful.filter(
    (entry) => entry.targetMatched === false,
  ).length;
  const lowRisk = successful.filter(
    (entry) => riskBucket(entry.riskScore) === "low",
  ).length;
  const mediumRisk = successful.filter(
    (entry) => riskBucket(entry.riskScore) === "medium",
  ).length;
  const highRisk = successful.filter(
    (entry) => riskBucket(entry.riskScore) === "high",
  ).length;
  const bestCountries = [...successful]
    .filter((entry) => entry.riskScore !== null)
    .sort(
      (left, right) =>
        (left.riskScore ?? 101) - (right.riskScore ?? 101) ||
        (right.confidenceScore ?? 0) - (left.confidenceScore ?? 0),
    )
    .slice(0, 3)
    .map((entry) => entry.countryCode);
  const totalBytesUsed = countries.reduce(
    (sum, entry) => sum + entry.bytesUsed,
    0,
  );
  const headline =
    successful.length === 0
      ? `本次 ${countries.length} 个国家均未完成检测，请稍后重试。`
      : `本次检测 ${countries.length} 个国家，成功 ${successful.length} 个，低风险 ${lowRisk} 个，中风险 ${mediumRisk} 个，高风险 ${highRisk} 个，地区不匹配 ${targetMismatch} 个。`;
  return {
    requested: countries.length,
    succeeded: successful.length,
    failed,
    targetMatched,
    targetMismatch,
    lowRisk,
    mediumRisk,
    highRisk,
    totalBytesUsed,
    bestCountries,
    headline,
  };
}

export async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  task: (value: T, index: number) => Promise<R>,
) {
  const results = new Array<R>(values.length);
  let cursor = 0;
  const workers = Array.from(
    {
      length: Math.min(
        Math.max(1, Math.floor(concurrency)),
        Math.max(1, values.length),
      ),
    },
    async () => {
      while (cursor < values.length) {
        const index = cursor;
        cursor += 1;
        results[index] = await task(values[index] as T, index);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

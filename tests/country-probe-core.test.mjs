import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  COUNTRY_PROBE_DEFAULT_BUDGET_BYTES,
  COUNTRY_PROBE_MAX_ATTEMPTS,
  COUNTRY_PROBE_MAX_BUDGET_BYTES,
  COUNTRY_PROBE_MAX_COUNTRIES,
  COUNTRY_PROBE_MAX_RESPONSE_BYTES,
  COUNTRY_PROBE_MIN_BUDGET_BYTES,
  CountryProbeInputError,
  boundedProbeAttempts,
  boundedProbeBytes,
  buildDataImpulseUsername,
  countryProbeSessionId,
  createCountryProbeConfig,
  failedCountryProbeResult,
  mapWithConcurrency,
  normalizeCountryCodes,
  sanitizeProbeError,
  summarizeCountryProbe,
} from "../app/country-probe-core.ts";

const root = new URL("../", import.meta.url);

function successfulResult({
  countryCode,
  riskScore,
  confidenceScore = 80,
  targetMatched = true,
  bytesUsed = 1024,
}) {
  return {
    countryCode,
    status: "success",
    targetMatched,
    ip: `198.51.100.${countryCode.charCodeAt(0) % 200}`,
    location: "测试位置",
    asn: "AS64500",
    asnOwner: "Example Network",
    company: "Example Network",
    ownerCompanyMatch: true,
    networkType: "住宅",
    ipType: "原生 IP",
    nativeLabel: "原生",
    riskScore,
    riskLabel: riskScore >= 67 ? "高" : riskScore >= 34 ? "中" : "低",
    purityScore: riskScore === null ? null : 100 - riskScore,
    purityLabel: riskScore === null ? "证据不足" : "测试",
    confidenceScore,
    bytesUsed,
    attempts: 1,
    checkedAt: "2026-07-29T00:00:00.000Z",
    error: "",
  };
}

test("country selection de-duplicates, normalizes and enforces the ten-country ceiling", () => {
  assert.deepEqual(normalizeCountryCodes(["us", "US", " jp ", "de"]), [
    "US",
    "JP",
    "DE",
  ]);
  assert.equal(COUNTRY_PROBE_MAX_COUNTRIES, 10);
  assert.equal(
    normalizeCountryCodes([
      "US",
      "GB",
      "CA",
      "DE",
      "FR",
      "NL",
      "JP",
      "SG",
      "AU",
      "BR",
    ]).length,
    10,
  );
  assert.throws(
    () =>
      normalizeCountryCodes([
        "US",
        "GB",
        "CA",
        "DE",
        "FR",
        "NL",
        "JP",
        "SG",
        "AU",
        "BR",
        "NZ",
      ]),
    (error) =>
      error instanceof CountryProbeInputError &&
      /最多检测 10 个国家/.test(error.message),
  );
  assert.throws(() => normalizeCountryCodes([]), CountryProbeInputError);
  assert.throws(() => normalizeCountryCodes(["USA"]), CountryProbeInputError);
  assert.throws(() => normalizeCountryCodes(["U1"]), CountryProbeInputError);
});

test("DataImpulse username construction replaces stale routing and never carries delimiters", () => {
  assert.equal(
    buildDataImpulseUsername(
      "account-base__cr.au;sessid.old-session",
      "US",
      "Run 01/危险",
    ),
    "account-base__cr.us;sessid.run01",
  );
  assert.equal(
    buildDataImpulseUsername("account-base", "jP", "sticky_01-safe"),
    "account-base__cr.jp;sessid.sticky_01-safe",
  );
  assert.throws(
    () => buildDataImpulseUsername("user:password", "US", "session"),
    /登录名格式不正确/,
  );
  assert.throws(
    () => buildDataImpulseUsername("user\ninjected", "US", "session"),
    /登录名格式不正确/,
  );
  assert.throws(
    () => buildDataImpulseUsername("user", "US", "!!!"),
    /参数不正确/,
  );
});

test("session ids are deterministic, country-scoped and safe for provider usernames", () => {
  const first = countryProbeSessionId(
    "country_01234567-89ab-cdef-0123-456789abcdef",
    "US",
  );
  const repeated = countryProbeSessionId(
    "country_01234567-89ab-cdef-0123-456789abcdef",
    "US",
  );
  const otherCountry = countryProbeSessionId(
    "country_01234567-89ab-cdef-0123-456789abcdef",
    "JP",
  );

  assert.equal(first, repeated);
  assert.notEqual(first, otherCountry);
  assert.match(first, /^[a-z0-9]{1,32}$/);
  assert.ok(first.endsWith("us"));
});

test("probe configuration clamps total traffic and concurrency without removing response caps", () => {
  const defaults = createCountryProbeConfig(["US", "JP"]);
  assert.equal(defaults.totalBudgetBytes, COUNTRY_PROBE_DEFAULT_BUDGET_BYTES);
  assert.equal(defaults.concurrency, 1);
  assert.equal(defaults.maxAttempts, COUNTRY_PROBE_MAX_ATTEMPTS);
  assert.equal(defaults.maxResponseBytes, COUNTRY_PROBE_MAX_RESPONSE_BYTES);
  assert.equal(
    defaults.perCountryBudgetBytes,
    Math.floor(COUNTRY_PROBE_DEFAULT_BUDGET_BYTES / 2),
  );

  const minimum = createCountryProbeConfig(["US"], {
    totalBudgetBytes: -1,
    concurrency: -99,
  });
  assert.equal(minimum.totalBudgetBytes, COUNTRY_PROBE_MIN_BUDGET_BYTES);
  assert.equal(minimum.concurrency, 1);

  const maximum = createCountryProbeConfig(["US", "JP"], {
    totalBudgetBytes: Number.MAX_SAFE_INTEGER,
    concurrency: 99,
  });
  assert.equal(maximum.totalBudgetBytes, COUNTRY_PROBE_MAX_BUDGET_BYTES);
  assert.equal(maximum.concurrency, 2);
  assert.equal(
    boundedProbeBytes(Number.MAX_SAFE_INTEGER, maximum.perCountryBudgetBytes),
    maximum.perCountryBudgetBytes,
  );
  assert.equal(boundedProbeBytes(-10, maximum.perCountryBudgetBytes), 0);
  assert.equal(boundedProbeAttempts(999), COUNTRY_PROBE_MAX_ATTEMPTS);
  assert.equal(boundedProbeAttempts(-10), 1);
});

test("probe errors redact credentials, authorization headers and control characters", () => {
  const sanitized = sanitizeProbeError(
    "https://demo:super-secret@example.test/x\nBearer abc.def== password=hunter2 token=xyz",
  );

  assert.doesNotMatch(sanitized, /super-secret|abc\.def|hunter2|token=xyz/);
  assert.match(sanitized, /https:\/\/example\.test\/x/);
  assert.match(sanitized, /Bearer \[已隐藏\]/);
  assert.match(sanitized, /password=\[已隐藏\]/);
  assert.match(sanitized, /token=\[已隐藏\]/);
  assert.ok(sanitized.length <= 180);

  const failed = failedCountryProbeResult(
    "US",
    512,
    2,
    "proxy-user=private password=private",
  );
  assert.equal(failed.status, "failed");
  assert.equal(failed.ip, "");
  assert.equal(failed.bytesUsed, 512);
  assert.doesNotMatch(failed.error, /private/);
});

test("summary counts risk tiers and mismatches, totals bytes, and ranks low-risk reports first", () => {
  const countries = [
    successfulResult({
      countryCode: "US",
      riskScore: 12,
      confidenceScore: 70,
      bytesUsed: 100,
    }),
    successfulResult({
      countryCode: "JP",
      riskScore: 12,
      confidenceScore: 95,
      bytesUsed: 200,
    }),
    successfulResult({
      countryCode: "DE",
      riskScore: 45,
      targetMatched: false,
      bytesUsed: 300,
    }),
    successfulResult({
      countryCode: "BR",
      riskScore: 87,
      bytesUsed: 400,
    }),
    successfulResult({
      countryCode: "GB",
      riskScore: null,
      bytesUsed: 500,
    }),
    failedCountryProbeResult("AU", 600, 2, "timeout token=hidden"),
  ];
  const summary = summarizeCountryProbe(countries);

  assert.deepEqual(
    {
      requested: summary.requested,
      succeeded: summary.succeeded,
      failed: summary.failed,
      targetMatched: summary.targetMatched,
      targetMismatch: summary.targetMismatch,
      lowRisk: summary.lowRisk,
      mediumRisk: summary.mediumRisk,
      highRisk: summary.highRisk,
      totalBytesUsed: summary.totalBytesUsed,
    },
    {
      requested: 6,
      succeeded: 5,
      failed: 1,
      targetMatched: 4,
      targetMismatch: 1,
      lowRisk: 2,
      mediumRisk: 1,
      highRisk: 1,
      totalBytesUsed: 2100,
    },
  );
  assert.deepEqual(summary.bestCountries, ["JP", "US", "DE"]);
  assert.match(summary.headline, /成功 5 个/);
  assert.match(summary.headline, /地区不匹配 1 个/);
  assert.doesNotMatch(JSON.stringify({ summary, countries }), /token=hidden/);
});

test("concurrency helper preserves result order and obeys its worker ceiling", async () => {
  let running = 0;
  let peak = 0;
  const values = Array.from({ length: 10 }, (_, index) => index);
  const results = await mapWithConcurrency(values, 2, async (value) => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, 2 + (value % 3)));
    running -= 1;
    return value * 2;
  });

  assert.equal(peak, 2);
  assert.deepEqual(
    results,
    values.map((value) => value * 2),
  );
});

test("agent contract enforces both total and per-country budgets without exposing credentials to browser APIs", async () => {
  const [agentRoute, browserRoute] = await Promise.all([
    readFile(new URL("app/api/country-probe-agent/route.ts", root), "utf8"),
    readFile(new URL("app/api/country-probe/route.ts", root), "utf8"),
  ]);

  assert.match(agentRoute, /rawTotal > config\.totalBudgetBytes/);
  assert.match(agentRoute, />\s*config\.perCountryBudgetBytes/);
  assert.match(
    agentRoute,
    /boundedProbeBytes\(\s*entry\.bytesUsed,\s*config\.perCountryBudgetBytes/,
  );
  assert.match(
    agentRoute,
    /bytesUsed: Math\.min\(summary\.totalBytesUsed, config\.totalBudgetBytes\)/,
  );
  assert.match(agentRoute, /decryptSecret\(profile\.usernameEncrypted\)/);
  assert.match(agentRoute, /decryptSecret\(profile\.passwordEncrypted\)/);
  assert.match(agentRoute, /只有持有 VPS 绑定密钥的服务器会收到代理凭据/);

  assert.doesNotMatch(browserRoute, /decryptSecret/);
  assert.doesNotMatch(browserRoute, /passwordEncrypted|usernameEncrypted/);
  assert.match(browserRoute, /sanitizeSensitiveText\(row\.error, 240\)/);
});

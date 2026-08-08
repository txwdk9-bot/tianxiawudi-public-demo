"use client";

type ReportDetail = {
  label: string;
  value: string;
};

export type IpSourceReport = {
  sourceId?: string;
  sourceName?: string;
  status: "success" | "failed" | "unavailable";
  checkedAt?: string;
  riskScore?: number | null;
  riskLabel?: string;
  confidenceScore?: number | null;
  summary?: string;
  details?: ReportDetail[];
  error?: string;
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
  details: ReportDetail[];
  signals: string[];
  note: string;
};

export type IpScenarioAssessment = {
  id: string;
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
  riskScore: number | null;
  riskLabel: string;
  confidenceScore: number;
  summary: string;
};

export type DetailedIpResult = {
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
  asnOwner?: string;
  company?: string;
  companyDomain?: string;
  networkCidr?: string;
  netname?: string;
  ipType?: string;
  locationZh?: string;
  ownerCompanyRelation?: string;
  ownerCompanyMatch?: boolean;
  riskScore?: number;
  riskLabel?: string;
  riskAvailable?: boolean;
  riskEvidenceCount?: number;
  fraudScore?: number;
  fraudLabel?: string;
  fraudAvailable?: boolean;
  fraudEvidenceCount?: number;
  confidenceScore?: number;
  nativeLikelihood?: number;
  nativeLabel?: string;
  sharedEstimate?: string;
  googleRiskScore?: number;
  googleRiskLabel?: string;
  googleRiskAvailable?: boolean;
  googleReasons?: string[];
  scenarioAssessments?: IpScenarioAssessment[];
  cSegment?: IpCSegmentPortrait;
  generatedReports?: IpGeneratedReport[];
  sourceReports?: IpSourceReport[];
};

function locationLabel(result: DetailedIpResult) {
  if (result.locationZh) return result.locationZh;
  return [result.country || result.countryCode, result.region, result.city]
    .filter(Boolean)
    .join(" · ");
}

function numberOrUnknown(value: number | null | undefined, suffix = "") {
  return typeof value === "number" && Number.isFinite(value)
    ? `${Math.round(value)}${suffix}`
    : "暂无";
}

function safeDate(value?: string) {
  if (!value) return "时间未知";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "时间未知"
    : date.toLocaleString("zh-CN");
}

function riskTier(value: number | null | undefined) {
  if (typeof value !== "number") return "unknown";
  if (value >= 67) return "high";
  if (value >= 34) return "medium";
  return "low";
}

function sourceTitle(report: IpSourceReport) {
  return report.sourceName || report.sourceId || "数据来源";
}

export default function IpReportDeck({
  result,
}: {
  result: DetailedIpResult;
}) {
  const generatedReports = result.generatedReports ?? [];
  const sourceReports = result.sourceReports ?? [];
  const successfulSources = sourceReports.filter(
    (item) => item.status === "success",
  ).length;
  const evidenceCount = generatedReports.length + sourceReports.length;
  const riskAvailable = result.riskAvailable !== false;
  const fraudAvailable = result.fraudAvailable === true;
  const flags = [
    result.isProxy && "代理",
    result.isVpn && "VPN",
    result.isTor && "Tor",
    result.isDatacenter && "机房/托管",
    result.isAbuser && "滥用记录",
    result.isMobile && "移动网络",
  ].filter((value): value is string => Boolean(value));
  const owner = result.asnOwner || result.organization || "暂无";
  const company = result.company || "暂无";
  const finalSummary = [
    locationLabel(result)
      ? `定位参考为 ${locationLabel(result)}`
      : "地区证据不足",
    result.asn
      ? `ASN 为 ${result.asn}，所有者 ${owner}，企业 ${company}`
      : "ASN 与企业资料不足",
    result.ownerCompanyRelation || "所有者与企业暂时无法比对",
    `网络类型参考为 ${result.ipType || result.networkType || "未知"}`,
    riskAvailable
      ? `综合风控为${result.riskLabel || "参考判断"}`
      : "风险来源不足，暂不定级",
    result.nativeLabel
      ? `原生属性判断为${result.nativeLabel}`
      : "原生属性证据不足",
  ].join("；");

  return (
    <section className="ip-report-deck" aria-label="IP 综合检测报告">
      <article className="ip-report-card is-aggregate">
        <header className="ip-report-hero">
          <div>
            <span>
              天下无敌综合报告 · 成功 {successfulSources} / 尝试{" "}
              {sourceReports.length}
            </span>
            <strong>{result.ip}</strong>
            <small>{locationLabel(result) || "地区信息暂缺"}</small>
          </div>
          <div className="ip-report-confidence">
            <strong>{numberOrUnknown(result.confidenceScore, "%")}</strong>
            <span>综合置信度</span>
          </div>
        </header>

        <div className="ip-score-grid is-four">
          <div className={`risk-tier is-${riskTier(result.riskScore)}`}>
            <span>风控值</span>
            <strong>
              {numberOrUnknown(riskAvailable ? result.riskScore : null)}
            </strong>
            <small>
              {riskAvailable ? result.riskLabel || "参考判断" : "证据不足"}
            </small>
          </div>
          <div className={`risk-tier is-${riskTier(result.fraudScore)}`}>
            <span>欺诈值</span>
            <strong>
              {numberOrUnknown(fraudAvailable ? result.fraudScore : null)}
            </strong>
            <small>
              {fraudAvailable ? result.fraudLabel || "参考判断" : "暂无可比分数"}
            </small>
          </div>
          <div>
            <span>原生属性</span>
            <strong>{numberOrUnknown(result.nativeLikelihood)}</strong>
            <small>{result.nativeLabel || "证据不足"}</small>
          </div>
          <div className={`risk-tier is-${riskTier(result.googleRiskScore)}`}>
            <span>Google 场景</span>
            <strong>
              {numberOrUnknown(
                result.googleRiskAvailable === false
                  ? null
                  : result.googleRiskScore,
              )}
            </strong>
            <small>{result.googleRiskLabel || "非官方参考"}</small>
          </div>
        </div>

        <dl className="ip-report-grid is-key-grid">
          <div>
            <dt>IP 位置</dt>
            <dd>{locationLabel(result) || "暂无"}</dd>
          </div>
          <div>
            <dt>ASN</dt>
            <dd>{result.asn || "暂无"}</dd>
          </div>
          <div>
            <dt>ASN 所有者</dt>
            <dd>{owner}</dd>
          </div>
          <div>
            <dt>企业</dt>
            <dd>{company}</dd>
          </div>
          <div className="is-wide">
            <dt>所有者与企业</dt>
            <dd
              className={
                result.ownerCompanyMatch ? "is-match" : "is-different"
              }
            >
              {result.ownerCompanyRelation || "资料不足，暂时无法比对"}
            </dd>
          </div>
          <div>
            <dt>IP 类型</dt>
            <dd>{result.ipType || result.networkType || "暂无"}</dd>
          </div>
          <div>
            <dt>原生属性</dt>
            <dd>{result.nativeLabel || "证据不足"}</dd>
          </div>
          <div>
            <dt>网段</dt>
            <dd>{result.networkCidr || result.netname || "暂无"}</dd>
          </div>
          <div>
            <dt>共享情况</dt>
            <dd>{result.sharedEstimate || "暂无可靠数据"}</dd>
          </div>
        </dl>

        <div className="ip-report-signals">
          {flags.length > 0 ? (
            flags.map((flag) => <span key={flag}>{flag}</span>)
          ) : riskAvailable ? (
            <span className="is-clean">未发现常见高风险标记</span>
          ) : (
            <span>风险证据不足，暂不做肯定判断</span>
          )}
        </div>

        <section className="ip-final-summary" aria-labelledby="ip-final-summary">
          <header>
            <span aria-hidden="true">结</span>
            <div>
              <strong id="ip-final-summary">最终总结</strong>
              <small>基于当前成功来源与结构化分析生成</small>
            </div>
          </header>
          <p>{finalSummary}。</p>
          <small>
            结论只描述本次出口，不代表账号、设备、Cookie 或支付环境一定安全。
          </small>
        </section>

        {generatedReports.length > 0 && (
          <section className="ip-analysis-list" aria-label="综合分析">
            <header>
              <strong>综合分析</strong>
              <span>{generatedReports.length} 个分析维度</span>
            </header>
            {generatedReports.map((report, index) => {
              const statusLabel =
                report.status === "success"
                  ? "已完成"
                  : report.status === "partial"
                    ? "部分完成"
                    : "暂不可用";
              return (
                <details
                  className={`ip-analysis-section is-${report.id}`}
                  open={index === 0}
                  key={report.id}
                >
                  <summary>
                    <span>
                      <small>{report.eyebrow}</small>
                      <strong>{report.title}</strong>
                    </span>
                    <span>
                      <b>{numberOrUnknown(report.score)}</b>
                      <i className={`source-status is-${report.status}`}>
                        {statusLabel}
                      </i>
                    </span>
                  </summary>
                  <div className="ip-analysis-body">
                    <div className="generated-report-summary">
                      <div>
                        <span>参考结论</span>
                        <strong>{report.scoreLabel}</strong>
                        <small>{safeDate(report.checkedAt)}</small>
                      </div>
                      <div>
                        <span>分析置信度</span>
                        <strong>
                          {numberOrUnknown(report.confidenceScore, "%")}
                        </strong>
                        <small>{report.summary}</small>
                      </div>
                    </div>
                    <dl className="ip-report-grid is-generated-grid">
                      {report.details.slice(0, 20).map((detail) => (
                        <div key={`${detail.label}-${detail.value}`}>
                          <dt>{detail.label}</dt>
                          <dd>{detail.value}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="ip-report-signals">
                      {report.signals.length > 0 ? (
                        report.signals.slice(0, 8).map((signal) => (
                          <span
                            className={
                              signal.includes("未见") ||
                              signal.includes("一致")
                                ? "is-clean"
                                : ""
                            }
                            key={signal}
                          >
                            {signal}
                          </span>
                        ))
                      ) : (
                        <span>本次没有足够信号</span>
                      )}
                    </div>
                    <p className="report-method-note">{report.note}</p>
                  </div>
                </details>
              );
            })}
          </section>
        )}

        <details className="ip-source-evidence">
          <summary>
            <span>
              <strong>数据来源与证据</strong>
              <small>失败来源不会被当作干净或高风险</small>
            </span>
            <b>
              成功 {successfulSources} / 尝试 {sourceReports.length}
            </b>
          </summary>
          <div className="ip-source-evidence-list">
            {sourceReports.length === 0 ? (
              <p className="source-error">本次没有可展开的来源证据。</p>
            ) : (
              sourceReports.map((report, index) => {
                const status =
                  report.status === "success"
                    ? "success"
                    : report.status === "unavailable"
                      ? "unavailable"
                      : "failed";
                return (
                  <details
                    className="ip-source-evidence-item"
                    key={`${report.sourceId ?? report.sourceName ?? "source"}-${index}`}
                  >
                    <summary>
                      <span>
                        <strong>{sourceTitle(report)}</strong>
                        <small>{safeDate(report.checkedAt)}</small>
                      </span>
                      <i className={`source-status is-${status}`}>
                        {status === "success"
                          ? "成功"
                          : status === "failed"
                            ? "失败"
                            : "未配置"}
                      </i>
                    </summary>
                    {status === "success" ? (
                      <div className="ip-source-evidence-body">
                        <div className="source-score-line">
                          <div>
                            <span>来源分值</span>
                            <strong>
                              {numberOrUnknown(report.riskScore)}
                            </strong>
                          </div>
                          <div>
                            <span>来源判断</span>
                            <strong>{report.riskLabel || "资料校验"}</strong>
                          </div>
                          <div>
                            <span>来源置信度</span>
                            <strong>
                              {numberOrUnknown(report.confidenceScore, "%")}
                            </strong>
                          </div>
                        </div>
                        <dl className="ip-report-grid is-source-grid">
                          {(report.details ?? []).slice(0, 20).map((detail) => (
                            <div key={`${detail.label}-${detail.value}`}>
                              <dt>{detail.label}</dt>
                              <dd>{detail.value}</dd>
                            </div>
                          ))}
                        </dl>
                        {report.summary && (
                          <p className="source-summary">{report.summary}</p>
                        )}
                      </div>
                    ) : (
                      <p className="source-error" role="note">
                        {report.summary ||
                          report.error ||
                          "该来源暂时不可用，不影响综合报告中的其他证据。"}
                      </p>
                    )}
                  </details>
                );
              })
            )}
          </div>
        </details>

        <p className="report-method-note">
          本页只有一份综合报告；{evidenceCount} 项分析与来源证据可在下方展开核对。
        </p>
      </article>
    </section>
  );
}

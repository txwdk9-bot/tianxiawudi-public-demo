"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

export type ProtectedResourceOption = {
  id: string;
  label: string;
  category: "residential" | "isp" | "vps" | "vpn";
  expensive?: boolean;
};

type Policy = {
  id: string;
  resourceId: string;
  mode: "guarded" | "standard" | "observe";
  enabled: boolean;
  sessionLimitMb: number | null;
  dailyLimitMb: number | null;
  packageLimitMb: number | null;
  warningThresholds: number[];
  hardStop: boolean;
  updatedAt: string;
};

type Draft = {
  mode: Policy["mode"];
  enabled: boolean;
  sessionLimitMb: string;
  dailyLimitMb: string;
  packageLimitMb: string;
  warningThresholds: number[];
  hardStop: boolean;
};

const MODE_LABELS: Record<
  Policy["mode"],
  { title: string; description: string }
> = {
  guarded: {
    title: "省流保护",
    description: "适合昂贵住宅流量，达到上限后优先停止。",
  },
  standard: {
    title: "标准提醒",
    description: "保留多级预警，默认不强制中断。",
  },
  observe: {
    title: "只做观察",
    description: "记录用量，不进行预警或硬停止。",
  },
};

function defaultDraft(resource?: ProtectedResourceOption): Draft {
  const guarded = resource?.expensive || resource?.category === "residential";
  return {
    mode: guarded ? "guarded" : "standard",
    enabled: true,
    sessionLimitMb: guarded ? "20" : "",
    dailyLimitMb: guarded ? "100" : "",
    packageLimitMb: "",
    warningThresholds: [50, 80, 95],
    hardStop: guarded,
  };
}

function draftFromPolicy(policy: Policy): Draft {
  return {
    mode: policy.mode,
    enabled: policy.enabled,
    sessionLimitMb:
      policy.sessionLimitMb === null ? "" : String(policy.sessionLimitMb),
    dailyLimitMb:
      policy.dailyLimitMb === null ? "" : String(policy.dailyLimitMb),
    packageLimitMb:
      policy.packageLimitMb === null ? "" : String(policy.packageLimitMb),
    warningThresholds:
      policy.warningThresholds.length > 0
        ? policy.warningThresholds
        : [50, 80, 95],
    hardStop: policy.hardStop,
  };
}

function numericLimit(value: string) {
  if (!value.trim()) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export default function TrafficProtectionSheet({
  open,
  resources,
  initialResourceId,
  enforcementReady = false,
  onClose,
}: {
  open: boolean;
  resources: ProtectedResourceOption[];
  initialResourceId?: string;
  enforcementReady?: boolean;
  onClose: () => void;
}) {
  const firstResourceId =
    resources.find((resource) => resource.id === initialResourceId)?.id ??
    resources[0]?.id ??
    "";
  const [selectedId, setSelectedId] = useState(firstResourceId);
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [draft, setDraft] = useState<Draft>(() =>
    defaultDraft(resources.find((resource) => resource.id === firstResourceId)),
  );
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const selectedResource = useMemo(
    () => resources.find((resource) => resource.id === selectedId),
    [resources, selectedId],
  );
  const selectedPolicy = useMemo(
    () => policies.find((policy) => policy.resourceId === selectedId),
    [policies, selectedId],
  );

  const loadPolicies = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/traffic-protection", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error("load");
      const result = (await response.json()) as { policies?: Policy[] };
      setPolicies(result.policies ?? []);
    } catch {
      setMessage("保护策略暂时无法同步");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    window.queueMicrotask(() => {
      const nextId =
        resources.find((resource) => resource.id === initialResourceId)?.id ??
        resources[0]?.id ??
        "";
      setSelectedId(nextId);
      setMessage("");
      void loadPolicies();
    });
  }, [initialResourceId, loadPolicies, open, resources]);

  useEffect(() => {
    if (!open || !selectedId) return;
    const resource = resources.find((item) => item.id === selectedId);
    const policy = policies.find((item) => item.resourceId === selectedId);
    window.queueMicrotask(() => {
      setDraft(policy ? draftFromPolicy(policy) : defaultDraft(resource));
    });
  }, [open, policies, resources, selectedId]);

  function updateDraft<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function savePolicy() {
    if (!selectedResource) return;
    const sessionLimitMb = numericLimit(draft.sessionLimitMb);
    const dailyLimitMb = numericLimit(draft.dailyLimitMb);
    const packageLimitMb = numericLimit(draft.packageLimitMb);
    if (
      sessionLimitMb === undefined ||
      dailyLimitMb === undefined ||
      packageLimitMb === undefined
    ) {
      setMessage("上限只能填写大于 0 的整数 MB");
      return;
    }
    if (
      draft.mode === "guarded" &&
      sessionLimitMb === null &&
      dailyLimitMb === null &&
      packageLimitMb === null
    ) {
      setMessage("省流保护至少需要设置一个流量上限");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/traffic-protection", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          resourceId: selectedResource.id,
          mode: draft.mode,
          enabled: draft.enabled,
          sessionLimitMb,
          dailyLimitMb,
          packageLimitMb,
          warningThresholds: draft.warningThresholds,
          hardStop: draft.hardStop,
        }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        policy?: Policy;
        error?: string;
      };
      if (!response.ok || !result.policy) {
        throw new Error(result.error || "保存失败");
      }
      setPolicies((current) => [
        ...current.filter(
          (policy) => policy.resourceId !== result.policy?.resourceId,
        ),
        result.policy as Policy,
      ]);
      setMessage(
        enforcementReady
          ? "保护规则已保存并交给本机代理执行"
          : "保护规则已保存；当前用于预算与提醒，本机硬停止请在代理卡片内单独设置",
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="traffic-protection-backdrop"
      role="presentation"
      onMouseDown={onClose}
    >
      <section
        className="traffic-protection-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="traffic-protection-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <header className="traffic-protection-header">
          <div>
            <p>TRAFFIC GUARD</p>
            <h2 id="traffic-protection-title">流量保险丝</h2>
            <span>预警、预算和昂贵流量硬停止</span>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭流量保护">
            ×
          </button>
        </header>

        {resources.length === 0 ? (
          <div className="traffic-protection-empty">
            <strong>还没有可保护的网络资源</strong>
            <span>添加住宅代理、ISP、VPS 或 VPN 后即可设置。</span>
          </div>
        ) : (
          <>
            <nav className="traffic-protection-resources" aria-label="选择资源">
              {resources.map((resource) => (
                <button
                  type="button"
                  className={selectedId === resource.id ? "is-active" : ""}
                  onClick={() => setSelectedId(resource.id)}
                  key={resource.id}
                >
                  <span>{resource.label}</span>
                  <small>
                    {policies.some(
                      (policy) =>
                        policy.resourceId === resource.id && policy.enabled,
                    )
                      ? "已设保护"
                      : resource.expensive
                        ? "建议省流"
                        : "未设置"}
                  </small>
                </button>
              ))}
            </nav>

            <div className="traffic-protection-status">
              <span
                className={enforcementReady ? "is-ready" : "is-pending"}
                aria-hidden="true"
              >
                <i />
              </span>
              <div>
                <strong>
                  {enforcementReady
                    ? "本机硬停止可用"
                    : "本机策略同步尚未启用"}
                </strong>
                <small>
                  {enforcementReady
                    ? "限额由安卓本机计算，不依赖服务商后台延迟。"
                    : "这里先保存预算与提醒；代理卡片内的本机限额独立执行，不会把云端规则误报为已拦截。"}
                </small>
              </div>
            </div>

            <section className="traffic-protection-editor" aria-busy={loading}>
              <header>
                <div>
                  <strong>{selectedResource?.label}</strong>
                  <span>
                    {selectedPolicy ? "正在编辑已保存策略" : "使用推荐初始值"}
                  </span>
                </div>
                <button
                  className={`switch ${draft.enabled ? "is-on" : ""}`}
                  type="button"
                  role="switch"
                  aria-checked={draft.enabled}
                  onClick={() => updateDraft("enabled", !draft.enabled)}
                >
                  <i />
                </button>
              </header>

              <div className="traffic-protection-modes">
                {(Object.keys(MODE_LABELS) as Policy["mode"][]).map((mode) => (
                  <button
                    type="button"
                    className={draft.mode === mode ? "is-active" : ""}
                    onClick={() => {
                      updateDraft("mode", mode);
                      if (mode === "observe") updateDraft("hardStop", false);
                    }}
                    key={mode}
                  >
                    <strong>{MODE_LABELS[mode].title}</strong>
                    <span>{MODE_LABELS[mode].description}</span>
                  </button>
                ))}
              </div>

              <div className="traffic-limit-grid">
                <label>
                  <span>单次会话上限</span>
                  <div>
                    <input
                      inputMode="numeric"
                      value={draft.sessionLimitMb}
                      onChange={(event) =>
                        updateDraft("sessionLimitMb", event.target.value)
                      }
                      placeholder="不限制"
                    />
                    <b>MB</b>
                  </div>
                </label>
                <label>
                  <span>每日上限</span>
                  <div>
                    <input
                      inputMode="numeric"
                      value={draft.dailyLimitMb}
                      onChange={(event) =>
                        updateDraft("dailyLimitMb", event.target.value)
                      }
                      placeholder="不限制"
                    />
                    <b>MB</b>
                  </div>
                </label>
                <label>
                  <span>套餐总上限</span>
                  <div>
                    <input
                      inputMode="numeric"
                      value={draft.packageLimitMb}
                      onChange={(event) =>
                        updateDraft("packageLimitMb", event.target.value)
                      }
                      placeholder="不限制"
                    />
                    <b>MB</b>
                  </div>
                </label>
              </div>

              <div className="traffic-warning-thresholds">
                <span>用量预警</span>
                <div>
                  {[50, 80, 95].map((threshold) => {
                    const active =
                      draft.warningThresholds.includes(threshold);
                    return (
                      <button
                        type="button"
                        className={active ? "is-active" : ""}
                        aria-pressed={active}
                        onClick={() =>
                          updateDraft(
                            "warningThresholds",
                            active
                              ? draft.warningThresholds.filter(
                                  (item) => item !== threshold,
                                )
                              : [...draft.warningThresholds, threshold].sort(
                                  (left, right) => left - right,
                                ),
                          )
                        }
                        key={threshold}
                      >
                        {threshold}%
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="traffic-hard-stop">
                <span>
                  <strong>到达上限自动断开</strong>
                  <small>避免 100 MB 小套餐被后台任务快速耗尽</small>
                </span>
                <button
                  className={`switch ${draft.hardStop ? "is-on" : ""}`}
                  type="button"
                  role="switch"
                  aria-checked={draft.hardStop}
                  disabled={draft.mode === "observe"}
                  onClick={() => updateDraft("hardStop", !draft.hardStop)}
                >
                  <i />
                </button>
              </label>

              <button
                className="traffic-protection-save"
                type="button"
                onClick={() => void savePolicy()}
                disabled={saving || !selectedResource}
              >
                {saving ? "正在保存…" : "保存保护规则"}
              </button>
            </section>
          </>
        )}

        {message && (
          <p className="traffic-protection-message" role="status">
            {message}
          </p>
        )}
      </section>
    </div>
  );
}

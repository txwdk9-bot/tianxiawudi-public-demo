"use client";

import { FormEvent, useEffect, useState } from "react";

export type ResourceCategory =
  | "residential"
  | "isp"
  | "vps"
  | "vpn"
  | "subscription";

export type CustomResource = {
  id: string;
  category: ResourceCategory;
  name: string;
  provider: string;
  typeLabel: string;
  status: string;
  primaryLabel: string;
  primaryValue: string;
  secondaryLabel: string;
  secondaryValue: string;
  priceLabel: string;
  purchaseUrl: string;
  note: string;
  createdAt: string;
  updatedAt: string;
};

const CATEGORY_OPTIONS: Array<{
  value: ResourceCategory;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: "residential",
    label: "住宅代理（轮换）",
    shortLabel: "住宅代理",
    description: "按流量计费、出口会轮换",
  },
  {
    value: "isp",
    label: "ISP",
    shortLabel: "ISP",
    description: "固定代理节点与链式测速",
  },
  {
    value: "vps",
    label: "VPS",
    shortLabel: "VPS",
    description: "云服务器、配置与实时监控",
  },
  {
    value: "vpn",
    label: "VPN",
    shortLabel: "VPN",
    description: "VPN 服务与节点订阅",
  },
  {
    value: "subscription",
    label: "长期订阅",
    shortLabel: "长期订阅",
    description: "不属于网络资源的境外服务",
  },
];

const CATEGORY_DEFAULTS: Record<
  ResourceCategory,
  Pick<
    CustomResource,
    "typeLabel" | "primaryLabel" | "secondaryLabel"
  >
> = {
  residential: {
    typeLabel: "住宅 IP（轮换）",
    primaryLabel: "剩余流量",
    secondaryLabel: "到期时间",
  },
  isp: {
    typeLabel: "住宅 IP（静态 ISP）",
    primaryLabel: "节点 IP",
    secondaryLabel: "到期时间",
  },
  vps: {
    typeLabel: "云服务器",
    primaryLabel: "服务器 IP",
    secondaryLabel: "到期时间",
  },
  vpn: {
    typeLabel: "VPN 服务",
    primaryLabel: "节点地区",
    secondaryLabel: "到期时间",
  },
  subscription: {
    typeLabel: "境外长期订阅",
    primaryLabel: "订阅周期",
    secondaryLabel: "下次付款",
  },
};

type Draft = Omit<CustomResource, "id" | "createdAt" | "updatedAt">;

function newDraft(category: ResourceCategory): Draft {
  return {
    category,
    name: "",
    provider: "",
    typeLabel: CATEGORY_DEFAULTS[category].typeLabel,
    status: "active",
    primaryLabel: CATEGORY_DEFAULTS[category].primaryLabel,
    primaryValue: "",
    secondaryLabel: CATEGORY_DEFAULTS[category].secondaryLabel,
    secondaryValue: "",
    priceLabel: "",
    purchaseUrl: "",
    note: "",
  };
}

export default function ResourceEditorSheet({
  category,
  item,
  wallpaperUrl,
  onClose,
  onSaved,
}: {
  category: ResourceCategory | null;
  item: CustomResource | null;
  wallpaperUrl?: string;
  onClose: () => void;
  onSaved: (item: CustomResource, action: "saved" | "deleted") => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => newDraft("subscription"));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!category) return;
    window.queueMicrotask(() => {
      setDraft(
        item
          ? {
              category: item.category,
              name: item.name,
              provider: item.provider,
              typeLabel: item.typeLabel,
              status: item.status,
              primaryLabel: item.primaryLabel,
              primaryValue: item.primaryValue,
              secondaryLabel: item.secondaryLabel,
              secondaryValue: item.secondaryValue,
              priceLabel: item.priceLabel,
              purchaseUrl: item.purchaseUrl,
              note: item.note,
            }
          : newDraft(category),
      );
      setError("");
      setSaving(false);
    });
  }, [category, item]);

  useEffect(() => {
    if (!category) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.body.classList.add("sheet-open");
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.classList.remove("sheet-open");
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [category, onClose]);

  if (!category) return null;

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function changeCategory(next: ResourceCategory) {
    const defaults = CATEGORY_DEFAULTS[next];
    setDraft((current) => ({
      ...current,
      category: next,
      typeLabel: defaults.typeLabel,
      primaryLabel: defaults.primaryLabel,
      secondaryLabel: defaults.secondaryLabel,
    }));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/resources", {
        method: item ? "PUT" : "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item ? { ...draft, id: item.id } : draft),
      });
      const result = (await response.json().catch(() => null)) as
        | { item?: CustomResource; error?: string }
        | null;
      if (!response.ok) throw new Error(result?.error ?? "保存失败");
      if (!result?.item) throw new Error("项目已保存，但暂时无法读取返回内容");
      onSaved(result.item, "saved");
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!item) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(
        `/api/resources?id=${encodeURIComponent(item.id)}`,
        { method: "DELETE", credentials: "same-origin" },
      );
      if (!response.ok) throw new Error("删除失败，请稍后再试");
      onSaved(item, "deleted");
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "删除失败");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="details-sheet resource-editor-sheet"
        data-card-effect={
          draft.category === "residential"
            ? "nebula"
            : draft.category === "isp"
              ? "bronze"
              : draft.category === "vps"
                ? "aurora"
                : draft.category === "vpn"
                  ? "meteor"
                  : "constellation"
        }
        role="dialog"
        aria-modal="true"
        aria-labelledby="resource-editor-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
        <div className="sheet-handle" aria-hidden="true" />
        <header
          className="sheet-header resource-editor-hero"
          style={
            wallpaperUrl
              ? {
                  backgroundImage: `linear-gradient(105deg, rgba(39, 18, 20, .9), rgba(94, 48, 35, .36)), url("${wallpaperUrl}")`,
                }
              : undefined
          }
        >
          <span className="resource-hero-glint" aria-hidden="true" />
          <div>
            <p>CUSTOM COLLECTION</p>
            <h2 id="resource-editor-title">{item ? "编辑项目" : "添加新项目"}</h2>
            <span>PRIVATE RESOURCE · 私人线路资料</span>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>

        <form className="resource-editor-form" onSubmit={save}>
          <fieldset className="resource-category-picker">
            <legend>{item ? "所属分类" : "先选择添加到哪个分类"}</legend>
            <div>
              {CATEGORY_OPTIONS.map((option) => (
                <button
                  type="button"
                  className={
                    draft.category === option.value ? "is-active" : ""
                  }
                  onClick={() => changeCategory(option.value)}
                  aria-pressed={draft.category === option.value}
                  key={option.value}
                >
                  <strong>{option.shortLabel}</strong>
                  <small>{option.description}</small>
                </button>
              ))}
            </div>
            <p>
              将{item ? "保存" : "添加"}到：
              <strong>
                {
                  CATEGORY_OPTIONS.find(
                    (option) => option.value === draft.category,
                  )?.label
                }
              </strong>
              {item && item.category !== draft.category
                ? "（保存后会移动分类）"
                : ""}
            </p>
          </fieldset>

          <label>
            <span>名称 *</span>
            <input
              value={draft.name}
              onChange={(event) => update("name", event.target.value)}
              placeholder="例如 Netflix、第二台 VPS"
              required
            />
          </label>

          <div className="editor-grid">
            <label>
              <span>服务商</span>
              <input
                value={draft.provider}
                onChange={(event) => update("provider", event.target.value)}
                placeholder="网站或公司名称"
              />
            </label>
            <label>
              <span>类型标签</span>
              <input
                value={draft.typeLabel}
                onChange={(event) => update("typeLabel", event.target.value)}
              />
            </label>
          </div>

          <div className="editor-grid">
            <label>
              <span>主要字段名称</span>
              <input
                value={draft.primaryLabel}
                onChange={(event) => update("primaryLabel", event.target.value)}
              />
            </label>
            <label>
              <span>主要字段内容</span>
              <input
                value={draft.primaryValue}
                onChange={(event) => update("primaryValue", event.target.value)}
                placeholder="可留空"
              />
            </label>
          </div>

          <div className="editor-grid">
            <label>
              <span>次要字段名称</span>
              <input
                value={draft.secondaryLabel}
                onChange={(event) => update("secondaryLabel", event.target.value)}
              />
            </label>
            <label>
              <span>次要字段内容</span>
              <input
                value={draft.secondaryValue}
                onChange={(event) => update("secondaryValue", event.target.value)}
                placeholder="可留空"
              />
            </label>
          </div>

          <div className="editor-grid">
            <label>
              <span>价格</span>
              <input
                value={draft.priceLabel}
                onChange={(event) => update("priceLabel", event.target.value)}
                placeholder="例如 $9.99 / 月"
              />
            </label>
            <label>
              <span>状态</span>
              <select
                value={draft.status}
                onChange={(event) => update("status", event.target.value)}
              >
                <option value="active">使用中</option>
                <option value="paused">已暂停</option>
                <option value="expired">已到期</option>
              </select>
            </label>
          </div>

          <label>
            <span>购买或管理链接</span>
            <input
              type="url"
              value={draft.purchaseUrl}
              onChange={(event) => update("purchaseUrl", event.target.value)}
              placeholder="https://"
            />
          </label>

          <label>
            <span>备注</span>
            <textarea
              value={draft.note}
              onChange={(event) => update("note", event.target.value)}
              rows={3}
              placeholder="用途、续费提醒或其他说明"
            />
          </label>

          <p className="editor-help">
            保存后可在“查看说明”里继续填写账号、隐藏密码和付款方式。
          </p>
          {error && <p className="editor-error">{error}</p>}

          <button className="sheet-save" type="submit" disabled={saving}>
            {saving
              ? "正在保存…"
              : item
                ? "保存修改"
                : `添加到${
                    CATEGORY_OPTIONS.find(
                      (option) => option.value === draft.category,
                    )?.shortLabel ?? "分类"
                  }`}
          </button>
          {item && (
            <button
              className="editor-delete"
              type="button"
              onClick={remove}
              disabled={saving}
            >
              删除这个项目
            </button>
          )}
        </form>
      </section>
    </div>
  );
}

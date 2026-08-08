"use client";

import QRCode from "qrcode";
import { useEffect, useMemo, useRef, useState } from "react";

type ExportedConnection = {
  resourceId: string;
  format: string;
  raw: string;
  updatedAt: string;
};

type ProfileField = {
  id: string;
  label: string;
  value: string;
  sensitive?: boolean;
  copyable?: boolean;
};

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function protocolLabel(format: string) {
  const labels: Record<string, string> = {
    vless: "VLESS",
    vmess: "VMess",
    trojan: "Trojan",
    socks5h: "SOCKS5",
    http: "HTTP CONNECT",
    wireguard: "WireGuard",
    openvpn: "OpenVPN",
    shadowsocks: "Shadowsocks",
    shadowsocksr: "ShadowsocksR",
    hysteria: "Hysteria",
    hysteria2: "Hysteria 2",
    tuic: "TUIC",
    anytls: "AnyTLS",
    shadowtls: "ShadowTLS",
    naive: "NaiveProxy",
    snell: "Snell",
    juicity: "Juicity",
    mieru: "Mieru",
    subscription: "订阅配置",
  };
  return labels[format] ?? format.toUpperCase();
}

function parseProfileFields(source: ExportedConnection): ProfileField[] {
  const fields: ProfileField[] = [
    { id: "type", label: "类型", value: protocolLabel(source.format) },
  ];
  try {
    const url = new URL(source.raw);
    if (url.hostname) {
      fields.push({ id: "host", label: "地址", value: url.hostname, copyable: true });
    }
    if (url.port) {
      fields.push({ id: "port", label: "端口", value: url.port, copyable: true });
    }
    const identity = safeDecode(url.username);
    if (identity) {
      fields.push({
        id: source.format === "vless" ? "uuid" : "username",
        label: source.format === "vless" ? "UUID" : "用户",
        value: identity,
        sensitive: true,
        copyable: true,
      });
    }
    const password = safeDecode(url.password);
    if (password) {
      fields.push({ id: "password", label: "密码", value: password, sensitive: true, copyable: true });
    }

    const queryRows: Array<[string, string, string, boolean?]> = [
      ["encryption", "加密", "none"],
      ["flow", "流控", ""],
      ["type", "传输方式", "tcp"],
      ["security", "TLS", ""],
      ["sni", "SNI", ""],
      ["fp", "指纹", ""],
      ["pbk", "Reality 公钥", "", true],
      ["sid", "Short ID", "", true],
      ["spx", "Spider X", ""],
    ];
    for (const [key, label, fallback, sensitive] of queryRows) {
      const value = url.searchParams.get(key) || fallback;
      if (value) fields.push({ id: key, label, value, sensitive, copyable: Boolean(sensitive) });
    }
    if (source.format === "socks5h" || source.format === "vless") {
      fields.push({ id: "udp", label: "UDP 转发", value: "支持" });
    }
    const remark = safeDecode(url.hash.slice(1));
    if (remark) fields.push({ id: "remark", label: "备注", value: remark });
  } catch {
    fields.push({
      id: "config",
      label: "配置",
      value: "已加密保存，可通过下方分享或二维码导出",
    });
  }
  return fields;
}

function masked(value: string) {
  const size = Math.min(20, Math.max(8, value.length));
  return "•".repeat(size);
}

export default function ConnectionProfileWorkbench({
  resourceId,
  title,
  initialPanel = "details",
  onAvailability,
  onDelete,
}: {
  resourceId: string;
  title: string;
  initialPanel?: "details" | "qr" | "delete";
  onAvailability?: (available: boolean) => void;
  onDelete: () => Promise<void>;
}) {
  const [profile, setProfile] = useState<ExportedConnection | null>(null);
  const [error, setError] = useState("");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState("");
  const [qrOpen, setQrOpen] = useState(initialPanel === "qr");
  const [qrUrl, setQrUrl] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(initialPanel === "delete");
  const [deleting, setDeleting] = useState(false);
  const [deleteQueued, setDeleteQueued] = useState(false);
  const deleteTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (deleteTimer.current !== null) window.clearTimeout(deleteTimer.current);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/connection-import", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "export", resourceId }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as
          | (Partial<ExportedConnection> & { error?: string })
          | null;
        if (!response.ok || !body?.raw || !body.format) {
          throw new Error(body?.error || "没有可读取的连接配置");
        }
        const exported: ExportedConnection = {
          resourceId,
          format: body.format,
          raw: body.raw,
          updatedAt: body.updatedAt || "",
        };
        setProfile(exported);
        setError("");
        onAvailability?.(true);
        if (initialPanel === "qr") {
          const value = await QRCode.toDataURL(exported.raw, {
            errorCorrectionLevel: "M",
            margin: 2,
            width: 720,
            color: { dark: "#160f19", light: "#fff8eb" },
          });
          if (!controller.signal.aborted) setQrUrl(value);
        }
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "没有可读取的连接配置");
        onAvailability?.(false);
      })
    return () => controller.abort();
  }, [initialPanel, onAvailability, resourceId]);

  const activeProfile = profile?.resourceId === resourceId ? profile : null;
  const fields = useMemo(() => (activeProfile ? parseProfileFields(activeProfile) : []), [activeProfile]);

  async function createQr() {
    if (!activeProfile) return;
    setQrOpen(true);
    if (qrUrl) return;
    const value = await QRCode.toDataURL(activeProfile.raw, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: 720,
      color: { dark: "#160f19", light: "#fff8eb" },
    });
    setQrUrl(value);
  }

  async function copy(value: string, label: string) {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    window.setTimeout(() => setCopied(""), 1400);
  }

  async function share() {
    if (!activeProfile) return;
    if (navigator.share) {
      try {
        await navigator.share({ title, text: activeProfile.raw });
        return;
      } catch {
        // A cancelled system share sheet should still leave the local fallback available.
      }
    }
    await copy(activeProfile.raw, "分享节点");
  }

  async function remove() {
    if (deleteTimer.current !== null) {
      window.clearTimeout(deleteTimer.current);
      deleteTimer.current = null;
    }
    setDeleting(true);
    try {
      await onDelete();
    } finally {
      setDeleting(false);
      setDeleteQueued(false);
      setConfirmDelete(false);
    }
  }

  function queueRemove() {
    setDeleteQueued(true);
    deleteTimer.current = window.setTimeout(() => void remove(), 5000);
  }

  function undoRemove() {
    if (deleteTimer.current !== null) window.clearTimeout(deleteTimer.current);
    deleteTimer.current = null;
    setDeleteQueued(false);
    setConfirmDelete(false);
  }

  if (!activeProfile && !error) {
    return <section className="node-workbench is-loading" aria-label="正在读取节点工作台"><i /><span>正在读取本机节点资料…</span></section>;
  }
  if (!activeProfile) {
    return error ? null : null;
  }

  return (
    <section className="node-workbench" aria-labelledby="node-workbench-title">
      <header>
        <div>
          <small>NODE PROFILE</small>
          <h3 id="node-workbench-title">节点工作台</h3>
        </div>
        <span>{protocolLabel(activeProfile.format)}</span>
      </header>

      <div className="node-workbench-fields">
        {fields.map((field) => {
          const visible = !field.sensitive || revealed[field.id];
          return (
            <div className="node-workbench-row" key={field.id}>
              <span>{field.label}</span>
              <strong title={visible ? field.value : undefined}>
                {visible ? field.value : masked(field.value)}
              </strong>
              {field.sensitive && (
                <button
                  type="button"
                  onClick={() => setRevealed((current) => ({ ...current, [field.id]: !visible }))}
                  aria-label={`${visible ? "隐藏" : "显示"}${field.label}`}
                >
                  {visible ? "隐藏" : "显示"}
                </button>
              )}
              {field.copyable && (
                <button type="button" onClick={() => void copy(field.value, field.label)}>
                  {copied === field.label ? "已复制" : "复制"}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <div className="node-workbench-share">
        <button type="button" onClick={() => void share()}><span>♡</span>分享节点<i>›</i></button>
        <button type="button" onClick={() => void createQr()}><span>⌗</span>显示二维码<i>›</i></button>
        <button type="button" onClick={() => void copy(JSON.stringify({ name: title, uri: activeProfile.raw }, null, 2), "JSON")}>
          <span>{"{}"}</span>{copied === "JSON" ? "已复制 JSON" : "复制 JSON"}<i>›</i>
        </button>
        <button type="button" onClick={() => void copy(activeProfile.raw, "链接")}>
          <span>▣</span>{copied === "链接" ? "已复制链接" : "复制链接"}<i>›</i>
        </button>
      </div>

      <button className="node-workbench-delete" type="button" onClick={() => setConfirmDelete(true)}>
        删除节点
      </button>

      {qrOpen && (
        <div className="node-workbench-qr-backdrop" role="presentation" onMouseDown={() => setQrOpen(false)}>
          <section role="dialog" aria-modal="true" aria-label={`${title} 节点二维码`} onMouseDown={(event) => event.stopPropagation()}>
            <header><span>SHARE PROFILE</span><strong>{title}</strong><button type="button" onClick={() => setQrOpen(false)}>×</button></header>
            {qrUrl ? <img src={qrUrl} alt={`${title} 节点二维码`} /> : <div className="node-workbench-qr-loading">正在生成二维码…</div>}
            <p>二维码包含节点连接凭证，只发送给你信任的人。</p>
          </section>
        </div>
      )}

      {confirmDelete && (
        <div className="node-workbench-confirm" role="alertdialog" aria-modal="true" aria-label="确认删除节点">
          <div>
            <span aria-hidden="true">◇</span>
            <strong>{deleteQueued ? "等待删除" : `删除“${title}”？`}</strong>
            <p>{deleteQueued ? "5 秒后删除账号记录与手机本机加密配置；现在仍可撤销。" : "会同时移除账号中的节点记录与手机本机加密配置。"}</p>
            <footer>
              <button type="button" onClick={deleteQueued ? undoRemove : () => setConfirmDelete(false)} disabled={deleting}>{deleteQueued ? "撤销删除" : "取消"}</button>
              <button type="button" onClick={deleteQueued ? () => void remove() : queueRemove} disabled={deleting}>{deleting ? "正在删除…" : deleteQueued ? "立即删除" : "确认删除"}</button>
            </footer>
          </div>
        </div>
      )}
    </section>
  );
}

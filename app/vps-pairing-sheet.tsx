"use client";

import { useEffect, useState } from "react";

export default function VpsPairingSheet({
  open,
  connected,
  onClose,
}: {
  open: boolean;
  connected: boolean;
  onClose: () => void;
}) {
  const [command, setCommand] = useState("");
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    window.queueMicrotask(() => {
      setCommand("");
      setCopied(false);
      setError("");
    });
  }, [open]);

  if (!open) return null;

  async function createCommand() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/vps-pairing", {
        method: "POST",
        credentials: "same-origin",
      });
      const result = (await response.json().catch(() => null)) as
        | { command?: string; error?: string }
        | null;
      if (!response.ok || !result?.command) {
        throw new Error(result?.error ?? "生成绑定命令失败");
      }
      setCommand(result.command);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "生成绑定命令失败");
    } finally {
      setLoading(false);
    }
  }

  async function copyCommand() {
    if (!command) return;
    await navigator.clipboard.writeText(command);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="sheet-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="details-sheet pairing-sheet"
        data-card-effect="aurora"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pairing-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
        <div className="sheet-handle" aria-hidden="true" />
        <header className="sheet-header">
          <div>
            <p>ONE-MINUTE TELEMETRY</p>
            <h2 id="pairing-title">连接 VPS 实时监控</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭">
            ×
          </button>
        </header>

        <div className="pairing-status">
          <span className={connected ? "is-connected" : ""} />
          <div>
            <strong>{connected ? "已生成过绑定" : "尚未绑定"}</strong>
            <p>绑定后每分钟上报流量、CPU、内存、磁盘和在线状态。</p>
          </div>
        </div>

        <ol className="pairing-steps">
          <li>
            <span>1</span>
            <p>点击下方按钮生成一次性显示的安装命令。</p>
          </li>
          <li>
            <span>2</span>
            <p>登录 VPS 的 SSH 终端，粘贴命令并回车。</p>
          </li>
          <li>
            <span>3</span>
            <p>约一分钟后回到首页，卡片会自动变为“实时在线”。</p>
          </li>
        </ol>

        {!command ? (
          <button
            className="sheet-save"
            type="button"
            onClick={createCommand}
            disabled={loading}
          >
            {loading ? "正在生成…" : connected ? "重新生成绑定命令" : "生成绑定命令"}
          </button>
        ) : (
          <>
            <label className="pairing-command">
              <span>在 VPS 终端粘贴</span>
              <textarea value={command} readOnly rows={4} />
            </label>
            <button className="sheet-save" type="button" onClick={copyCommand}>
              {copied ? "已复制" : "复制安装命令"}
            </button>
          </>
        )}
        {error && <p className="editor-error">{error}</p>}
        <p className="sheet-security">
          绑定密钥只在生成时显示，服务器端仅保存哈希值。重新生成会让旧命令失效。
        </p>
      </section>
    </div>
  );
}

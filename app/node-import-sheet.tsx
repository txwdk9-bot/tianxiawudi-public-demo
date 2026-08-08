"use client";

import QrScanner from "qr-scanner";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  importCategoryLabel,
  parseConnectionImport,
  type ParsedNodeImport,
} from "./connection-import";
import type { NativeProxyBridge } from "./native-proxy-bridge";
import type { CustomResource, ResourceCategory } from "./resource-editor-sheet";

const IMPORT_CATEGORIES: Array<{ id: ResourceCategory; label: string; icon: string }> = [
  { id: "residential", label: "住宅 IP", icon: "⌁" },
  { id: "isp", label: "ISP", icon: "◎" },
  { id: "vps", label: "VPS", icon: "◇" },
  { id: "vpn", label: "VPN", icon: "◌" },
];

type ImportResponse = { item?: CustomResource; error?: string };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, maximum = 160) {
  return typeof value === "string" ? value.trim().slice(0, maximum) : "";
}

function itemFromCandidate(
  candidate: ParsedNodeImport,
  category: ResourceCategory,
) {
  return {
    category,
    name: candidate.name,
    provider: candidate.provider,
    typeLabel:
      category === "residential"
        ? "住宅 IP（轮换）"
        : category === "isp"
          ? "ISP 代理"
          : candidate.typeLabel,
    status: "active",
    primaryLabel: candidate.primaryLabel,
    primaryValue: candidate.primaryValue,
    secondaryLabel: candidate.secondaryLabel,
    secondaryValue: candidate.secondaryValue,
    priceLabel: "",
    purchaseUrl: "",
    note: candidate.residentialParameterControl
      ? `由导入中心识别 · ${candidate.typeLabel} · 参数型住宅入口（geo / sid / ttl）`
      : `由导入中心识别 · ${candidate.typeLabel}`,
  };
}

export default function NodeImportSheet({
  open,
  bridge,
  username,
  wallpaperUrl,
  onClose,
  onImported,
}: {
  open: boolean;
  bridge: NativeProxyBridge;
  username: string;
  wallpaperUrl?: string;
  onClose: () => void;
  onImported: (item: CustomResource, message: string) => void;
}) {
  const [raw, setRaw] = useState("");
  const [candidate, setCandidate] = useState<ParsedNodeImport | null>(null);
  const [category, setCategory] = useState<ResourceCategory>("vpn");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const video = useRef<HTMLVideoElement | null>(null);
  const scanner = useRef<QrScanner | null>(null);
  const file = useRef<HTMLInputElement | null>(null);

  const recognize = useCallback((value: string) => {
    try {
      const parsed = parseConnectionImport(value);
      // The raw URI may contain a password; keep it only in `parsed.raw` while
      // this import is pending, not in a visible textarea after recognition.
      setRaw("");
      setCandidate(parsed);
      setCategory(parsed.suggestedCategory);
      setMessage(
        parsed.nativeConnectable
          ? "已识别为可直接写入 Android 的节点"
          : "已识别节点资料；当前 Android 连接核心会如实提示支持情况",
      );
      try {
        navigator.vibrate?.(10);
      } catch {}
    } catch (error) {
      setCandidate(null);
      setMessage(error instanceof Error ? error.message : "这份配置暂时无法识别");
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onClose, open]);

  useEffect(() => {
    if (!cameraOpen || !video.current) return;
    const instance = new QrScanner(
      video.current,
      (result) => {
        recognize(result.data);
        setCameraOpen(false);
      },
      {
        preferredCamera: "environment",
        maxScansPerSecond: 8,
        highlightScanRegion: true,
        highlightCodeOutline: true,
        returnDetailedScanResult: true,
      },
    );
    scanner.current = instance;
    void instance.start().catch(() =>
      setMessage("相机暂时不可用，可以从相册选择二维码或直接粘贴"),
    );
    return () => {
      instance.destroy();
      if (scanner.current === instance) scanner.current = null;
    };
  }, [cameraOpen, recognize]);

  async function pasteFromClipboard() {
    try {
      const value = await navigator.clipboard.readText();
      if (!value.trim()) throw new Error("剪贴板中没有节点链接或配置");
      recognize(value);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "无法读取剪贴板，请直接粘贴到下方");
    }
  }

  async function scanImage(selected: File | null) {
    if (!selected) return;
    setMessage("正在手机本机识别二维码…");
    try {
      const result = await QrScanner.scanImage(selected, {
        returnDetailedScanResult: true,
        alsoTryWithoutScanRegion: true,
      });
      recognize(result.data);
    } catch {
      setMessage("这张图片中没有识别到清晰的节点二维码");
    } finally {
      if (file.current) file.current.value = "";
    }
  }

  async function scanPortalImage() {
    setCameraOpen(false);
    if (!bridge.ready) {
      file.current?.click();
      setMessage("当前浏览器只能识别二维码图片；请在 Android App 中使用扫描导入拍摄网站配置");
      return;
    }
    setOcrBusy(true);
    setMessage("正在由手机本机识别页面文字…");
    try {
      // This entry is intentionally camera-first. The native layer keeps the
      // one-shot frame in its private cache and erases it once OCR completes.
      // Gallery remains available through the ordinary QR-image picker.
      const result = await bridge.sendCommand<unknown>("scan_import_image", { source: "camera" }, 90_000);
      const ocrText = record(result) ? text(result.text, 24 * 1024) : "";
      if (!ocrText) throw new Error("图片中没有识别到可用的节点文字");
      recognize(ocrText);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "图片识别暂时无法完成");
    } finally {
      setOcrBusy(false);
    }
  }

  async function storeNativeProfile(item: CustomResource, parsed: ParsedNodeImport) {
    if (!parsed.nativeConnectable) {
      return "节点资料已安全归档；此协议暂未由手机核心支持连接";
    }
    if (!parsed.host || !parsed.port) {
      return "节点资料已安全归档；该链接缺少可连接的地址或端口";
    }
    if (!bridge.ready) {
      return "节点资料已安全归档；请在天下无敌手机 App 内扫描后直接连接";
    }
    if (!parsed.password && parsed.format !== "vless") {
      return "节点资料已同步；链接未带密码，稍后可在节点管理中补充一次";
    }
    const nativeProtocol = parsed.format === "vless"
      ? "vless"
      : parsed.format === "socks5h"
        ? "socks5h"
        : "http";
    let stageId = "";
    try {
      const staged = await bridge.sendCommand<unknown>("stage_profile", {
        owner: username,
        providerId: item.id,
        displayName: item.name,
        provider: item.provider || item.name,
        protocol: nativeProtocol,
        host: parsed.host,
        port: parsed.port,
        username: parsed.username,
        password: parsed.password,
        connectionConfig: parsed.format === "vless" ? parsed.raw : "",
        countryCode: parsed.countryCode,
        routingMode: "ALL_APPS",
        sessionByteLimit: 0,
        dailyByteLimit: 0,
        planByteLimit: 0,
      });
      stageId = record(staged) ? text(staged.stageId, 160) : "";
      if (!stageId) throw new Error("本机没有返回安全暂存编号");

      if (parsed.format !== "vless") {
        const response = await fetch("/api/proxy-profile", {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            providerId: item.id,
            protocol: nativeProtocol,
            host: parsed.host,
            port: parsed.port,
            username: parsed.username,
            password: parsed.password,
            sessionNote: "由导入中心安全写入",
          }),
        });
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        if (!response.ok) throw new Error(body.error || "云端加密资料保存失败");
      }
      await bridge.sendCommand("commit_profile", { stageId });
      await bridge.refresh(item.id);
      return bridge.capabilities?.vpnAvailable
        ? "节点已导入并写入本机；现在可直接点连接"
        : "节点已导入并安全写入本机；当前安装包的隧道尚未开放";
    } catch (error) {
      if (stageId) {
        await bridge.sendCommand("discard_profile", { stageId }, 2_000).catch(() => undefined);
      }
      return error instanceof Error
        ? `资料已同步，但本机连接暂未写入：${error.message}`
        : "资料已同步，但本机连接暂未写入";
    }
  }

  async function finishImport() {
    if (!candidate || busy) return;
    setBusy(true);
    setMessage("");
    let created: CustomResource | null = null;
    try {
      const resourceResponse = await fetch("/api/resources", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(itemFromCandidate(candidate, category)),
      });
      const resource = (await resourceResponse.json().catch(() => ({}))) as ImportResponse;
      if (!resourceResponse.ok || !resource.item) {
        throw new Error(resource.error || "节点资料保存失败");
      }
      created = resource.item;

      const secretResponse = await fetch("/api/connection-import", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resourceId: created.id,
          format: candidate.format,
          raw: candidate.raw,
        }),
      });
      const secret = (await secretResponse.json().catch(() => ({}))) as { error?: string };
      if (!secretResponse.ok) throw new Error(secret.error || "加密导入记录保存失败");

      const result = await storeNativeProfile(created, candidate);
      onImported(created, result);
      onClose();
    } catch (error) {
      if (created) {
        await fetch(`/api/resources?id=${encodeURIComponent(created.id)}`, {
          method: "DELETE",
          credentials: "same-origin",
        }).catch(() => undefined);
      }
      setMessage(error instanceof Error ? error.message : "节点导入失败");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="node-import-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className="node-import-sheet"
        data-card-effect="constellation"
        role="dialog"
        aria-modal="true"
        aria-labelledby="node-import-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <span className="card-effect-layer" aria-hidden="true"><i /><i /><i /></span>
        <span className="sheet-handle" aria-hidden="true" />
        <header
          className="node-import-hero"
          style={wallpaperUrl ? { backgroundImage: `linear-gradient(112deg, rgba(33, 17, 31, .86), rgba(81, 45, 56, .22)), url("${wallpaperUrl}")` } : undefined}
        >
          <div>
            <p>IMPORT CENTER</p>
            <h2 id="node-import-title">导入节点</h2>
            <span>扫码、拍照或粘贴 · 资料跟随账号同步</span>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭节点导入">×</button>
        </header>

        <section className="node-import-methods" aria-label="导入方式">
          <button type="button" onClick={() => { setCameraOpen(true); setMessage("将节点二维码放进取景框"); }}>
            <span>⌗</span><strong>扫描导入</strong><small>二维码 · 配置页面</small>
          </button>
          <button type="button" onClick={() => void pasteFromClipboard()}>
            <span>⌘</span><strong>粘贴识别</strong><small>链接或文本</small>
          </button>
          <input
            ref={file}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(event) => void scanImage(event.target.files?.[0] ?? null)}
            tabIndex={-1}
            aria-hidden="true"
          />
        </section>

        {cameraOpen && (
          <section className="node-import-camera" aria-label="扫描节点二维码或配置页面">
            <video ref={video} muted playsInline />
            <span className="node-import-scan-frame" aria-hidden="true"><i /></span>
            <div className="node-import-camera-actions">
              <button type="button" onClick={() => void scanPortalImage()} disabled={ocrBusy}>
                {ocrBusy ? "正在识别页面" : "拍配置页面"}
              </button>
              <button type="button" onClick={() => setCameraOpen(false)}>关闭扫描</button>
            </div>
          </section>
        )}

        {candidate ? (
          <section className="node-import-source" aria-label="已隐藏的导入配置">
            <div>
              <span>✓</span>
              <p>
                <strong>原始配置已隐藏</strong>
                <small>密码只在本次导入中使用，不会在页面再次显示</small>
              </p>
            </div>
            <button type="button" onClick={() => { setCandidate(null); setRaw(""); setMessage("可重新粘贴另一份节点配置"); }}>
              重新粘贴
            </button>
          </section>
        ) : (
          <label className="node-import-paste">
            <span>也可以直接粘贴</span>
            <textarea
              value={raw}
              onChange={(event) => setRaw(event.target.value)}
              onBlur={() => raw.trim() && recognize(raw)}
              placeholder="粘贴节点链接、订阅链接、代理命令或 SSH / WireGuard / OpenVPN 配置"
              rows={3}
              spellCheck={false}
              autoCapitalize="none"
            />
            <button type="button" onClick={() => recognize(raw)}>识别配置</button>
          </label>
        )}

        {candidate && (
          <section className="node-import-preview">
            <header>
              <span>{candidate.nativeConnectable ? "✓" : "◇"}</span>
              <div>
                <small>{candidate.typeLabel}</small>
                <strong>{candidate.name}</strong>
              </div>
              <b>{candidate.nativeConnectable ? "可连接" : "已归档"}</b>
            </header>
            <div className="node-import-facts">
              <span><small>{candidate.primaryLabel}</small><strong>{candidate.primaryValue}</strong></span>
              <span><small>{candidate.secondaryLabel}</small><strong>{candidate.secondaryValue}</strong></span>
            </div>
            <div className="node-import-category-picker" aria-label="导入分类">
              {IMPORT_CATEGORIES.map((item) => (
                <button
                  type="button"
                  className={category === item.id ? "is-active" : ""}
                  onClick={() => setCategory(item.id)}
                  aria-pressed={category === item.id}
                  key={item.id}
                >
                  <span>{item.icon}</span>{item.label}
                </button>
              ))}
            </div>
            <p>
              将加入 <strong>{importCategoryLabel(category)}</strong>。账号资料会加密保存；密码不会在页面重新显示。
            </p>
            {!candidate.nativeConnectable && (
              <aside>
                这份协议已安全归档并随账号同步。当前 Android 核心不会伪装成已连接；Windows、Mac 核心完成后可复用同一导入记录。
              </aside>
            )}
            {candidate.residentialParameterControl && (
              <aside>
                已识别参数型住宅入口：导入后可在住宅 IP 控制台调整国家、粘性与时长；连接资料仍只保存在本机加密区。
              </aside>
            )}
          </section>
        )}

        {message && <p className="node-import-message" role="status">{message}</p>}
        <footer className="node-import-actions">
          <span>二维码和图片只在当前设备识别</span>
          <button type="button" disabled={!candidate || busy} onClick={() => void finishImport()}>
            {busy ? "正在安全导入…" : candidate?.nativeConnectable ? "导入节点" : "保存导入记录"}
          </button>
        </footer>
      </section>
    </div>
  );
}

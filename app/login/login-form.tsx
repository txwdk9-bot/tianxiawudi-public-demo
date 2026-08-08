"use client";

import { FormEvent, useEffect, useState } from "react";

const SAVED_USERNAME_KEY = "proxy_pulse_username";

export default function LoginForm() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const savedUsername = window.localStorage.getItem(SAVED_USERNAME_KEY);
    if (savedUsername) {
      window.queueMicrotask(() => setUsername(savedUsername));
    }
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (mode === "register" && password !== confirmPassword) {
        setError("两次输入的密码不一致。");
        return;
      }
      const response = await fetch(
        mode === "register" ? "/api/register" : "/api/login",
        {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, remember }),
        },
      );

      if (!response.ok) {
        const result = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        setError(
          result?.error ??
            (mode === "register"
              ? "暂时无法创建账号，请稍后再试。"
              : "账号或密码不正确，请重新输入。"),
        );
        return;
      }

      const session = await fetch("/api/session", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!session.ok) {
        setError("登录已通过，但浏览器没有保存登录状态。请允许此网站使用 Cookie 后重试。");
        return;
      }

      if (remember) {
        window.localStorage.setItem(SAVED_USERNAME_KEY, username.trim());
      } else {
        window.localStorage.removeItem(SAVED_USERNAME_KEY);
      }

      window.location.assign("/");
    } catch {
      setError("网络连接失败，请检查网络后再试。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="login-form" onSubmit={submit}>
      <div className="login-mode-switch" aria-label="登录或注册">
        <button
          type="button"
          className={mode === "login" ? "is-active" : ""}
          onClick={() => {
            setMode("login");
            setError("");
          }}
          aria-pressed={mode === "login"}
        >
          登录
        </button>
        <button
          type="button"
          className={mode === "register" ? "is-active" : ""}
          onClick={() => {
            setMode("register");
            setError("");
          }}
          aria-pressed={mode === "register"}
        >
          创建账号
        </button>
      </div>
      <label>
        <span>账号</span>
        <input
          name="username"
          type="text"
          autoComplete="username"
          placeholder={
            mode === "register" ? "3—24 位字母、数字或下划线" : "请输入账号"
          }
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          required
          autoFocus
        />
      </label>
      <label>
        <span>密码</span>
        <span className="password-field">
          <input
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            placeholder={mode === "register" ? "至少 8 位密码" : "请输入密码"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <button
            className="password-toggle"
            type="button"
            aria-label={showPassword ? "隐藏密码" : "显示密码"}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            {showPassword ? "隐藏" : "显示"}
          </button>
        </span>
      </label>
      {mode === "register" && (
        <label>
          <span>确认密码</span>
          <span className="password-field">
            <input
              name="confirmPassword"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="请再次输入密码"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
          </span>
        </label>
      )}
      <label className="remember-row">
        <input
          type="checkbox"
          checked={remember}
          onChange={(event) => setRemember(event.target.checked)}
        />
        <span className="remember-check" aria-hidden="true">✓</span>
        <span>
          <strong>记住账号和登录状态</strong>
          <small>此设备 90 天内无需再次输入密码</small>
        </span>
      </label>
      <p className="login-error" role="alert" aria-live="polite">{error}</p>
      <button className="login-submit" type="submit" disabled={loading}>
        {loading
          ? mode === "register"
            ? "正在创建…"
            : "正在登录…"
          : mode === "register"
            ? "创建并进入我的空间"
            : "登录"}
      </button>
      <p className="register-note">
        {mode === "register"
          ? "新账号从空白模板开始，不会看到其他人的代理、服务器或密码资料。"
          : "第一次使用？切换到“创建账号”即可拥有独立空间。"}
      </p>
    </form>
  );
}

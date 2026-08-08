import { redirect } from "next/navigation";
import { hasValidSession } from "../session";
import LoginForm from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await hasValidSession()) redirect("/");

  return (
    <main className="login-shell">
      <section className="login-card">
        <img className="login-brand" src="/icon-192.png" alt="" aria-hidden="true" />
        <p className="login-eyebrow">TIAN XIA WU DI</p>
        <h1>欢迎使用</h1>
        <p className="login-intro">
          登录自己的空间，统一管理网络资源、服务器与境外长期订阅。
        </p>
        <LoginForm />
        <p className="login-security">
          <span aria-hidden="true">●</span>
          每个账号拥有互相隔离的私人资料空间
        </p>
      </section>
    </main>
  );
}

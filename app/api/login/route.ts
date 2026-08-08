import { NextResponse } from "next/server";
import { authenticateCredentials, createSessionCookie } from "../../session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: { username?: unknown; password?: unknown; remember?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const username = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const remember = body.remember === true;
  const user = await authenticateCredentials(username, password);
  if (!user) {
    return NextResponse.json(
      { error: "账号或密码不正确" },
      {
        status: 401,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  const response = NextResponse.json({
    ok: true,
    user: { username: user.username, role: user.role },
  });
  const cookie = await createSessionCookie(user, remember);
  response.cookies.set(cookie.name, cookie.value, cookie.options);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

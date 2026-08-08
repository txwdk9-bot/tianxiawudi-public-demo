import { NextResponse } from "next/server";
import { createSessionCookie, createUserAccount } from "../../session";

export const dynamic = "force-dynamic";

function noStore(body: unknown, init?: ResponseInit) {
  return NextResponse.json(body, {
    ...init,
    headers: {
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      ...init?.headers,
    },
  });
}

export async function POST(request: Request) {
  const input = (await request.json().catch(() => null)) as {
    username?: unknown;
    password?: unknown;
    remember?: unknown;
  } | null;
  const username =
    typeof input?.username === "string" ? input.username.trim() : "";
  const password = typeof input?.password === "string" ? input.password : "";
  const remember = input?.remember !== false;
  const result = await createUserAccount(username, password);
  if (!("user" in result) || !result.user) {
    return noStore(
      { error: result.error ?? "暂时无法创建账号" },
      { status: result.error?.includes("已经存在") ? 409 : 400 },
    );
  }

  const response = noStore({
    ok: true,
    user: { username: result.user.username, role: result.user.role },
  });
  const cookie = await createSessionCookie(result.user, remember);
  response.cookies.set(cookie.name, cookie.value, cookie.options);
  return response;
}

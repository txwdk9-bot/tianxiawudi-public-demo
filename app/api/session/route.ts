import { NextResponse } from "next/server";
import { getSessionUser } from "../../session";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  const authenticated = Boolean(user);
  return NextResponse.json(
    {
      authenticated,
      user: user
        ? {
            username: user.username,
            role: user.role,
          }
        : null,
    },
    {
      status: authenticated ? 200 : 401,
      headers: { "Cache-Control": "no-store" },
    },
  );
}

import { redirect } from "next/navigation";
import Dashboard from "./dashboard-client";
import { getSessionUser } from "./session";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <Dashboard
      viewer={{
        username: user.username,
        isOwner: user.role === "owner",
      }}
    />
  );
}

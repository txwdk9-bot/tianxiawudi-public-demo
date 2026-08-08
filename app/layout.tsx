import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";
import "./control-center.css";

/* The native shell is identified from its WebView UA. This layout must not be
   reused from a desktop/static render, otherwise Android misses its lightweight
   compositor-only visual layer until the next full reload. */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host?.includes("localhost") ? "http" : "https");
  const metadataBase = new URL(
    host ? `${protocol}://${host}` : "http://localhost:3000",
  );

  return {
    metadataBase,
    title: "天下无敌",
    description: "统一管理住宅代理、ISP、VPS、VPN 与境外长期订阅的私人资源中心。",
    manifest: "/manifest.webmanifest",
    applicationName: "天下无敌",
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: "天下无敌",
    },
    icons: {
      icon: "/icon-192.png",
      shortcut: "/icon-192.png",
      apple: "/icon-192.png",
    },
    openGraph: {
      title: "天下无敌",
      description: "网络资源、服务器与境外长期订阅，一处管理。",
      type: "website",
      images: [{ url: "/app-icon-tian.png", width: 1254, height: 1254 }],
    },
    twitter: {
      card: "summary",
      title: "天下无敌",
      description: "网络资源、服务器与境外长期订阅，一处管理。",
      images: ["/app-icon-tian.png"],
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#d9915e",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const requestHeaders = await headers();
  const userAgent = requestHeaders.get("user-agent") ?? "";
  const runtimeClass = userAgent.includes("AndroidApp")
    ? "android-app-runtime"
    : undefined;

  return (
    <html className={runtimeClass} lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}

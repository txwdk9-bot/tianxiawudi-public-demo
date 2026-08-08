import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

type CloudflareRequest = Request & {
  cf?: {
    asn?: number;
    asOrganization?: string;
    country?: string;
    region?: string;
    city?: string;
    timezone?: string;
  };
};

export async function GET(request: Request) {
  const cf = (request as CloudflareRequest).cf;
  return NextResponse.json(
    {
      ip:
        request.headers.get("cf-connecting-ip") ??
        request.headers.get("cf-connecting-ipv6") ??
        "",
      countryCode: cf?.country ?? "",
      region: cf?.region ?? "",
      city: cf?.city ?? "",
      timezone: cf?.timezone ?? "",
      asn: typeof cf?.asn === "number" ? `AS${cf.asn}` : "",
      organization: cf?.asOrganization ?? "",
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

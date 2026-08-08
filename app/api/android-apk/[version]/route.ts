import { env } from "cloudflare:workers";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ version: string }> },
) {
  const { version } = await params;
  if (!/^[1-9]\d{0,8}$/.test(version)) {
    return Response.json(
      { error: "安装包版本不正确" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const object = await env.WALLPAPERS?.get(
    `releases/android/tianxiawudi-${version}.apk`,
  );
  if (!object) {
    return Response.json(
      { error: "安装包不存在或尚未发布" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (object.size < 1 || object.size > 500 * 1024 * 1024) {
    return Response.json(
      { error: "安装包大小不正确" },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      },
    );
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set(
    "Content-Type",
    "application/vnd.android.package-archive",
  );
  headers.set(
    "Content-Disposition",
    `attachment; filename="tianxiawudi-${version}.apk"`,
  );
  headers.set("Content-Length", String(object.size));
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "public, max-age=3600, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  headers.set("Accept-Ranges", "bytes");

  const range = request.headers.get("Range");
  if (!range) return new Response(object.body, { headers });

  if (range.length > 80) {
    return new Response(null, {
      status: 416,
      headers: {
        "Cache-Control": "no-store",
        "Content-Range": `bytes */${object.size}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const match = /^bytes=(\d+)-(\d*)$/.exec(range);
  if (!match) {
    return new Response(null, {
      status: 416,
      headers: {
        "Cache-Control": "no-store",
        "Content-Range": `bytes */${object.size}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const start = Number.parseInt(match[1], 10);
  const requestedEnd = match[2]
    ? Number.parseInt(match[2], 10)
    : object.size - 1;
  const end = Math.min(requestedEnd, object.size - 1);
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start > end ||
    start >= object.size
  ) {
    return new Response(null, {
      status: 416,
      headers: {
        "Cache-Control": "no-store",
        "Content-Range": `bytes */${object.size}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const partial = await env.WALLPAPERS.get(
    `releases/android/tianxiawudi-${version}.apk`,
    { range: { offset: start, length: end - start + 1 } },
  );
  if (!partial) {
    return new Response(null, {
      status: 404,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  headers.set("Content-Range", `bytes ${start}-${end}/${object.size}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(partial.body, { status: 206, headers });
}

import { env } from "cloudflare:workers";
import { WALLPAPERS } from "../../../wallpapers";
import { hasValidSession } from "../../../session";

export const dynamic = "force-dynamic";

const MAX_WALLPAPER_BYTES = 32 * 1024 * 1024;

const WALLPAPER_BY_FILE = new Map<string, (typeof WALLPAPERS)[number]>(
  WALLPAPERS.map((wallpaper) => [wallpaper.filename, wallpaper]),
);

function responseHeaders(contentType = "image/webp") {
  return {
    "Cache-Control": "private, max-age=86400, stale-while-revalidate=604800",
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
  };
}

async function readLimitedImage(response: Response) {
  const contentType = (response.headers.get("content-type") ?? "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (!contentType.startsWith("image/")) return null;

  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (
    (declaredLength &&
      (!Number.isSafeInteger(declaredLength) ||
        declaredLength > MAX_WALLPAPER_BYTES)) ||
    !response.body
  ) {
    await response.body?.cancel();
    return null;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_WALLPAPER_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  if (total === 0) return null;

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { body, contentType };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  if (!(await hasValidSession())) {
    return Response.json({ error: "请先登录" }, { status: 401 });
  }

  const { name } = await params;
  if (!/^\d{3}\.webp$/.test(name)) {
    return Response.json({ error: "图片编号不正确" }, { status: 400 });
  }

  const wallpaper = WALLPAPER_BY_FILE.get(name);
  if (!wallpaper) {
    return Response.json({ error: "图片不存在" }, { status: 404 });
  }

  const key = `wallpapers/${name}`;
  const bucket = env.WALLPAPERS;
  if (bucket) {
    const object = await bucket.get(key);
    if (object) {
      const headers = new Headers(responseHeaders());
      object.writeHttpMetadata(headers);
      headers.set("ETag", object.httpEtag);
      return new Response(object.body, { headers });
    }
  }

  const source = await fetch(wallpaper.imageUrl, {
    headers: { Accept: "image/avif,image/webp,image/*" },
  });
  if (!source.ok) {
    return Response.json({ error: "图片暂时不可用" }, { status: 502 });
  }

  const image = await readLimitedImage(source);
  if (!image) {
    return Response.json(
      { error: "图片格式不正确或文件过大" },
      { status: 502 },
    );
  }
  if (bucket) {
    await bucket.put(key, image.body, {
      httpMetadata: { contentType: image.contentType },
      customMetadata: {
        source: wallpaper.sourceUrl,
        title: wallpaper.title,
      },
    });
  }

  return new Response(image.body, {
    headers: responseHeaders(image.contentType),
  });
}

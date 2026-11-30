import { getApiEndpoint, isAllowedMediaUrl } from "@/lib/terabox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const API_ACTIONS = new Set(["master_m3u8", "m3u8", "segment", "stream"]);
const SEGMENT_EXTENSIONS = new Set(["m3u8", "ts", "m4s", "mp4", "m4a", "aac", "key", "vtt"]);

type TargetResult = { url: URL; kind: "api" | "media" };

function isApiTarget(url: URL, endpoint: URL): boolean {
  return url.origin === endpoint.origin && url.pathname === endpoint.pathname;
}

function validateApiTarget(url: URL): boolean {
  const action = url.searchParams.get("action") || "";
  const token = url.searchParams.get("token") || "";
  if (!API_ACTIONS.has(action) || token.length < 16 || token.length > 8_000) return false;

  if (action === "segment") {
    const rawMediaUrl = url.searchParams.get("url");
    if (!rawMediaUrl) return false;
    try {
      if (!isAllowedMediaUrl(new URL(rawMediaUrl))) return false;
    } catch {
      return false;
    }
  }

  const quality = url.searchParams.get("quality");
  if (quality && !/^(?:auto|\d{3,4}p)$/.test(quality)) return false;
  return true;
}

function resolveTarget(raw: string, endpoint: URL): TargetResult | null {
  if (!raw || raw.length > 12_000) return null;

  let url: URL;
  try {
    url = new URL(raw, endpoint);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" || url.username || url.password || url.hash) return null;
  if (isApiTarget(url, endpoint)) {
    return validateApiTarget(url) ? { url, kind: "api" } : null;
  }

  // Only allow HLS/media resources on the provider's known delivery domains.
  const extension = url.pathname.split(".").pop()?.toLowerCase() || "";
  if (!isAllowedMediaUrl(url) || !SEGMENT_EXTENSIONS.has(extension)) return null;
  return { url, kind: "media" };
}

function localTarget(url: URL, endpoint: URL): string | null {
  if (isApiTarget(url, endpoint)) {
    if (!validateApiTarget(url)) return null;
    return `/api/playback?target=${encodeURIComponent(`${url.pathname}${url.search}`)}`;
  }
  if (!isAllowedMediaUrl(url)) return null;
  const extension = url.pathname.split(".").pop()?.toLowerCase() || "";
  if (!SEGMENT_EXTENSIONS.has(extension)) return null;
  return `/api/playback?target=${encodeURIComponent(url.toString())}`;
}

function rewritePlaylist(text: string, baseUrl: URL, endpoint: URL): string {
  const rewrite = (resource: string): string => {
    try {
      const resolved = new URL(resource, baseUrl);
      return localTarget(resolved, endpoint) || resource;
    } catch {
      return resource;
    }
  };

  return text.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith("#")) {
      return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${rewrite(uri)}"`);
    }
    return rewrite(trimmed);
  }).join("\n");
}

async function fetchWithSafeRedirects(initialUrl: URL, headers: HeadersInit, method: string): Promise<Response> {
  const endpoint = getApiEndpoint();
  let currentUrl = initialUrl;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await fetch(currentUrl, {
      method,
      headers,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(55_000),
    });

    if (response.status < 300 || response.status >= 400) return response;
    const location = response.headers.get("location");
    if (!location) return response;

    let nextUrl: URL;
    try {
      nextUrl = new URL(location, currentUrl);
    } catch {
      return new Response("Invalid upstream redirect", { status: 502 });
    }

    if (nextUrl.protocol !== "https:" || nextUrl.username || nextUrl.password || nextUrl.hash) {
      return new Response("Blocked upstream redirect", { status: 502 });
    }
    const isAllowed = isApiTarget(nextUrl, endpoint) || isAllowedMediaUrl(nextUrl);
    if (!isAllowed) return new Response("Blocked upstream redirect", { status: 502 });
    currentUrl = nextUrl;
  }

  return new Response("Too many upstream redirects", { status: 502 });
}

async function handlePlayback(request: Request): Promise<Response> {
  let endpoint: URL;
  try {
    endpoint = getApiEndpoint();
  } catch {
    return Response.json({ error: "The streaming endpoint is not configured correctly." }, { status: 500 });
  }

  const requestUrl = new URL(request.url);
  const target = resolveTarget(requestUrl.searchParams.get("target") || "", endpoint);
  if (!target) {
    return Response.json({ error: "That playback resource is not allowed." }, { status: 400 });
  }

  const requestHeaders = new Headers({
    Accept: request.headers.get("accept") || "*/*",
    "User-Agent": "TerraPlay/1.0",
    Referer: new URL("/terabox-player-online/", endpoint.origin).toString(),
  });
  const range = request.headers.get("range");
  const ifRange = request.headers.get("if-range");
  if (range) requestHeaders.set("Range", range);
  if (ifRange) requestHeaders.set("If-Range", ifRange);

  try {
    const upstream = await fetchWithSafeRedirects(target.url, requestHeaders, request.method);
    const contentType = upstream.headers.get("content-type") || "application/octet-stream";
    const isCacheableSegment = upstream.ok && (
      target.kind === "media" || target.url.searchParams.get("action") === "segment"
    );
    const responseHeaders = new Headers({
      "Content-Type": contentType,
      // A short browser-private cache avoids repeat segment fetches without sharing signed media at the edge.
      "Cache-Control": isCacheableSegment ? "private, max-age=120" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });

    for (const header of ["content-range", "accept-ranges", "last-modified", "etag"]) {
      const value = upstream.headers.get(header);
      if (value) responseHeaders.set(header, value);
    }

    const isPlaylist = /mpegurl|vnd\.apple\.mpegurl|playlist/i.test(contentType);
    if (request.method === "HEAD") {
      return new Response(null, { status: upstream.status, headers: responseHeaders });
    }

    if (isPlaylist) {
      const text = await upstream.text();
      return new Response(rewritePlaylist(text, target.url, endpoint), {
        status: upstream.status,
        headers: responseHeaders,
      });
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return Response.json({ error: "The video source took too long to respond." }, { status: 504 });
    }
    return Response.json({ error: "The video source could not be reached." }, { status: 502 });
  }
}

export async function GET(request: Request): Promise<Response> {
  return handlePlayback(request);
}

export async function HEAD(request: Request): Promise<Response> {
  return handlePlayback(request);
}

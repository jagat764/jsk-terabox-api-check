import { getApiEndpoint, normalizeVideo, validateShareUrl } from "@/lib/terabox";
import type { LibraryData, VideoFile } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function safeTitle(value: unknown): string {
  if (typeof value !== "string") return "Shared videos";
  const title = value.trim().slice(0, 120);
  return title || "Shared videos";
}

function safeCount(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

function jsonError(message: string, status: number): Response {
  return Response.json({ success: false, error: message }, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request): Promise<Response> {
  let shareUrl: string;
  try {
    const rawBody = await request.text();
    if (rawBody.length > 8_192) return jsonError("The request is too large.", 413);
    const body: unknown = JSON.parse(rawBody);
    shareUrl = validateShareUrl(record(body)?.shareUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Please check the share link and try again.";
    return jsonError(message, 400);
  }

  try {
    const apiEndpoint = getApiEndpoint();
    const resolveUrl = new URL(apiEndpoint);
    resolveUrl.searchParams.set("action", "resolve");
    resolveUrl.searchParams.set("url", shareUrl);

    const upstream = await fetch(resolveUrl, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
      headers: {
        Accept: "application/json",
        "User-Agent": "TerraPlay/1.0",
        Referer: new URL("/terabox-player-online/", apiEndpoint.origin).toString(),
      },
    });

    if (!upstream.ok) {
      return jsonError("The link service could not resolve that share right now. Try again in a moment.", 502);
    }

    let payload: unknown;
    try {
      payload = await upstream.json();
    } catch {
      return jsonError("The link service returned an unreadable response.", 502);
    }

    const root = record(payload);
    const data = record(root?.data);
    if (root?.success !== true || !data) {
      return jsonError("No playable videos were found for that share link.", 404);
    }

    const rawFiles = Array.isArray(data.files) ? data.files : [];
    const candidates = data.file ? [data.file, ...rawFiles] : rawFiles;
    const files: VideoFile[] = [];
    const seen = new Set<string>();

    candidates.forEach((candidate, index) => {
      const video = normalizeVideo(candidate, index);
      if (!video || seen.has(video.id)) return;
      seen.add(video.id);
      files.push(video);
    });

    if (files.length === 0) {
      return jsonError("No playable video files were returned for that share link.", 404);
    }

    const activeRecord = record(data.active_file) || record(data.file);
    const activeId = typeof activeRecord?.fs_id === "string" ? activeRecord.fs_id : null;
    let canonicalUrl = shareUrl;
    if (typeof data.canonical_url === "string") {
      try {
        canonicalUrl = validateShareUrl(data.canonical_url);
      } catch {
        // Keep the validated link supplied by the viewer if the API's canonical URL is not a share URL.
      }
    }

    const result: LibraryData = {
      title: safeTitle(data.title),
      canonicalUrl,
      totalFiles: safeCount(data.total_files, files.length),
      totalVideos: safeCount(data.total_videos, files.length),
      activeFileId: activeId,
      files,
    };

    return Response.json({ success: true, data: result }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return jsonError("The link service took too long to respond. Please try again.", 504);
    }
    return jsonError("Could not reach the streaming link service. Please try again shortly.", 502);
  }
}

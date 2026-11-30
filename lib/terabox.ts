import type { QualityOption, VideoFile } from "@/lib/types";

export const DEFAULT_API_ENDPOINT = "https://teravideo.in/terabox-api/api.php";

const SHARE_HOSTS = [
  "terabox.com",
  "1024terabox.com",
  "teraboxapp.com",
  "teraboxlink.com",
  "4funbox.com",
  "freeterabox.com",
];

const MEDIA_HOSTS = [
  "teravideo.in",
  "freeterabox.com",
  "1024tera.com",
  "1024terabox.com",
  "terabox.com",
  "baidupcs.com",
  "baidu.com",
  "bdstatic.com",
];

const VIDEO_EXTENSIONS = new Set(["mp4", "m4v", "mkv", "mov", "webm", "avi", "ts"]);
const API_ACTIONS = new Set(["master_m3u8", "m3u8", "segment", "stream"]);

export function isHostInRoots(hostname: string, roots: string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return roots.some((root) => host === root || host.endsWith(`.${root}`));
}

export function getApiEndpoint(): URL {
  const endpoint = new URL(process.env.TERABOX_API_BASE || DEFAULT_API_ENDPOINT);
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) {
    throw new Error("The streaming API must use a secure HTTPS endpoint.");
  }
  return endpoint;
}

export function validateShareUrl(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error("Paste a TeraBox share link to continue.");
  }
  if (value.length > 2048) {
    throw new Error("That share link is too long.");
  }

  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("That does not look like a complete share link.");
  }

  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Use a secure TeraBox share link that begins with https://.");
  }
  if (!isHostInRoots(url.hostname, SHARE_HOSTS)) {
    throw new Error("Use a share link from TeraBox or one of its supported share domains.");
  }

  url.hash = "";
  return url.toString();
}

export function isAllowedMediaUrl(url: URL): boolean {
  return url.protocol === "https:" && !url.username && !url.password && isHostInRoots(url.hostname, MEDIA_HOSTS);
}

export function localPlaybackUrl(resource: unknown): string | null {
  if (typeof resource !== "string" || resource.length > 10_000) return null;

  try {
    const apiEndpoint = getApiEndpoint();
    const candidate = new URL(resource, apiEndpoint);
    if (
      candidate.origin !== apiEndpoint.origin ||
      candidate.pathname !== apiEndpoint.pathname ||
      candidate.username ||
      candidate.password ||
      candidate.hash
    ) {
      return null;
    }

    const action = candidate.searchParams.get("action") || "";
    const token = candidate.searchParams.get("token") || "";
    if (!API_ACTIONS.has(action) || token.length < 16 || token.length > 8_000) return null;

    return `/api/playback?target=${encodeURIComponent(`${candidate.pathname}${candidate.search}`)}`;
  } catch {
    return null;
  }
}

export function sanitizeThumbnail(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 4_096) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !isHostInRoots(url.hostname, ["1024tera.com", "1024terabox.com", "terabox.com"])) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

function cleanString(value: unknown, maxLength = 180): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes < 0) return "Size unavailable";
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1_000))} KB`;
  const mb = bytes / 1_000_000;
  if (mb < 1_000) return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
  return `${(mb / 1_000).toFixed(1)} GB`;
}

function normalizeQualities(value: unknown): QualityOption[] {
  if (!Array.isArray(value)) return [{ label: "Auto", value: "auto", resolution: "Adaptive" }];

  const options = value.flatMap((entry): QualityOption[] => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    const optionValue = cleanString(item.value, 12).toLowerCase();
    if (optionValue !== "auto" && !/^\d{3,4}p$/.test(optionValue)) return [];
    return [
      {
        label: cleanString(item.label, 36) || (optionValue === "auto" ? "Auto" : optionValue.toUpperCase()),
        value: optionValue,
        resolution: cleanString(item.resolution, 24) || (optionValue === "auto" ? "Adaptive" : optionValue),
      },
    ];
  });

  const withAuto = options.some((option) => option.value === "auto")
    ? options
    : [{ label: "Auto", value: "auto", resolution: "Adaptive" }, ...options];
  return withAuto.slice(0, 8);
}

export function normalizeVideo(value: unknown, fallbackIndex: number): VideoFile | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const name = cleanString(item.name, 240);
  if (!name) return null;

  const extension = name.split(".").pop()?.toLowerCase() || "";
  if (!VIDEO_EXTENSIONS.has(extension)) return null;

  const masterUrl = localPlaybackUrl(item.masterUrl);
  const hlsUrl = localPlaybackUrl(item.hlsUrl);
  const streamUrl = localPlaybackUrl(item.streamUrl);
  if (!masterUrl && !hlsUrl && !streamUrl) return null;

  const rawId = cleanString(item.fs_id, 100);
  const size = typeof item.size === "number" && Number.isFinite(item.size) ? item.size : null;
  const duration = typeof item.duration === "number" && Number.isFinite(item.duration) && item.duration > 0
    ? item.duration
    : null;

  return {
    id: rawId || `${name.toLowerCase()}-${fallbackIndex}`,
    name,
    size,
    sizeFormatted: cleanString(item.sizeFormatted, 32) || formatBytes(size),
    duration,
    durationFormatted: cleanString(item.durationFormatted, 32) || "Duration unavailable",
    thumbnail: sanitizeThumbnail(item.thumbnail),
    folderPath: cleanString(item.folder_path, 180),
    isNested: item.is_nested === true,
    qualities: normalizeQualities(item.qualities),
    masterUrl,
    hlsUrl,
    streamUrl,
  };
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type Hls from "hls.js";
import {
  Captions,
  ChevronDown,
  Film,
  Gauge,
  Maximize2,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
} from "lucide-react";
import type { QualityOption, VideoFile } from "@/lib/types";

type Props = {
  file: VideoFile;
  quality: string;
  onQualityChange: (value: string) => void;
  playbackRate: number;
  onPlaybackRateChange: (value: number) => void;
  startAt: number;
  shouldAutoplay: boolean;
  onAutoplayHandled: () => void;
  onProgress: (currentTime: number, duration: number) => void;
  onEnded: () => void;
  onPrevious: () => void;
  onNext: () => void;
  canPrevious: boolean;
  canNext: boolean;
  theaterMode: boolean;
  onToggleTheater: () => void;
};

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

function sourceForQuality(file: VideoFile, quality: string): string | null {
  if (quality === "auto") return file.masterUrl || file.hlsUrl || file.streamUrl;

  const preferred = file.hlsUrl || file.masterUrl || file.streamUrl;
  if (!preferred) return null;

  try {
    const local = new URL(preferred, "https://terraplay.invalid");
    const target = local.searchParams.get("target");
    if (!target) return preferred;

    const upstream = new URL(target, "https://teravideo.in");
    if (upstream.searchParams.get("action") === "m3u8") {
      upstream.searchParams.set("quality", quality);
      local.searchParams.set("target", `${upstream.pathname}${upstream.search}`);
      return `${local.pathname}${local.search}`;
    }
  } catch {
    return preferred;
  }
  return preferred;
}

function qualityOptions(file: VideoFile): QualityOption[] {
  const options = file.qualities.length > 0 ? file.qualities : [];
  if (options.some((option) => option.value === "auto")) return options;
  return [{ label: "Auto", value: "auto", resolution: "Adaptive" }, ...options];
}

export function VideoPlayer({
  file,
  quality,
  onQualityChange,
  playbackRate,
  onPlaybackRateChange,
  startAt,
  shouldAutoplay,
  onAutoplayHandled,
  onProgress,
  onEnded,
  onPrevious,
  onNext,
  canPrevious,
  canNext,
  theaterMode,
  onToggleTheater,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const previousFileIdRef = useRef<string | null>(null);
  const progressFlushRef = useRef(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [playerError, setPlayerError] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const [subtitlesAvailable, setSubtitlesAvailable] = useState(false);
  const wasPlayingRef = useRef(false);
  const latestStartAtRef = useRef(startAt);
  const autoplayRef = useRef(shouldAutoplay);

  useEffect(() => { latestStartAtRef.current = startAt; }, [startAt]);
  useEffect(() => { autoplayRef.current = shouldAutoplay; }, [shouldAutoplay]);

  const sourceUrl = useMemo(() => sourceForQuality(file, quality), [file, quality]);
  const options = useMemo(() => qualityOptions(file), [file]);

  const playVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    void video.play().catch(() => {
      setPlayerError("Playback was blocked by the browser. Press play once more to continue.");
    });
  }, []);

  const togglePictureInPicture = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled && video.requestPictureInPicture) {
        await video.requestPictureInPicture();
      }
    } catch {
      setPlayerError("Picture-in-picture is not available in this browser.");
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await stage.requestFullscreen();
      }
    } catch {
      setPlayerError("Fullscreen is not available in this browser.");
    }
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !sourceUrl) {
      setPlayerError("There is no playable stream for this video.");
      setIsLoading(false);
      return;
    }

    let disposed = false;
    let hls: Hls | null = null;
    let fallbackUsed = false;
    let resumeAfterFallback = false;
    let recoveries = 0;
    let readinessTimer: number | null = null;
    let stallTimer: number | null = null;
    const isSameFile = previousFileIdRef.current === file.id;
    const previousTime = isSameFile ? video.currentTime : latestStartAtRef.current;
    let resumeTime = previousTime;
    const wasPlaying = isSameFile ? wasPlayingRef.current : autoplayRef.current;
    previousFileIdRef.current = file.id;

    setPlayerError("");
    setIsLoading(true);
    setIsBuffering(false);
    setSubtitlesAvailable(false);

    const setUpDirectSource = (url: string) => {
      video.src = url;
      video.load();
    };

    const clearReadinessTimer = () => {
      if (readinessTimer !== null) window.clearTimeout(readinessTimer);
      readinessTimer = null;
    };

    const clearStallTimer = () => {
      if (stallTimer !== null) window.clearTimeout(stallTimer);
      stallTimer = null;
    };

    const clearPlaybackTimers = () => {
      clearReadinessTimer();
      clearStallTimer();
    };

    function scheduleReadinessTimeout() {
      clearReadinessTimer();
      readinessTimer = window.setTimeout(() => {
        readinessTimer = null;
        const activeVideo = videoRef.current;
        if (disposed || !activeVideo || activeVideo.readyState >= HTMLMediaElement.HAVE_METADATA) return;
        if (switchToDirectSource("Adaptive playback did not start. Trying the compatible stream…")) return;
        setIsLoading(false);
        setIsBuffering(false);
        setPlayerError("The stream did not start responding. Check the share link or your connection, then retry.");
      }, 22_000);
    }

    function switchToDirectSource(message: string): boolean {
      const activeVideo = videoRef.current;
      if (fallbackUsed || !file.streamUrl || file.streamUrl === sourceUrl || !activeVideo) return false;
      resumeAfterFallback = resumeAfterFallback || wasPlaying || (!activeVideo.paused && !activeVideo.ended);
      if (Number.isFinite(activeVideo.currentTime) && activeVideo.currentTime > resumeTime) resumeTime = activeVideo.currentTime;
      fallbackUsed = true;
      clearPlaybackTimers();
      hls?.destroy();
      hls = null;
      hlsRef.current = null;
      setPlayerError(message);
      setIsLoading(true);
      setIsBuffering(false);
      setUpDirectSource(file.streamUrl);
      scheduleReadinessTimeout();
      return true;
    }

    const restorePlayback = () => {
      if (disposed) return;
      clearReadinessTimer();
      if (Number.isFinite(video.duration) && video.duration > 0 && resumeTime > 5 && resumeTime < video.duration - 4) {
        video.currentTime = resumeTime;
      }
      setPlayerError("");
      setIsLoading(false);
      setIsBuffering(false);
      if (wasPlaying || resumeAfterFallback || wasPlayingRef.current) {
        wasPlayingRef.current = true;
        void video.play().then(onAutoplayHandled).catch(() => {
          // The browser may require a direct tap; the play affordance remains visible.
        });
      }
    };

    const onVideoError = () => {
      if (disposed) return;
      clearPlaybackTimers();
      setIsBuffering(false);
      if (switchToDirectSource("Adaptive playback failed. Switching to the compatible stream…")) return;
      setIsLoading(false);
      setPlayerError("This stream could not be opened. The share link may have expired—resolve it again to refresh it.");
    };

    const onCanPlay = () => {
      clearPlaybackTimers();
      setIsLoading(false);
      setIsBuffering(false);
    };

    const onStalled = () => {
      if (video.paused || video.ended || stallTimer !== null) return;
      stallTimer = window.setTimeout(() => {
        stallTimer = null;
        const activeVideo = videoRef.current;
        if (disposed || !activeVideo || activeVideo.paused || activeVideo.ended || activeVideo.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return;
        if (switchToDirectSource("The stream stalled. Trying the compatible playback source…")) return;
        setIsLoading(false);
        setIsBuffering(false);
        setPlayerError("The video source stopped sending data. Check your connection or retry the stream.");
      }, 18_000);
    };

    const onPlaying = () => {
      clearPlaybackTimers();
      setPlayerError("");
      setIsLoading(false);
      setIsBuffering(false);
    };

    const onPause = () => clearStallTimer();

    video.addEventListener("loadedmetadata", restorePlayback);
    video.addEventListener("canplay", onCanPlay);
    video.addEventListener("waiting", onStalled);
    video.addEventListener("stalled", onStalled);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("pause", onPause);
    video.addEventListener("error", onVideoError);
    scheduleReadinessTimeout();

    const setup = async () => {
      try {
        const hlsModule = await import("hls.js");
        if (disposed) return;
        const HlsConstructor = hlsModule.default;
        const hasHls = Boolean(file.masterUrl || file.hlsUrl);

        if (hasHls && HlsConstructor.isSupported()) {
          hls = new HlsConstructor({
            enableWorker: true,
            lowLatencyMode: false,
            startLevel: -1,
            capLevelToPlayerSize: true,
            // Avoid speculative downloads before playback and keep initial startup light.
            startFragPrefetch: false,
            // Bound forward/back buffers to prevent unnecessary downloading and memory pressure.
            maxBufferLength: 24,
            maxMaxBufferLength: 45,
            maxBufferSize: 30_000_000,
            backBufferLength: 15,
            maxBufferHole: 0.5,
            // Favor a sustainable rendition instead of repeatedly switching up and stalling.
            abrEwmaDefaultEstimate: 500_000,
            abrBandWidthFactor: 0.85,
            abrBandWidthUpFactor: 0.65,
          });
          hlsRef.current = hls;
          hls.on(HlsConstructor.Events.MEDIA_ATTACHED, () => {
            if (!disposed) hls?.loadSource(sourceUrl);
          });
          hls.on(HlsConstructor.Events.MANIFEST_PARSED, () => {
            if (!disposed) setIsLoading(false);
          });
          hls.on(HlsConstructor.Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
            if (!disposed) setSubtitlesAvailable(data.subtitleTracks.length > 0);
          });
          hls.on(HlsConstructor.Events.ERROR, (_event, data) => {
            if (disposed || !data.fatal) return;
            if (data.type === HlsConstructor.ErrorTypes.NETWORK_ERROR && recoveries < 1) {
              recoveries += 1;
              hls?.startLoad();
              return;
            }
            if (data.type === HlsConstructor.ErrorTypes.MEDIA_ERROR && recoveries < 2) {
              recoveries += 1;
              hls?.recoverMediaError();
              return;
            }
            onVideoError();
          });
          hls.attachMedia(video);
          return;
        }

        if (hasHls && video.canPlayType("application/vnd.apple.mpegurl")) {
          setUpDirectSource(sourceUrl);
          return;
        }

        const directSource = file.streamUrl || sourceUrl;
        setUpDirectSource(directSource);
      } catch {
        if (disposed) return;
        const directSource = file.streamUrl || sourceUrl;
        setUpDirectSource(directSource);
      }
    };

    void setup();

    return () => {
      disposed = true;
      clearPlaybackTimers();
      video.removeEventListener("loadedmetadata", restorePlayback);
      video.removeEventListener("canplay", onCanPlay);
      video.removeEventListener("waiting", onStalled);
      video.removeEventListener("stalled", onStalled);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("error", onVideoError);
      hls?.destroy();
      if (hlsRef.current === hls) hlsRef.current = null;
      if (!video.paused) wasPlayingRef.current = true;
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [file.id, file.masterUrl, file.hlsUrl, file.streamUrl, onAutoplayHandled, sourceUrl, retryKey]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        target?.closest("input, textarea, select, button, [role='button']")
      ) return;

      const video = videoRef.current;
      if (!video) return;
      if (event.code === "Space") {
        event.preventDefault();
        if (video.paused) playVideo();
        else video.pause();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 10);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        video.currentTime = Math.max(0, video.currentTime - 10);
      } else if (event.key.toLowerCase() === "f") {
        event.preventDefault();
        void toggleFullscreen();
      } else if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        video.muted = !video.muted;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [playVideo, toggleFullscreen]);

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    const now = Date.now();
    if (now - progressFlushRef.current < 8_000 && video.currentTime < video.duration - 5) return;
    progressFlushRef.current = now;
    onProgress(video.currentTime, Number.isFinite(video.duration) ? video.duration : 0);
  };

  const handleQualityChange = (value: string) => {
    onQualityChange(value);
  };

  return (
    <div className={`video-player ${theaterMode ? "video-player-theater" : ""}`}>
      <div className="video-stage" ref={stageRef}>
        <video
          ref={videoRef}
          className="video-element"
          controls
          playsInline
          preload="metadata"
          poster={file.thumbnail || undefined}
          onPlay={() => {
            setIsPlaying(true);
            wasPlayingRef.current = true;
            setPlayerError("");
            onAutoplayHandled();
          }}
          onPause={() => {
            setIsPlaying(false);
            wasPlayingRef.current = false;
            setIsBuffering(false);
          }}
          onLoadedMetadata={() => setIsLoading(false)}
          onCanPlay={() => {
            setIsLoading(false);
            setIsBuffering(false);
          }}
          onWaiting={() => {
            const video = videoRef.current;
            if (video && !video.paused && !video.ended) setIsBuffering(true);
          }}
          onPlaying={() => {
            setIsLoading(false);
            setIsBuffering(false);
          }}
          onTimeUpdate={handleTimeUpdate}
          onEnded={onEnded}
        />

        {(isLoading || isBuffering) && !playerError && (
          <div className={`video-loading ${isBuffering ? "video-buffering" : ""}`} aria-live="polite">
            <span className="loading-ring" />
            <span>{isBuffering ? "Buffering — catching up…" : "Preparing your stream…"}</span>
          </div>
        )}

        {playerError && (
          <div className="video-message" role="status">
            <span className="video-message-icon"><RotateCcw size={19} /></span>
            <p>{playerError}</p>
            <button className="button button-quiet button-small" type="button" onClick={() => setRetryKey((key) => key + 1)}>
              <RotateCcw size={14} /> Retry stream
            </button>
          </div>
        )}

        {!isPlaying && !isLoading && !playerError && (
          <button className="center-play" type="button" onClick={playVideo} aria-label={`Play ${file.name}`}>
            <Play size={24} fill="currentColor" />
          </button>
        )}

        <div className="stage-corner-tools">
          <button className="stage-icon-button" type="button" onClick={() => void togglePictureInPicture()} aria-label="Picture in picture" title="Picture in picture">
            <PictureInPicture2 size={17} />
          </button>
          <button className="stage-icon-button" type="button" onClick={() => void toggleFullscreen()} aria-label="Toggle fullscreen" title="Fullscreen">
            <Maximize2 size={16} />
          </button>
        </div>
      </div>

      <div className="player-controls-row">
        <div className="player-transport" aria-label="Playback navigation">
          <button className="control-icon" type="button" onClick={onPrevious} disabled={!canPrevious} aria-label="Previous video" title="Previous video">
            <RotateCcw size={15} />
          </button>
          <span className="transport-label">Queue</span>
          <button className="control-icon" type="button" onClick={onNext} disabled={!canNext} aria-label="Next video" title="Next video">
            <RotateCw size={15} />
          </button>
        </div>

        <div className="player-control-options">
          {subtitlesAvailable && (
            <span className="caption-hint" title="Subtitles are available through the video controls">
              <Captions size={15} /> CC
            </span>
          )}

          <label className="compact-select quality-select" title="Stream quality">
            <Settings2 size={14} />
            <select value={quality} onChange={(event) => handleQualityChange(event.target.value)} aria-label="Stream quality">
              {options.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </label>

          <label className="compact-select speed-select" title="Playback speed">
            <Gauge size={14} />
            <select value={playbackRate} onChange={(event) => onPlaybackRateChange(Number(event.target.value))} aria-label="Playback speed">
              {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
            </select>
            <ChevronDown size={13} aria-hidden="true" />
          </label>

          <button className={`control-icon ${theaterMode ? "control-icon-active" : ""}`} type="button" onClick={onToggleTheater} aria-label="Toggle theater mode" title="Theater mode">
            <Film size={15} />
          </button>
        </div>
      </div>

      <div className="keyboard-hint">
        <span><kbd>Space</kbd> play / pause</span>
        <span><kbd>←</kbd><kbd>→</kbd> seek 10s</span>
        <span><kbd>F</kbd> fullscreen</span>
        <span><kbd>M</kbd> mute</span>
      </div>
    </div>
  );
}

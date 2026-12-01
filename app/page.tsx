"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowDownAZ,
  ArrowRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  Cloud,
  Copy,
  FileVideo2,
  Film,
  HardDrive,
  Heart,
  History,
  Link2,
  LoaderCircle,
  LockKeyhole,
  Menu,
  Moon,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  TriangleAlert,
  X,
  Zap,
} from "lucide-react";
import { VideoPlayer } from "@/app/components/video-player";
import type { LibraryData, RecentSession, ResumeEntry, SavedVideo, VideoFile } from "@/lib/types";

const STORAGE = {
  recent: "terraplay:recent:v1",
  saved: "terraplay:saved:v1",
  resume: "terraplay:resume:v1",
  autoNext: "terraplay:auto-next:v1",
  theme: "terraplay:theme:v1",
};

type ViewName = "player" | "saved" | "history";
type SortName = "name" | "size" | "duration";

type ResolveResult = {
  success?: boolean;
  error?: string;
  data?: LibraryData;
};

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

function prettyCount(count: number): string {
  return `${count.toLocaleString()} ${count === 1 ? "video" : "videos"}`;
}

function resumeKey(shareUrl: string, fileId: string): string {
  return `${shareUrl}::${fileId}`;
}

function displayDomain(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return "share link";
  }
}

function timeLabel(timestamp: number): string {
  const elapsed = Math.max(0, Date.now() - timestamp);
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-state-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

function CreatorCredit({ placement }: { placement: "brand" | "footer" }) {
  return (
    <a
      className={`creator-credit creator-credit-${placement}`}
      href="https://t.me/noob_jsk"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Noob_JSK on Telegram, opens in a new tab"
      title="Connect with Noob_JSK on Telegram"
    >
      <span className="creator-credit-label">{placement === "footer" ? "Created by" : "by"}</span>
      <span className="creator-credit-name">Noob_JSK</span>
      <span className="creator-credit-spark" aria-hidden="true">✦</span>
    </a>
  );
}

function Brand() {
  return (
    <div className="brand-lockup">
      <Link className="brand-home-link" href="/" aria-label="TerraPlay home">
        <span className="brand-mark"><Play size={19} fill="currentColor" strokeWidth={1.8} /></span>
        <span className="brand-name">terra<span>play</span></span>
      </Link>
      <CreatorCredit placement="brand" />
    </div>
  );
}

export default function HomePage() {
  const [view, setView] = useState<ViewName>("player");
  const [shareInput, setShareInput] = useState("");
  const [library, setLibrary] = useState<LibraryData | null>(null);
  const [activeFile, setActiveFile] = useState<VideoFile | null>(null);
  const [recent, setRecent] = useState<RecentSession[]>([]);
  const [saved, setSaved] = useState<SavedVideo[]>([]);
  const [resumeMap, setResumeMap] = useState<Record<string, ResumeEntry>>({});
  const [quality, setQuality] = useState("auto");
  const [playbackRate, setPlaybackRate] = useState(1);
  const [autoNext, setAutoNext] = useState(true);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [searchText, setSearchText] = useState("");
  const [sortBy, setSortBy] = useState<SortName>("name");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [isResolving, setIsResolving] = useState(false);
  const [showNewLink, setShowNewLink] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);
  const [shouldAutoplay, setShouldAutoplay] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeRequestRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 2_700);
  }, []);

  const resolveShare = useCallback(async (shareUrl: string, preferredFileId?: string) => {
    const cleanedUrl = shareUrl.trim();
    if (!cleanedUrl) {
      setError("Paste a share link before continuing.");
      return;
    }

    activeRequestRef.current?.abort();
    const controller = new AbortController();
    activeRequestRef.current = controller;
    setError("");
    setIsResolving(true);

    try {
      const response = await fetch("/api/resolve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareUrl: cleanedUrl }),
        signal: controller.signal,
      });
      const result = await response.json() as ResolveResult;
      if (!response.ok || result.success !== true || !result.data) {
        throw new Error(result.error || "Could not open that share link. Check it and try again.");
      }

      const data = result.data;
      const canonical = data.canonicalUrl || cleanedUrl;
      setLibrary(data);
      setShareInput(canonical);
      setView("player");
      setSearchText("");
      setShowNewLink(false);
      setQuality("auto");
      setTheaterMode(false);
      const preferredFile = preferredFileId ? data.files.find((file) => file.id === preferredFileId) : null;
      setActiveFile(preferredFile || null);
      setShouldAutoplay(Boolean(preferredFile));

      const session: RecentSession = {
        shareUrl: canonical,
        title: data.title,
        videoCount: data.totalVideos || data.files.length,
        openedAt: Date.now(),
      };
      setRecent((current) => [session, ...current.filter((item) => item.shareUrl !== canonical)].slice(0, 12));
    } catch (caught) {
      if (caught instanceof Error && caught.name === "AbortError") return;
      setError(caught instanceof Error ? caught.message : "Could not open that share link. Try again.");
      setView("player");
    } finally {
      if (activeRequestRef.current === controller) activeRequestRef.current = null;
      setIsResolving(false);
    }
  }, []);

  useEffect(() => {
    // One-time browser hydration: these values cannot be read during server rendering.
    /* eslint-disable react-hooks/set-state-in-effect */
    const recentItems = readLocal<RecentSession[]>(STORAGE.recent, []);
    const savedItems = readLocal<SavedVideo[]>(STORAGE.saved, []);
    const resumeItems = readLocal<Record<string, ResumeEntry>>(STORAGE.resume, {});
    const storedAutoNext = window.localStorage.getItem(STORAGE.autoNext);
    const storedTheme = window.localStorage.getItem(STORAGE.theme);

    setRecent(Array.isArray(recentItems) ? recentItems.slice(0, 12) : []);
    setSaved(Array.isArray(savedItems) ? savedItems.slice(0, 100) : []);
    setResumeMap(resumeItems && typeof resumeItems === "object" && !Array.isArray(resumeItems) ? resumeItems : {});
    if (storedAutoNext !== null) setAutoNext(storedAutoNext === "true");
    if (storedTheme === "light") setTheme("light");
    setHydrated(true);

    const sharedLink = new URLSearchParams(window.location.search).get("link");
    if (sharedLink) {
      setShareInput(sharedLink);
      void resolveShare(sharedLink);
    }

    return () => {
      activeRequestRef.current?.abort();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, [resolveShare]);
    /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (hydrated) window.localStorage.setItem(STORAGE.theme, theme);
  }, [theme, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(STORAGE.recent, JSON.stringify(recent.slice(0, 12)));
  }, [recent, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(STORAGE.saved, JSON.stringify(saved.slice(0, 100)));
  }, [saved, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(STORAGE.resume, JSON.stringify(resumeMap));
  }, [resumeMap, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(STORAGE.autoNext, String(autoNext));
  }, [autoNext, hydrated]);

  const visibleFiles = useMemo(() => {
    if (!library) return [];
    const needle = searchText.trim().toLocaleLowerCase();
    const filtered = library.files.filter((file) => {
      return !needle || file.name.toLocaleLowerCase().includes(needle) || file.folderPath.toLocaleLowerCase().includes(needle);
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === "size") return (b.size || 0) - (a.size || 0);
      if (sortBy === "duration") return (b.duration || 0) - (a.duration || 0);
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    });
  }, [library, searchText, sortBy]);

  const activeIndex = activeFile ? visibleFiles.findIndex((file) => file.id === activeFile.id) : -1;
  const activeResumeKey = activeFile && library ? resumeKey(library.canonicalUrl, activeFile.id) : "";
  const activeResume = activeResumeKey ? resumeMap[activeResumeKey]?.seconds || 0 : 0;

  const handleProgress = useCallback((seconds: number, duration: number) => {
    if (!library || !activeFile || duration <= 0) return;
    const key = resumeKey(library.canonicalUrl, activeFile.id);
    setResumeMap((current) => ({
      ...current,
      [key]: { seconds: Math.floor(seconds), duration: Math.floor(duration), updatedAt: Date.now() },
    }));
  }, [activeFile, library]);

  const handleAutoplayHandled = useCallback(() => setShouldAutoplay(false), []);

  const openFile = useCallback((file: VideoFile, autoplay = true) => {
    if (activeFile?.id === file.id) {
      if (autoplay) {
        const video = document.querySelector<HTMLVideoElement>(".video-element");
        if (video) void video.play().catch(() => undefined);
      }
      return;
    }
    setActiveFile(file);
    setShouldAutoplay(autoplay);
  }, [activeFile]);

  const goToOffset = useCallback((offset: number) => {
    const next = visibleFiles[activeIndex + offset];
    if (next) openFile(next, true);
  }, [activeIndex, openFile, visibleFiles]);

  const toggleSaved = useCallback((file: VideoFile) => {
    if (!library) return;
    const key = resumeKey(library.canonicalUrl, file.id);
    const existing = saved.some((item) => item.key === key);
    if (existing) {
      setSaved((current) => current.filter((item) => item.key !== key));
      notify("Removed from your saved videos.");
      return;
    }

    const entry: SavedVideo = {
      key,
      id: file.id,
      name: file.name,
      thumbnail: file.thumbnail,
      shareUrl: library.canonicalUrl,
      sessionTitle: library.title,
      savedAt: Date.now(),
    };
    setSaved((current) => [entry, ...current].slice(0, 100));
    notify("Saved on this device.");
  }, [library, notify, saved]);

  const submitLink = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void resolveShare(shareInput);
  };

  const pasteLink = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (!value) {
        notify("Your clipboard is empty.");
        return;
      }
      setShareInput(value.trim());
      setError("");
      fileInputRef.current?.focus();
      notify("Share link pasted.");
    } catch {
      notify("Clipboard access is blocked. Paste the link into the field instead.");
      fileInputRef.current?.focus();
    }
  };

  const copyShareLink = async () => {
    if (!library?.canonicalUrl) return;
    try {
      await navigator.clipboard.writeText(library.canonicalUrl);
      notify("Share link copied.");
    } catch {
      notify("Could not copy the link. You can copy it from the link field.");
    }
  };

  const openRecent = (session: RecentSession) => {
    setShareInput(session.shareUrl);
    setView("player");
    void resolveShare(session.shareUrl);
  };

  const openSaved = (item: SavedVideo) => {
    setShareInput(item.shareUrl);
    setView("player");
    void resolveShare(item.shareUrl, item.id);
  };

  const clearCurrentSession = () => {
    setLibrary(null);
    setActiveFile(null);
    setShowNewLink(false);
    setError("");
    setSearchText("");
    setTheaterMode(false);
    setShouldAutoplay(false);
  };

  const currentTitle = view === "saved" ? "Saved videos" : view === "history" ? "Recent links" : "Your player";

  return (
    <div className={`app-frame ${mobileMenuOpen ? "mobile-menu-open" : ""}`}>
      {mobileMenuOpen && <button className="mobile-scrim" type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation" />}

      <aside className="sidebar">
        <div className="sidebar-top">
          <Brand />
          <button className="icon-button mobile-menu-close" type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Close navigation"><X size={18} /></button>
        </div>

        <div className="sidebar-label">YOUR SPACE</div>
        <nav className="side-navigation" aria-label="Main navigation">
          <button className={`nav-item ${view === "player" ? "nav-item-active" : ""}`} type="button" onClick={() => { setView("player"); setMobileMenuOpen(false); }}>
            <span className="nav-icon"><Film size={17} /></span><span>Player</span><span className="nav-index">01</span>
          </button>
          <button className={`nav-item ${view === "saved" ? "nav-item-active" : ""}`} type="button" onClick={() => { setView("saved"); setMobileMenuOpen(false); }}>
            <span className="nav-icon"><Bookmark size={17} /></span><span>Saved</span><span className="nav-count">{saved.length || "—"}</span>
          </button>
          <button className={`nav-item ${view === "history" ? "nav-item-active" : ""}`} type="button" onClick={() => { setView("history"); setMobileMenuOpen(false); }}>
            <span className="nav-icon"><History size={17} /></span><span>Recent links</span><span className="nav-count">{recent.length || "—"}</span>
          </button>
        </nav>

        <button className="new-link-side" type="button" onClick={() => { setView("player"); setLibrary(null); setActiveFile(null); setShowNewLink(true); setError(""); setMobileMenuOpen(false); }}>
          <span><Plus size={15} /></span> New share link
        </button>

        <div className="sidebar-spacer" />

        <div className="sidebar-note">
          <div className="sidebar-note-icon"><ShieldCheck size={17} /></div>
          <div>
            <strong>Quiet by design</strong>
            <span>No ads, accounts, or analytics.</span>
          </div>
          <div className="mini-sparkles" aria-hidden="true"><Sparkles size={15} /></div>
        </div>

        <button className="side-help" type="button" onClick={() => setShowHelp(true)}>
          <CircleHelp size={16} /><span>How TerraPlay works</span><ArrowRight size={14} />
        </button>
        <div className="sidebar-footnote"><span className="online-dot" /> Library stays on this device</div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="topbar-title-group">
            <button className="icon-button mobile-menu-trigger" type="button" onClick={() => setMobileMenuOpen(true)} aria-label="Open navigation"><Menu size={19} /></button>
            <div className="topbar-title-copy">
              <div className="topbar-kicker">YOUR PERSONAL STREAMING SPACE</div>
              <h1>{currentTitle}</h1>
            </div>
          </div>
          <div className="topbar-actions">
            {library && view === "player" && (
              <button className="button button-quiet topbar-link-button" type="button" onClick={() => setShowNewLink((value) => !value)}>
                <Plus size={15} /> New link
              </button>
            )}
            <div className="ad-free-status"><span className="status-dot" /> <span>AD-FREE</span></div>
            <button className="icon-button theme-toggle" type="button" onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`} title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </header>

        <div className="content-wrap activity-view" data-view={view} key={view}>
          {view === "player" && (
            <>
              {!library && !showNewLink && (
                <>
                  <section className="welcome-hero">
                    <div className="welcome-copy">
                      <div className="eyebrow-line"><span className="eyebrow-dot" /> A LITTLE MORE ROOM TO WATCH</div>
                      <h2>Your videos,<br /><em>without the noise.</em></h2>
                      <p>A clean, free player for your TeraBox share links. No ads, no account, no fuss—just press play.</p>
                      <div className="hero-trust-row">
                        <span><ShieldCheck size={15} /> No ads</span>
                        <span><LockKeyhole size={14} /> Local library</span>
                        <span><Zap size={15} /> Quick start</span>
                      </div>
                    </div>
                    <div className="hero-art" aria-hidden="true">
                      <div className="hero-art-glow" />
                      <div className="hero-art-orbit hero-art-orbit-one" />
                      <div className="hero-art-orbit hero-art-orbit-two" />
                      <div className="hero-art-card hero-art-card-back"><span /><span /><span /></div>
                      <div className="hero-art-card hero-art-card-main">
                        <div className="art-screen-lines"><i /><i /><i /></div>
                        <div className="art-play"><Play size={24} fill="currentColor" /></div>
                        <div className="art-caption"><span>NOW PLAYING</span><b>Your next favorite</b></div>
                        <div className="art-progress"><i /></div>
                      </div>
                      <div className="hero-art-pill"><span className="status-dot" /> zero interruptions</div>
                      <div className="hero-art-spark hero-art-spark-one">✳</div>
                      <div className="hero-art-spark hero-art-spark-two">✦</div>
                    </div>
                  </section>

                  <ShareLinkCard
                    input={shareInput}
                    error={error}
                    isResolving={isResolving}
                    inputRef={fileInputRef}
                    onInput={setShareInput}
                    onSubmit={submitLink}
                    onPaste={() => void pasteLink()}
                  />

                  <section className="below-fold-row">
                    <div className="recent-preview">
                      <div className="section-mini-heading"><span><Clock3 size={15} /> Pick up where you left off</span><button type="button" onClick={() => setView("history")}>View history <ArrowRight size={13} /></button></div>
                      {recent.length > 0 ? (
                        <div className="recent-strip">
                          {recent.slice(0, 3).map((session) => (
                            <button className="recent-chip" key={session.shareUrl} type="button" onClick={() => openRecent(session)} disabled={isResolving}>
                              <span className="recent-chip-icon"><Link2 size={15} /></span>
                              <span className="recent-chip-copy"><strong>{session.title}</strong><small>{prettyCount(session.videoCount)} · {timeLabel(session.openedAt)}</small></span>
                              <ChevronRight size={15} />
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="muted-empty-line">Your last opened share links will show up here, on this device only.</p>
                      )}
                    </div>
                    <div className="small-privacy-card">
                      <div className="privacy-icon"><Cloud size={18} /></div>
                      <div><strong>Your library stays yours</strong><p>Favorites, recent links, and resume points stay in this browser. Nothing is sent to an analytics service.</p></div>
                    </div>
                  </section>
                </>
              )}

              {!library && showNewLink && (
                <div className="new-session-intro">
                  <div className="section-eyebrow">NEW SESSION</div>
                  <h2>Bring a link.<br /><em>We’ll handle the rest.</em></h2>
                  <p>Paste a share URL for videos you have permission to watch.</p>
                  <ShareLinkCard
                    input={shareInput}
                    error={error}
                    isResolving={isResolving}
                    inputRef={fileInputRef}
                    onInput={setShareInput}
                    onSubmit={submitLink}
                    onPaste={() => void pasteLink()}
                    onClose={() => setShowNewLink(false)}
                  />
                </div>
              )}

              {library && (
                <>
                  {showNewLink && (
                    <ShareLinkCard
                      compact
                      input={shareInput}
                      error={error}
                      isResolving={isResolving}
                      inputRef={fileInputRef}
                      onInput={setShareInput}
                      onSubmit={submitLink}
                      onPaste={() => void pasteLink()}
                      onClose={() => setShowNewLink(false)}
                    />
                  )}

                  <section className="session-heading">
                    <div className="session-heading-copy">
                      <div className="session-breadcrumb"><span>PLAYER</span><ChevronRight size={13} /><span className="session-breadcrumb-current">SHARE LIBRARY</span></div>
                      <h2>{library.title}</h2>
                      <div className="session-meta"><span><Film size={14} /> {prettyCount(library.totalVideos || library.files.length)}</span><span className="meta-divider" /><span><Link2 size={14} /> {displayDomain(library.canonicalUrl)}</span></div>
                    </div>
                    <div className="session-actions">
                      <button className="button button-quiet copy-link-button" type="button" onClick={() => void copyShareLink()}><Copy size={15} /> Copy link</button>
                      <button className="button button-outline" type="button" onClick={clearCurrentSession}><Plus size={15} /> New session</button>
                    </div>
                  </section>

                  <div className={`watch-layout ${theaterMode ? "watch-layout-theater" : ""}`}>
                    <section className="watch-column" aria-label="Video player">
                      {activeFile ? (
                        <>
                          <VideoPlayer
                            file={activeFile}
                            quality={quality}
                            onQualityChange={setQuality}
                            playbackRate={playbackRate}
                            onPlaybackRateChange={setPlaybackRate}
                            startAt={activeResume}
                            shouldAutoplay={shouldAutoplay}
                            onAutoplayHandled={handleAutoplayHandled}
                            onProgress={handleProgress}
                            onEnded={() => { if (autoNext) goToOffset(1); }}
                            onPrevious={() => goToOffset(-1)}
                            onNext={() => goToOffset(1)}
                            canPrevious={activeIndex > 0}
                            canNext={activeIndex >= 0 && activeIndex < visibleFiles.length - 1}
                            theaterMode={theaterMode}
                            onToggleTheater={() => setTheaterMode((value) => !value)}
                          />
                          <div className="now-playing-details">
                            <div className="now-playing-text">
                              <div className="section-eyebrow"><span className="live-indicator" /> NOW PLAYING</div>
                              <h3 title={activeFile.name}>{activeFile.name}</h3>
                              <div className="file-meta-row"><span><HardDrive size={13} /> {activeFile.sizeFormatted}</span><span>{activeFile.durationFormatted}</span>{activeFile.folderPath && <span><ChevronRight size={12} /> {activeFile.folderPath}</span>}</div>
                            </div>
                            <button className={`button save-current-button ${saved.some((item) => item.key === resumeKey(library.canonicalUrl, activeFile.id)) ? "button-saved" : "button-quiet"}`} type="button" onClick={() => toggleSaved(activeFile)}>
                              <Heart size={16} fill={saved.some((item) => item.key === resumeKey(library.canonicalUrl, activeFile.id)) ? "currentColor" : "none"} />
                              {saved.some((item) => item.key === resumeKey(library.canonicalUrl, activeFile.id)) ? "Saved" : "Save"}
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="player-placeholder">
                          <div className="placeholder-art">
                            <div className="placeholder-glow" />
                            <div className="placeholder-screen"><div className="placeholder-screen-top"><span /><span /><span /></div><div className="placeholder-play"><Play size={22} fill="currentColor" /></div><div className="placeholder-bars"><i /><i /><i /><i /><i /><i /></div></div>
                            <span className="placeholder-spark placeholder-spark-a">✳</span><span className="placeholder-spark placeholder-spark-b">✦</span>
                          </div>
                          <div className="placeholder-copy"><div className="section-eyebrow">YOUR SCREEN IS READY</div><h3>Pick something to watch.</h3><p>Choose a video from the list and it’ll appear here. Your place is saved on this device.</p></div>
                          <div className="placeholder-footer"><span><ShieldCheck size={14} /> Ad-free playback</span><span><LockKeyhole size={13} /> Private to your device</span></div>
                        </div>
                      )}
                    </section>

                    <aside className="queue-panel" aria-label="Video playlist">
                      <div className="queue-topline">
                        <div><div className="queue-kicker">YOUR LIBRARY</div><h3>Up next <span>{visibleFiles.length}</span></h3></div>
                        <button className="queue-sort-button" type="button" onClick={() => setSortBy((value) => value === "name" ? "size" : value === "size" ? "duration" : "name")} title={`Sort by ${sortBy === "name" ? "size" : sortBy === "size" ? "duration" : "name"}`} aria-label="Change sort order"><ArrowDownAZ size={17} /></button>
                      </div>

                      <label className="queue-search"><Search size={15} /><input value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Find a video…" aria-label="Find a video" /><span>{visibleFiles.length}</span></label>
                      <div className="queue-sort-line"><span>Sort by</span><label><select value={sortBy} onChange={(event) => setSortBy(event.target.value as SortName)} aria-label="Sort videos"><option value="name">Name</option><option value="size">File size</option><option value="duration">Duration</option></select><ChevronDown size={12} /></label></div>

                      <div className="video-queue">
                        {visibleFiles.length > 0 ? visibleFiles.map((file, index) => {
                          const isActive = activeFile?.id === file.id;
                          const isSaved = saved.some((item) => item.key === resumeKey(library.canonicalUrl, file.id));
                          const resume = resumeMap[resumeKey(library.canonicalUrl, file.id)];
                          const percent = resume && resume.duration > 0 ? Math.min(100, (resume.seconds / resume.duration) * 100) : 0;
                          return (
                            <div className={`queue-row ${isActive ? "queue-row-active" : ""}`} key={file.id}>
                              <button className="queue-row-main" type="button" onClick={() => openFile(file, true)} aria-current={isActive ? "true" : undefined}>
                                <span className="queue-thumb" style={file.thumbnail ? { backgroundImage: `linear-gradient(180deg, transparent, rgba(0,0,0,.18)), url("${file.thumbnail}")` } : undefined}>
                                  {!file.thumbnail && <FileVideo2 size={19} />}
                                  <span className="queue-index">{isActive ? <span className="playing-bars"><i /><i /><i /></span> : String(index + 1).padStart(2, "0")}</span>
                                  {percent > 0 && <span className="resume-track"><i style={{ width: `${percent}%` }} /></span>}
                                </span>
                                <span className="queue-row-copy"><strong title={file.name}>{file.name}</strong><small><span>{file.sizeFormatted}</span><i />{file.durationFormatted}</small></span>
                                {isActive && <span className="queue-now-dot" aria-label="Selected" />}
                              </button>
                              <button className={`queue-row-save ${isSaved ? "queue-row-save-active" : ""}`} type="button" onClick={() => toggleSaved(file)} aria-label={isSaved ? `Remove ${file.name} from saved` : `Save ${file.name}`} title={isSaved ? "Remove from saved" : "Save video"}>
                                <Heart size={14} fill={isSaved ? "currentColor" : "none"} />
                              </button>
                            </div>
                          );
                        }) : (
                          <div className="queue-empty"><Search size={17} /><span>{library.files.length === 0 ? "No playable videos were found." : "No matches. Try another search."}</span></div>
                        )}
                      </div>

                      <div className="queue-footer">
                        <div className="auto-next-copy"><strong>Autoplay next</strong><span>Move through the list</span></div>
                        <button className={`switch ${autoNext ? "switch-on" : ""}`} type="button" role="switch" aria-checked={autoNext} onClick={() => setAutoNext((value) => !value)} aria-label="Autoplay next video"><i /></button>
                      </div>
                      <div className="queue-note"><ShieldCheck size={13} /> Your video history never leaves this browser.</div>
                    </aside>
                  </div>
                </>
              )}
            </>
          )}

          {view === "saved" && (
            <section className="library-page">
              <div className="page-heading-row">
                <div><div className="section-eyebrow">YOUR PERSONAL COLLECTION</div><h2>Keep the good ones close.</h2><p>Saved videos live in local storage on this device. {saved.length ? `${saved.length} saved ${saved.length === 1 ? "video" : "videos"}.` : "Save a video from any playlist to find it here."}</p></div>
                {saved.length > 0 && <button className="button button-quiet clear-button" type="button" onClick={() => { setSaved([]); notify("Saved videos cleared from this device."); }}><X size={14} /> Clear saved</button>}
              </div>
              {saved.length > 0 ? (
                <div className="saved-grid">
                  {saved.map((item) => (
                    <article className="saved-card" key={item.key}>
                      <button className="saved-card-art" type="button" onClick={() => openSaved(item)} style={item.thumbnail ? { backgroundImage: `linear-gradient(180deg, rgba(6, 11, 15, .08), rgba(6, 11, 15, .68)), url("${item.thumbnail}")` } : undefined} aria-label={`Open ${item.name}`}>
                        {!item.thumbnail && <FileVideo2 size={27} />}
                        <span className="saved-card-play"><Play size={17} fill="currentColor" /></span>
                        <span className="saved-card-saved"><Heart size={14} fill="currentColor" /></span>
                      </button>
                      <div className="saved-card-copy"><div className="saved-card-kicker">{item.sessionTitle}</div><h3 title={item.name}>{item.name}</h3><div className="saved-card-meta"><span>{displayDomain(item.shareUrl)}</span><span>Saved {timeLabel(item.savedAt)}</span></div></div>
                      <div className="saved-card-actions"><button className="button button-primary button-small" type="button" onClick={() => openSaved(item)} disabled={isResolving}><Play size={13} fill="currentColor" /> Open</button><button className="icon-button remove-saved" type="button" onClick={() => setSaved((current) => current.filter((entry) => entry.key !== item.key))} aria-label={`Remove ${item.name} from saved`} title="Remove from saved"><X size={16} /></button></div>
                    </article>
                  ))}
                </div>
              ) : (
                <EmptyState icon={<Bookmark size={21} />} title="Nothing saved yet" description="Tap the heart beside a video to keep it here for next time." action={<button className="button button-primary" type="button" onClick={() => { setView("player"); setShowNewLink(true); }}><Plus size={15} /> Add a share link</button>} />
              )}
              <div className="local-storage-note"><LockKeyhole size={14} /> This collection is saved only in your browser. Clearing site data removes it.</div>
            </section>
          )}

          {view === "history" && (
            <section className="library-page history-page">
              <div className="page-heading-row">
                <div><div className="section-eyebrow">ON THIS DEVICE</div><h2>Your watch history, minus the cloud.</h2><p>Recent share links are remembered locally so you can reopen them. They are not sent to a tracking service.</p></div>
                {recent.length > 0 && <button className="button button-quiet clear-button" type="button" onClick={() => { setRecent([]); notify("Recent links cleared from this device."); }}><X size={14} /> Clear history</button>}
              </div>
              {recent.length > 0 ? (
                <div className="history-list">
                  {recent.map((session) => (
                    <div className="history-row" key={session.shareUrl}>
                      <div className="history-row-icon"><Link2 size={17} /></div>
                      <div className="history-row-copy"><h3>{session.title}</h3><p><span>{prettyCount(session.videoCount)}</span><i />{displayDomain(session.shareUrl)}<i />Opened {timeLabel(session.openedAt)}</p></div>
                      <button className="button button-quiet history-open-button" type="button" onClick={() => openRecent(session)} disabled={isResolving}>{isResolving ? <LoaderCircle size={15} className="spin" /> : <Play size={14} fill="currentColor" />} Open</button>
                      <button className="icon-button history-remove" type="button" onClick={() => setRecent((current) => current.filter((entry) => entry.shareUrl !== session.shareUrl))} aria-label={`Remove ${session.title} from recent links`} title="Remove from recent"><X size={15} /></button>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={<History size={21} />} title="No recent links yet" description="Links you open will appear here, and stay on this device only." action={<button className="button button-primary" type="button" onClick={() => { setView("player"); setShowNewLink(true); }}><Plus size={15} /> Start a session</button>} />
              )}
              <div className="local-storage-note"><LockKeyhole size={14} /> Recent links include their share URLs in your browser’s local storage.</div>
            </section>
          )}
        </div>

        <footer className="main-footer">
          <span className="footer-source">Independent player <i aria-hidden="true" /> Not affiliated with TeraBox</span>
          <span className="footer-meta"><span>Stream only what you have permission to watch</span><i aria-hidden="true" /><CreatorCredit placement="footer" /></span>
          <button type="button" onClick={() => setShowHelp(true)}>Privacy &amp; help</button>
        </footer>
      </main>

      {toast && <div className="toast-message" role="status"><span><Check size={15} /></span>{toast}</div>}

      {showHelp && (
        <div className="modal-backdrop" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setShowHelp(false); }}>
          <section className="help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title">
            <button className="icon-button modal-close" type="button" onClick={() => setShowHelp(false)} aria-label="Close help"><X size={18} /></button>
            <div className="modal-icon"><CircleHelp size={21} /></div>
            <div className="section-eyebrow">A CLEARER PICTURE</div>
            <h2 id="help-title">How TerraPlay works</h2>
            <p className="modal-lead">A quiet player layer for your own share links. No accounts, ads, analytics, or server-side watch history.</p>
            <div className="help-steps">
              <div><span>01</span><div><strong>Bring a share link</strong><p>Paste a TeraBox link for media you own or are authorized to watch.</p></div></div>
              <div><span>02</span><div><strong>Resolve and play</strong><p>The link is sent to the configured third-party resolver when you choose to open it. Playback is proxied through this app for browser compatibility; hosting and resolver providers may process standard request logs.</p></div></div>
              <div><span>03</span><div><strong>Your library stays local</strong><p>Recent links, saved videos, and resume points live in this browser’s local storage. Clear site data to remove them.</p></div></div>
            </div>
            <div className="help-caution"><TriangleAlert size={16} /><span>Third-party link services and free hosting can change or have usage limits. TerraPlay does not guarantee their availability.</span></div>
            <button className="button button-primary modal-done" type="button" onClick={() => setShowHelp(false)}>Got it <ArrowRight size={15} /></button>
          </section>
        </div>
      )}
    </div>
  );
}

function ShareLinkCard({
  input,
  error,
  isResolving,
  inputRef,
  onInput,
  onSubmit,
  onPaste,
  onClose,
  compact = false,
}: {
  input: string;
  error: string;
  isResolving: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onInput: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onPaste: () => void;
  onClose?: () => void;
  compact?: boolean;
}) {
  return (
    <section className={`share-card ${compact ? "share-card-compact" : ""}`} aria-labelledby="share-card-title">
      <div className="share-card-head">
        <div className="share-step">01</div>
        <div className="share-card-heading"><div className="section-eyebrow">START WATCHING</div><h3 id="share-card-title">Paste a share link</h3><p>We’ll find the videos available in that share.</p></div>
        <div className="share-card-head-actions">
          <span className="adfree-stamp"><ShieldCheck size={14} /> No ads. No account.</span>
          {onClose && <button className="icon-button share-card-close" type="button" onClick={onClose} aria-label="Close share link form"><X size={16} /></button>}
        </div>
      </div>

      <form className="share-form" onSubmit={onSubmit}>
        <label className="visually-hidden" htmlFor="terabox-share-url">TeraBox share link</label>
        <div className={`share-input-wrap ${error ? "share-input-error" : ""}`}>
          <span className="share-input-icon"><Link2 size={18} /></span>
          <input
            id="terabox-share-url"
            ref={inputRef}
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={input}
            onChange={(event) => onInput(event.target.value)}
            placeholder="https://1024terabox.com/s/…"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "share-error" : "share-input-hint"}
          />
          {input && <button className="clear-input" type="button" onClick={() => onInput("")} aria-label="Clear share link"><X size={15} /></button>}
          <button className="paste-button" type="button" onClick={onPaste}><Copy size={14} /><span>Paste</span></button>
        </div>
        <button className="button button-primary resolve-button" type="submit" disabled={isResolving || !input.trim()}>
          {isResolving ? <><LoaderCircle size={16} className="spin" /> Finding videos…</> : <>Find videos <ArrowRight size={16} /></>}
        </button>
      </form>

      {error ? <div className="share-error" id="share-error" role="alert"><TriangleAlert size={15} /><span>{error}</span></div> : <div className="share-hint" id="share-input-hint"><LockKeyhole size={13} /><span>Only sent to the link resolver when you press Find videos. Use links to content you’re authorized to watch.</span></div>}
    </section>
  );
}

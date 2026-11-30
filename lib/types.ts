export type QualityOption = {
  label: string;
  value: string;
  resolution: string;
};

export type VideoFile = {
  id: string;
  name: string;
  size: number | null;
  sizeFormatted: string;
  duration: number | null;
  durationFormatted: string;
  thumbnail: string | null;
  folderPath: string;
  isNested: boolean;
  qualities: QualityOption[];
  masterUrl: string | null;
  hlsUrl: string | null;
  streamUrl: string | null;
};

export type LibraryData = {
  title: string;
  canonicalUrl: string;
  totalFiles: number;
  totalVideos: number;
  activeFileId: string | null;
  files: VideoFile[];
};

export type RecentSession = {
  shareUrl: string;
  title: string;
  videoCount: number;
  openedAt: number;
};

export type SavedVideo = {
  key: string;
  id: string;
  name: string;
  thumbnail: string | null;
  shareUrl: string;
  sessionTitle: string;
  savedAt: number;
};

export type ResumeEntry = {
  seconds: number;
  duration: number;
  updatedAt: number;
};

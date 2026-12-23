export type ThemeMode = 'dark' | 'light' | 'pure-black';

export type AppColourChoice =
  | 'watching'
  | 'amber'
  | 'red'
  | 'pink'
  | 'purple'
  | 'blue'
  | 'teal'
  | 'green';

export type NavTab =
  | 'home'
  | 'live'
  | 'movies'
  | 'series'
  | 'guide'
  | 'library'
  | 'search'
  | 'addons'
  | 'settings';

export type MoodKey =
  | 'all'
  | 'tense'
  | 'cosy'
  | 'mind-bending'
  | 'epic'
  | 'feel-good'
  | 'mystery'
  | 'sci-fi'
  | 'comedy'
  | 'drama'
  | 'horror'
  | 'family';

export type MediaKind = 'movie' | 'series' | 'live';

export interface MediaEpisode {
  id: string;
  season: number;
  episode: number;
  title: string;
  overview?: string;
  thumbnail?: string;
  released?: string;
  streamUrl?: string;
  runtimeMinutes?: number;
}

export interface MediaItem {
  id: string;
  kind: MediaKind;
  title: string;
  year?: string;
  rating?: number;
  runtimeMinutes?: number;
  genres: string[];
  moods?: MoodKey[];
  overview?: string;
  poster?: string;
  backdrop?: string;
  logo?: string;
  cast?: string[];
  director?: string;
  trailerUrl?: string;
  streamUrl?: string;
  sourceName?: string;
  provider?: string; // Netflix, Prime Video, Apple TV+, Disney+, etc.
  accentColor?: string;
  episodes?: MediaEpisode[];
  maturity?: string; // G, PG, PG-13, R, TV-MA
  imdbId?: string;
  malId?: number;
  isTop10?: number;
  /** Live channel fields */
  group?: string;
  tvgId?: string;
  catchupDays?: number;
  headers?: Record<string, string>;
  playlistId?: string;
}

export interface PlaylistSource {
  id: string;
  name: string;
  type: 'm3u' | 'xtream';
  url?: string;
  epgUrl?: string;
  username?: string;
  password?: string;
  channelCount: number;
  vodCount?: number;
  seriesCount?: number;
  lastUpdated: number;
  autoRefresh?: boolean;
  /** Preserved custom renames keyed by channel id */
  renames?: Record<string, string>;
  hiddenIds?: string[];
}

export interface EpgProgram {
  id: string;
  channelId: string; // matches tvg-id or channel name normalized
  title: string;
  description?: string;
  start: number; // unix ms
  end: number; // unix ms
  category?: string;
  catchupUrl?: string;
}

export interface StremioCatalogDef {
  type: string;
  id: string;
  name?: string;
}

export interface StremioAddon {
  id: string;
  url: string; // manifest URL
  baseUrl: string;
  name: string;
  description?: string;
  version?: string;
  logo?: string;
  types: string[];
  resources: string[];
  catalogs: StremioCatalogDef[];
  enabled: boolean;
  installedAt: number;
}

export interface StremioStream {
  addonName: string;
  title?: string;
  name?: string;
  url?: string;
  infoHash?: string;
  fileIdx?: number;
  externalUrl?: string;
  behaviorHints?: {
    bingeGroup?: string;
    filename?: string;
    notWebReady?: boolean;
    proxyHeaders?: { request?: Record<string, string> };
  };
  quality?: string;
  isTorrent?: boolean;
}

export interface SubtitleResult {
  id: string;
  lang: string;
  label: string;
  url: string;
  source: string;
}

export interface WatchEntry {
  id: string; // media id or episode id
  mediaId: string;
  profileId: string;
  kind: MediaKind;
  title: string;
  poster?: string;
  backdrop?: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  positionSec: number;
  durationSec: number;
  updatedAt: number;
  completed?: boolean;
  streamUrl?: string;
}

export interface Profile {
  id: string;
  name: string;
  avatarColor: string;
  avatarInitial: string;
  pinHash?: string;
  maxMaturity: 'ALL' | 'PG' | 'PG-13' | 'R' | 'NC-17';
  kidMode?: boolean;
  createdAt: number;
}

export interface DownloadItem {
  id: string;
  mediaId: string;
  title: string;
  poster?: string;
  url: string;
  sizeBytes?: number;
  bytesLoaded?: number;
  bytesTotal?: number;
  status: 'queued' | 'downloading' | 'ready' | 'error' | 'skipped';
  progress: number;
  error?: string;
  mode?: 'cache' | 'file' | 'qbittorrent';
  magnetUrl?: string;
  seriesId?: string;
  seriesTitle?: string;
  season?: number;
  episode?: number;
  createdAt: number;
}

export interface NuvioPluginRepo {
  id: string;
  name: string;
  url: string;
  description?: string;
  pluginCount?: number;
  enabled: boolean;
  addedAt: number;
}

export interface SkipSegment {
  type: 'intro' | 'recap' | 'outro';
  startSec: number;
  endSec: number;
  source: string;
}

export interface AppSettings {
  themeMode: ThemeMode;
  appColour: AppColourChoice;
  livingArt: boolean;
  language: string;
  corsProxyUrl: string;
  qbittorrentUrl: string;
  qbittorrentUser: string;
  qbittorrentPassword: string;
  qbittorrentCategory: string;
  qbittorrentSavePath: string;
  autoplayTrailers: boolean;
  autoplayNextEpisode: boolean;
  skipIntroAuto: boolean;
  defaultPlaybackSpeed: number;
  defaultAspectMode: 'fit' | 'fill' | 'zoom' | '16:9' | '4:3';
  preferredSubLang: string;
  subFontSize: number;
  subBackgroundOpacity: number;
  openSubtitlesApiKey: string;
  traktClientId: string;
  traktToken: string;
  simklClientId: string;
  simklToken: string;
  stremioEmail: string;
  stremioAuthKey: string;
  activeProfileId: string;
  showStreamingRows: boolean;
  dataSaver: boolean;
  tabBarScrollMode: 'hide' | 'shrink';
}

export interface PlaybackPayload {
  item: MediaItem;
  streamUrl: string;
  episode?: MediaEpisode;
  subtitleTracks?: SubtitleResult[];
  startPositionSec?: number;
  title: string;
  subtitle?: string;
  isLive?: boolean;
  allChannels?: MediaItem[];
}

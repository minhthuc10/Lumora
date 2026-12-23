import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Home,
  Tv,
  Film,
  Clapperboard,
  CalendarClock,
  Bookmark,
  Search,
  Puzzle,
  Settings,
  Play,
  Info,
  Sparkles,
  Shuffle,
  LayoutGrid,
  Download,
  Lock,
  Trash2,
  Heart,
  X,
  Plus,
  Copy,
} from 'lucide-react';
import type {
  AppSettings,
  DownloadItem,
  EpgProgram,
  MediaEpisode,
  MediaItem,
  MoodKey,
  NavTab,
  NuvioPluginRepo,
  PlaybackPayload,
  PlaylistSource,
  Profile,
  StremioAddon,
  SubtitleResult,
  WatchEntry,
} from './types';
import {
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  deleteAddon,
  deleteDownload,
  deletePlaylist,
  deletePluginRepo,
  deleteProfile,
  loadAddons,
  loadChannels,
  loadDownloads,
  loadEpgPrograms,
  loadFavourites,
  loadHistory,
  loadPlaylists,
  loadPluginRepos,
  loadProfiles,
  loadSettings,
  removeHistory,
  saveAddon,
  saveDownload,
  saveEpgPrograms,
  savePlaylistWithChannels,
  savePluginRepo,
  saveProfile,
  saveSettings,
  sha256Hex,
  toggleFavourite,
  upsertHistory,
} from './lib/db';
import { APP_COLOUR_SEEDS, applyLumoraTheme, extractDominantColor } from './lib/colorExtract';
import {
  DEFAULT_CINEMETA_URL,
  fetchAddonCatalog,
  fetchStreamsParallel,
  installAddonFromUrl,
} from './lib/stremio';
import {
  cancelDownloadTask,
  executeDownloadTask,
  formatBytes,
  getOfflinePlaybackUrl,
  guessExtension,
  pickBestDirectStream,
  removeOfflineCacheEntry,
  runBatchDownloads,
  sanitizeFilename,
  triggerBrowserFileDownload,
} from './lib/downloader';
import {
  buildMagnetLink,
  pickBestTorrentStream,
  sendMagnetsToQBittorrent,
} from './lib/qbittorrent';
import {
  fetchWithOptionalProxy,
  fetchXtreamPlaylist,
  parseM3U,
  parseXMLTV,
} from './lib/parsers';
import {
  MOODS,
  formatDuration,
  formatFinishTime,
  isAllowedByMaturity,
  matchesMood,
  rankForYou,
} from './lib/taste';
import { isRtlLanguage, t } from './lib/i18n';
import { PosterCard } from './components/PosterCard';
import { DetailsModal } from './components/DetailsModal';
import { VideoPlayer } from './components/VideoPlayer';
import { MultiviewModal } from './components/MultiviewModal';
import { AddonsView } from './components/AddonsView';
import { SettingsView } from './components/SettingsView';

export function App() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [profiles, setProfiles] = useState<Profile[]>([DEFAULT_PROFILE]);
  const [playlists, setPlaylists] = useState<PlaylistSource[]>([]);
  const [channels, setChannels] = useState<MediaItem[]>([]);
  const [epg, setEpg] = useState<EpgProgram[]>([]);
  const [addons, setAddons] = useState<StremioAddon[]>([]);
  const [pluginRepos, setPluginRepos] = useState<NuvioPluginRepo[]>([]);
  const [favourites, setFavourites] = useState<MediaItem[]>([]);
  const [history, setHistory] = useState<WatchEntry[]>([]);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);

  const [catalogMovies, setCatalogMovies] = useState<MediaItem[]>([]);
  const [catalogSeries, setCatalogSeries] = useState<MediaItem[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const p = new URLSearchParams(window.location.search).get('tab') as NavTab | null;
    const valid: NavTab[] = ['home', 'live', 'movies', 'series', 'guide', 'library', 'search', 'addons', 'settings'];
    return p && valid.includes(p) ? p : 'home';
  });
  const [activeMood, setActiveMood] = useState<MoodKey>('all');
  const [liveGroup, setLiveGroup] = useState<string>('All');
  const [heroIdx, setHeroIdx] = useState(0);
  const [pickSeed, setPickSeed] = useState(5);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<MediaItem[]>([]);
  const [searching, setSearching] = useState(false);

  const [selectedItem, setSelectedItem] = useState<MediaItem | null>(null);
  const [playback, setPlayback] = useState<PlaybackPayload | null>(null);
  const [multiviewOpen, setMultiviewOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [pinPrompt, setPinPrompt] = useState<{ profile: Profile; value: string; error?: string } | null>(null);

  const [installEvent, setInstallEvent] = useState<any>(null);
  const toastTimer = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === settings.activeProfileId) || profiles[0] || DEFAULT_PROFILE,
    [profiles, settings.activeProfileId]
  );

  // Initial load from IndexedDB
  const reloadAll = useCallback(async () => {
    const [s, profs, pls, chs, epgs, ads, repos, dls] = await Promise.all([
      loadSettings(),
      loadProfiles(),
      loadPlaylists(),
      loadChannels(),
      loadEpgPrograms(),
      loadAddons(),
      loadPluginRepos(),
      loadDownloads(),
    ]);
    setSettings(s);
    setProfiles(profs);
    setPlaylists(pls);
    setChannels(chs);
    setEpg(epgs);
    setPluginRepos(repos);
    setDownloads(dls);

    const pid = s.activeProfileId || profs[0]?.id || 'default';
    const [favs, hist] = await Promise.all([loadFavourites(pid), loadHistory(pid)]);
    setFavourites(favs);
    setHistory(hist);

    // Seed Cinemeta public catalog addon on first boot (no streams, metadata only)
    if (ads.length === 0) {
      try {
        const cinemeta = await installAddonFromUrl(DEFAULT_CINEMETA_URL, s.corsProxyUrl);
        await saveAddon(cinemeta);
        setAddons([cinemeta]);
      } catch {
        setAddons([]);
      }
    } else {
      setAddons(ads);
    }
  }, []);

  useEffect(() => {
    reloadAll();
  }, [reloadAll]);

  // Listen for PWA install prompt
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  // Direction (RTL for Arabic / Urdu)
  useEffect(() => {
    document.documentElement.dir = isRtlLanguage(settings.language) ? 'rtl' : 'ltr';
    document.documentElement.lang = settings.language;
  }, [settings.language]);

  // Fetch Cinemeta / catalog rows when addons are ready
  useEffect(() => {
    const catalogAddons = addons.filter((a) => a.enabled && a.resources.includes('catalog'));
    if (catalogAddons.length === 0) return;

    let cancelled = false;
    const loadCatalogs = async () => {
      setLoadingCatalog(true);
      try {
        const first = catalogAddons.find((a) => a.baseUrl.includes('cinemeta')) || catalogAddons[0];
        const [movies, series] = await Promise.all([
          fetchAddonCatalog(first, 'movie', 'top', settings.corsProxyUrl).catch(() => []),
          fetchAddonCatalog(first, 'series', 'top', settings.corsProxyUrl).catch(() => []),
        ]);
        if (!cancelled) {
          setCatalogMovies(movies);
          setCatalogSeries(series);
        }
      } finally {
        if (!cancelled) setLoadingCatalog(false);
      }
    };
    loadCatalogs();
    return () => {
      cancelled = true;
    };
  }, [addons, settings.corsProxyUrl]);

  // Combined collections filtered by profile maturity / kid mode
  const liveChannels = useMemo(
    () => channels.filter((c) => c.kind === 'live' && isAllowedByMaturity(c, activeProfile.maxMaturity, activeProfile.kidMode)),
    [channels, activeProfile]
  );
  const allMovies = useMemo(() => {
    const localVod = channels.filter((c) => c.kind === 'movie');
    return [...localVod, ...catalogMovies].filter((m) =>
      isAllowedByMaturity(m, activeProfile.maxMaturity, activeProfile.kidMode)
    );
  }, [channels, catalogMovies, activeProfile]);
  const allSeries = useMemo(() => {
    const localSer = channels.filter((c) => c.kind === 'series');
    return [...localSer, ...catalogSeries].filter((m) =>
      isAllowedByMaturity(m, activeProfile.maxMaturity, activeProfile.kidMode)
    );
  }, [channels, catalogSeries, activeProfile]);

  const heroItems = useMemo(() => {
    const pool = [...allMovies.slice(0, 4), ...allSeries.slice(0, 3)].filter((i) => i.backdrop || i.poster);
    return pool;
  }, [allMovies, allSeries]);

  // Auto-advance hero carousel
  useEffect(() => {
    if (heroItems.length <= 1 || activeTab !== 'home' || selectedItem || playback) return;
    const id = window.setInterval(() => {
      setHeroIdx((i) => (i + 1) % heroItems.length);
    }, 9000);
    return () => window.clearInterval(id);
  }, [heroItems.length, activeTab, selectedItem, playback]);

  const activeHero = heroItems[heroIdx % Math.max(1, heroItems.length)];

  // Living Art dynamic theming
  useEffect(() => {
    let cancelled = false;
    const apply = async () => {
      if (settings.appColour !== 'watching') {
        applyLumoraTheme(APP_COLOUR_SEEDS[settings.appColour], settings.themeMode, settings.livingArt);
        return;
      }
      if (!settings.livingArt) {
        applyLumoraTheme(APP_COLOUR_SEEDS.watching, settings.themeMode, false);
        return;
      }
      const targetArt = selectedItem?.backdrop || selectedItem?.poster || activeHero?.backdrop || activeHero?.poster;
      const color = await extractDominantColor(targetArt, APP_COLOUR_SEEDS.watching);
      if (!cancelled) {
        applyLumoraTheme(color, settings.themeMode, true);
      }
    };
    apply();
    return () => {
      cancelled = true;
    };
  }, [settings.appColour, settings.themeMode, settings.livingArt, activeHero, selectedItem]);

  // Recommendations & Pick for me
  const forYouItems = useMemo(
    () => rankForYou([...allMovies, ...allSeries], history, favourites).slice(0, 16),
    [allMovies, allSeries, history, favourites]
  );

  const pickForMeItem = useMemo(() => {
    const pool = [...allMovies, ...allSeries].filter((i) => matchesMood(i, activeMood));
    if (pool.length === 0) return null;
    return pool[pickSeed % pool.length];
  }, [allMovies, allSeries, activeMood, pickSeed]);

  const liveGroups = useMemo(() => {
    const gs = new Set<string>(['All']);
    for (const c of liveChannels) {
      if (c.group) gs.add(c.group);
    }
    return Array.from(gs);
  }, [liveChannels]);

  const filteredLive = useMemo(() => {
    if (liveGroup === 'All') return liveChannels;
    return liveChannels.filter((c) => c.group === liveGroup);
  }, [liveChannels, liveGroup]);

  const epgByChannel = useMemo(() => {
    const map = new Map<string, EpgProgram[]>();
    for (const p of epg) {
      const k = p.channelId.toLowerCase();
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(p);
    }
    return map;
  }, [epg]);

  const getCurrentProgram = (ch: MediaItem): EpgProgram | undefined => {
    const now = Date.now();
    const list =
      (ch.tvgId && epgByChannel.get(ch.tvgId.toLowerCase())) ||
      epgByChannel.get(ch.title.toLowerCase()) ||
      [];
    return list.find((p) => p.start <= now && p.end >= now);
  };

  // Search handler (local channels + Stremio addon search)
  const runSearch = async (q: string) => {
    setSearchQuery(q);
    const trimmed = q.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }
    const lower = trimmed.toLowerCase();
    const localHits = [...liveChannels, ...allMovies, ...allSeries].filter((i) =>
      i.title.toLowerCase().includes(lower) || i.group?.toLowerCase().includes(lower)
    );
    setSearchResults(localHits);

    const catAddons = addons.filter((a) => a.enabled && a.resources.includes('catalog'));
    if (catAddons.length > 0 && trimmed.length >= 2) {
      setSearching(true);
      try {
        const first = catAddons.find((a) => a.baseUrl.includes('cinemeta')) || catAddons[0];
        const [mRes, sRes] = await Promise.all([
          fetchAddonCatalog(first, 'movie', 'top', settings.corsProxyUrl, { search: trimmed }).catch(() => []),
          fetchAddonCatalog(first, 'series', 'top', settings.corsProxyUrl, { search: trimmed }).catch(() => []),
        ]);
        const mergedMap = new Map<string, MediaItem>();
        for (const x of [...localHits, ...mRes, ...sRes]) {
          mergedMap.set(x.id, x);
        }
        setSearchResults(Array.from(mergedMap.values()));
      } finally {
        setSearching(false);
      }
    }
  };

  // Update settings helper
  const updateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  // Playlist / Xtream / XMLTV actions
  const handleAddM3UUrl = async (name: string, url: string, epgUrl?: string) => {
    try {
      const res = await fetchWithOptionalProxy(url, settings.corsProxyUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const id = `m3u_${Date.now()}`;
      const items = parseM3U(text, id, name);
      const pl: PlaylistSource = {
        id,
        name,
        type: 'm3u',
        url,
        epgUrl,
        channelCount: items.filter((i) => i.kind === 'live').length,
        vodCount: items.filter((i) => i.kind === 'movie').length,
        lastUpdated: Date.now(),
      };
      await savePlaylistWithChannels(pl, items);
      setPlaylists(await loadPlaylists());
      setChannels(await loadChannels());
      notify(`Loaded ${items.length} items from ${name}`);
      if (epgUrl) {
        handleImportXmltvUrl(epgUrl).catch(() => {});
      }
    } catch (err: any) {
      notify(err?.message || 'Failed to load M3U URL (try CORS proxy in Settings)');
    }
  };

  const handleAddM3UText = async (name: string, content: string) => {
    const id = `m3u_${Date.now()}`;
    const items = parseM3U(content, id, name);
    const pl: PlaylistSource = {
      id,
      name,
      type: 'm3u',
      channelCount: items.filter((i) => i.kind === 'live').length,
      vodCount: items.filter((i) => i.kind === 'movie').length,
      lastUpdated: Date.now(),
    };
    await savePlaylistWithChannels(pl, items);
    setPlaylists(await loadPlaylists());
    setChannels(await loadChannels());
    notify(`Imported ${items.length} items from ${name}`);
  };

  const handleAddXtream = async (name: string, serverUrl: string, username: string, password: string) => {
    try {
      notify('Connecting to Xtream Codes…');
      const { playlist, items } = await fetchXtreamPlaylist(
        { name, serverUrl, username, password },
        settings.corsProxyUrl
      );
      await savePlaylistWithChannels(playlist, items);
      setPlaylists(await loadPlaylists());
      setChannels(await loadChannels());
      notify(`Loaded ${playlist.channelCount} live, ${playlist.vodCount} movies, ${playlist.seriesCount} series`);
    } catch (err: any) {
      notify(err?.message || 'Xtream login failed');
    }
  };

  const handleRefreshPlaylist = async (pl: PlaylistSource) => {
    if (pl.type === 'm3u' && pl.url) {
      try {
        const res = await fetchWithOptionalProxy(pl.url, settings.corsProxyUrl);
        const text = await res.text();
        const items = parseM3U(text, pl.id, pl.name, pl.renames, pl.hiddenIds);
        await savePlaylistWithChannels({ ...pl, channelCount: items.length, lastUpdated: Date.now() }, items);
        setPlaylists(await loadPlaylists());
        setChannels(await loadChannels());
        notify(`Refreshed ${pl.name} (${items.length} items)`);
      } catch {
        notify('Refresh failed');
      }
    } else if (pl.type === 'xtream' && pl.url && pl.username && pl.password) {
      const { playlist, items } = await fetchXtreamPlaylist(
        {
          name: pl.name,
          serverUrl: pl.url,
          username: pl.username,
          password: pl.password,
          existingId: pl.id,
          renames: pl.renames,
          hiddenIds: pl.hiddenIds,
        },
        settings.corsProxyUrl
      );
      await savePlaylistWithChannels(playlist, items);
      setPlaylists(await loadPlaylists());
      setChannels(await loadChannels());
      notify(`Refreshed ${pl.name}`);
    }
  };

  const handleImportXmltvText = async (xmlText: string) => {
    const programs = parseXMLTV(xmlText);
    if (!programs.length) {
      notify('No current XMLTV programmes found');
      return;
    }
    await saveEpgPrograms(programs);
    setEpg(await loadEpgPrograms());
    notify(`Imported ${programs.length} EPG programmes`);
  };

  const handleImportXmltvUrl = async (url: string) => {
    try {
      const res = await fetchWithOptionalProxy(url, settings.corsProxyUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await handleImportXmltvText(await res.text());
    } catch (err: any) {
      notify(err?.message || 'Failed to fetch XMLTV EPG');
    }
  };

  // Play action
  const startPlayback = (
    item: MediaItem,
    streamUrl: string,
    episode?: MediaEpisode,
    subtitleTracks?: SubtitleResult[],
    startPositionSec?: number
  ) => {
    setSelectedItem(null);
    setPlayback({
      item,
      streamUrl,
      episode,
      subtitleTracks,
      startPositionSec,
      title: item.title,
      subtitle: episode ? `S${episode.season}E${episode.episode} · ${episode.title}` : item.genres.slice(0, 2).join(' · '),
      isLive: item.kind === 'live',
      allChannels: item.kind === 'live' ? liveChannels : undefined,
    });
  };

  const handleSaveProgress = async (posSec: number, durSec: number, completed?: boolean) => {
    if (!playback) return;
    const entry: WatchEntry = {
      id: `${activeProfile.id}::${playback.episode?.id || playback.item.id}`,
      mediaId: playback.item.id,
      profileId: activeProfile.id,
      kind: playback.item.kind,
      title: playback.item.title,
      poster: playback.item.poster,
      backdrop: playback.item.backdrop,
      season: playback.episode?.season,
      episode: playback.episode?.episode,
      episodeTitle: playback.episode?.title,
      positionSec: posSec,
      durationSec: durSec,
      updatedAt: Date.now(),
      completed,
      streamUrl: playback.streamUrl,
    };
    await upsertHistory(entry);
    setHistory(await loadHistory(activeProfile.id));
  };

  const updateDownloadItem = useCallback(async (next: DownloadItem) => {
    setDownloads((prev) => {
      const idx = prev.findIndex((d) => d.id === next.id);
      if (idx === -1) return [next, ...prev];
      const copy = [...prev];
      copy[idx] = next;
      return copy;
    });
    await saveDownload(next);
  }, []);

  const handleSendToQBittorrent = async (
    infoHash: string,
    title: string,
    episode?: MediaEpisode
  ) => {
    const magnet = buildMagnetLink(infoHash, title);
    const dl: DownloadItem = {
      id: `qb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      mediaId: episode?.id || infoHash,
      title,
      url: '',
      magnetUrl: magnet,
      mode: 'qbittorrent',
      status: 'queued',
      progress: 0,
      season: episode?.season,
      episode: episode?.episode,
      createdAt: Date.now(),
    };

    if (!settings.qbittorrentUrl.trim()) {
      await updateDownloadItem({
        ...dl,
        status: 'skipped',
        error: 'Chưa cấu hình qBittorrent WebUI trong Cài đặt. Đã lưu link Magnet để bạn bấm mở trực tiếp.',
      });
      notify('Chưa cấu hình qBittorrent WebUI — đã copy Magnet, hãy dán vào qBittorrent hoặc cấu hình trong Cài đặt.');
      navigator.clipboard?.writeText(magnet).catch(() => {});
      return;
    }

    try {
      await sendMagnetsToQBittorrent([magnet], settings);
      await updateDownloadItem({
        ...dl,
        status: 'ready',
        progress: 100,
        error: 'Đã gửi sang qBittorrent WebUI',
      });
      notify(`Đã gửi "${title}" sang qBittorrent!`);
    } catch (err: any) {
      await updateDownloadItem({
        ...dl,
        status: 'error',
        progress: 0,
        error: err?.message || 'Không gửi được sang qBittorrent WebUI (CORS/Mixed Content). Dùng nút Mở qBittorrent.',
      });
      notify(err?.message || 'Không gửi được sang qBittorrent WebUI — dùng nút Mở qBittorrent hoặc kiểm tra Cài đặt.');
    }
  };

  const handleQueueDownload = async (
    item: MediaItem,
    url: string,
    opts?: { episode?: MediaEpisode; mode?: 'cache' | 'file' | 'qbittorrent' }
  ) => {
    const ep = opts?.episode;
    const label = ep
      ? `${item.title} S${String(ep.season).padStart(2, '0')}E${String(ep.episode).padStart(2, '0')} - ${ep.title}`
      : item.title;
    const dl: DownloadItem = {
      id: `dl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      mediaId: ep?.id || item.id,
      title: label,
      poster: item.poster,
      url,
      status: 'queued',
      progress: 0,
      mode: opts?.mode === 'file' ? 'file' : 'cache',
      seriesId: ep ? item.id : undefined,
      seriesTitle: ep ? item.title : undefined,
      season: ep?.season,
      episode: ep?.episode,
      createdAt: Date.now(),
    };
    await updateDownloadItem(dl);
    notify(
      dl.mode === 'file'
        ? `Đang tải file "${label}"…`
        : `Đang lưu offline "${label}"…`
    );
    executeDownloadTask(dl, settings.corsProxyUrl, updateDownloadItem);
  };

  const handleQueueSeriesDownload = async (
    item: MediaItem,
    episodes: MediaEpisode[],
    mode: 'cache' | 'file' | 'qbittorrent'
  ) => {
    if (!episodes.length) return;
    notify(`Đang chuẩn bị tải ${episodes.length} tập của "${item.title}"…`);

    const batchItems: DownloadItem[] = [];
    const qbQueue: { item: DownloadItem; magnet: string }[] = [];
    let skippedCount = 0;

    for (const ep of episodes) {
      const label = `${item.title} S${String(ep.season).padStart(2, '0')}E${String(ep.episode).padStart(2, '0')} - ${ep.title}`;
      let resolvedUrl = ep.streamUrl;
      let magnetUrl: string | undefined;
      let skipReason: string | undefined;

      if (!resolvedUrl || mode === 'qbittorrent') {
        const found = await fetchStreamsParallel(addons, 'series', ep.id, settings.corsProxyUrl);
        const bestDirect = mode !== 'qbittorrent' ? pickBestDirectStream(found) : null;
        const bestTorrent = pickBestTorrentStream(found);

        if (bestDirect?.url) {
          resolvedUrl = bestDirect.url;
        } else if (bestTorrent?.infoHash) {
          magnetUrl = buildMagnetLink(bestTorrent.infoHash, label);
          if (!settings.qbittorrentUrl.trim()) {
            skipReason = 'Chỉ có nguồn Torrent — bấm "Mở qBittorrent" hoặc cấu hình WebUI trong Cài đặt.';
          }
        } else if (!resolvedUrl) {
          skipReason = 'Không tìm thấy nguồn HTTP hoặc Torrent từ các addon đã cài.';
        }
      }

      const useQb = Boolean(magnetUrl && (!resolvedUrl || mode === 'qbittorrent'));
      const dl: DownloadItem = {
        id: `dl_${Date.now()}_s${ep.season}e${ep.episode}_${Math.random().toString(36).slice(2, 5)}`,
        mediaId: ep.id,
        title: label,
        poster: item.poster,
        url: useQb ? '' : resolvedUrl || '',
        magnetUrl,
        status: useQb
          ? settings.qbittorrentUrl.trim()
            ? 'queued'
            : 'skipped'
          : resolvedUrl
            ? 'queued'
            : 'skipped',
        progress: 0,
        error: skipReason,
        mode: useQb ? 'qbittorrent' : mode === 'file' ? 'file' : 'cache',
        seriesId: item.id,
        seriesTitle: item.title,
        season: ep.season,
        episode: ep.episode,
        createdAt: Date.now(),
      };

      if (useQb && magnetUrl && settings.qbittorrentUrl.trim()) {
        qbQueue.push({ item: dl, magnet: magnetUrl });
      } else if (dl.status === 'skipped') {
        skippedCount++;
      }

      batchItems.push(dl);
      await updateDownloadItem(dl);
    }

    // Batch send torrents to qBittorrent WebUI if configured
    if (qbQueue.length > 0) {
      try {
        await sendMagnetsToQBittorrent(
          qbQueue.map((q) => q.magnet),
          settings
        );
        for (const q of qbQueue) {
          await updateDownloadItem({
            ...q.item,
            status: 'ready',
            progress: 100,
            error: 'Đã gửi sang qBittorrent WebUI',
          });
        }
        notify(`Đã gửi ${qbQueue.length} tập sang qBittorrent!`);
      } catch (err: any) {
        for (const q of qbQueue) {
          await updateDownloadItem({
            ...q.item,
            status: 'error',
            progress: 0,
            error: err?.message || 'Không gửi được sang qBittorrent WebUI (CORS/Mixed Content).',
          });
        }
        notify(err?.message || 'Lỗi gửi sang qBittorrent — hãy kiểm tra Cài đặt hoặc bấm Mở qBittorrent.');
      }
    }

    const runnable = batchItems.filter((d) => d.status === 'queued' && d.mode !== 'qbittorrent');
    setSelectedItem(null);
    setActiveTab('library');

    if (runnable.length > 0) {
      notify(
        `Đã xếp hàng ${runnable.length} tập${qbQueue.length ? ` · ${qbQueue.length} tập gửi qBittorrent` : ''}${skippedCount ? ` · ${skippedCount} bỏ qua` : ''}.`
      );
      void runBatchDownloads(runnable, settings.corsProxyUrl, updateDownloadItem, 2);
    } else if (qbQueue.length === 0 && skippedCount > 0) {
      notify(`Đã lưu ${skippedCount} link Magnet/bỏ qua. Xem chi tiết ở Thư viện.`);
    }
  };

  const handleSwitchProfile = async (id: string) => {
    const target = profiles.find((p) => p.id === id);
    if (!target) return;
    if (target.pinHash) {
      setPinPrompt({ profile: target, value: '' });
      return;
    }
    updateSettings({ activeProfileId: id });
    setFavourites(await loadFavourites(id));
    setHistory(await loadHistory(id));
    notify(`Switched to ${target.name}`);
  };

  const navItems: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: t(settings.language, 'nav_home'), icon: <Home size={20} /> },
    { id: 'live', label: t(settings.language, 'nav_live'), icon: <Tv size={20} /> },
    { id: 'movies', label: t(settings.language, 'nav_movies'), icon: <Film size={20} /> },
    { id: 'series', label: t(settings.language, 'nav_series'), icon: <Clapperboard size={20} /> },
    { id: 'guide', label: t(settings.language, 'nav_guide'), icon: <CalendarClock size={20} /> },
    { id: 'library', label: t(settings.language, 'nav_library'), icon: <Bookmark size={20} /> },
    { id: 'search', label: t(settings.language, 'nav_search'), icon: <Search size={20} /> },
    { id: 'addons', label: t(settings.language, 'nav_addons'), icon: <Puzzle size={20} /> },
    { id: 'settings', label: t(settings.language, 'nav_settings'), icon: <Settings size={20} /> },
  ];

  const mobileNav = navItems.slice(0, 5); // Home, Live, Movies, Series, Guide

  const filteredMovies = allMovies.filter((m) => matchesMood(m, activeMood));
  const filteredSeries = allSeries.filter((s) => matchesMood(s, activeMood));

  const relatedItems = useMemo(() => {
    if (!selectedItem) return [];
    const pool = selectedItem.kind === 'series' ? allSeries : allMovies;
    return pool.filter(
      (i) =>
        i.id !== selectedItem.id &&
        i.genres.some((g) => selectedItem.genres.includes(g))
    );
  }, [selectedItem, allMovies, allSeries]);

  return (
    <div className="lm-shell">
      <div className="lm-ambient" />

      {/* Desktop / Tablet / Fold Navigation Rail */}
      <nav className="lm-rail" aria-label="Primary navigation">
        <button
          type="button"
          className="lm-rail-brand"
          onClick={() => setActiveTab('home')}
          aria-label="Lumora Home"
        >
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="Lumora" style={{ width: 40, height: 40, borderRadius: 12 }} />
        </button>

        {navItems.slice(0, 7).map((item) => (
          <button
            key={item.id}
            type="button"
            className={`lm-rail-btn ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => setActiveTab(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}

        <div className="lm-rail-spacer" />

        {navItems.slice(7).map((item) => (
          <button
            key={item.id}
            type="button"
            className={`lm-rail-btn ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => setActiveTab(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      {/* Main Content */}
      <main className="lm-main">
        {/* Sticky Header */}
        <header className="lm-topbar">
          <h1 className="lm-topbar-title">
            <img
              src={`${import.meta.env.BASE_URL}favicon.svg`}
              alt=""
              style={{ width: 28, height: 28, borderRadius: 8, display: 'inline-block' }}
            />
            {activeTab === 'home' ? 'Lumora' : navItems.find((n) => n.id === activeTab)?.label}
          </h1>

          <div className="lm-topbar-actions">
            {installEvent && (
              <button
                type="button"
                className="lm-btn lm-btn-tonal lm-btn-sm"
                onClick={async () => {
                  installEvent.prompt();
                  setInstallEvent(null);
                }}
              >
                <Download size={14} /> {t(settings.language, 'install_app')}
              </button>
            )}
            <button
              type="button"
              className="lm-icon-btn"
              onClick={() => setActiveTab('search')}
              aria-label="Search"
            >
              <Search size={18} />
            </button>
            <button
              type="button"
              className="lm-icon-btn"
              onClick={() => setActiveTab('addons')}
              aria-label="Addons"
            >
              <Puzzle size={18} />
            </button>
            <button
              type="button"
              className="lm-icon-btn"
              onClick={() => setActiveTab('settings')}
              aria-label="Profile & Settings"
              style={{
                background: activeProfile.avatarColor,
                color: '#12100e',
                fontWeight: 800,
                border: 'none',
              }}
            >
              {activeProfile.avatarInitial}
            </button>
          </div>
        </header>

        {/* HOME */}
        {activeTab === 'home' && (
          <div className="lm-container">
            {/* Hero Carousel */}
            {activeHero ? (
              <section className="lm-hero">
                {(activeHero.backdrop || activeHero.poster) && (
                  <img
                    className="lm-hero-bg"
                    src={activeHero.backdrop || activeHero.poster}
                    alt={activeHero.title}
                  />
                )}
                <div className="lm-hero-scrim" />
                <div className="lm-hero-content">
                  <div className="lm-hero-meta">
                    <span className="lm-badge">
                      {activeHero.kind === 'series' ? 'SERIES' : 'MOVIE'}
                    </span>
                    {activeHero.year && <span>{activeHero.year}</span>}
                    {activeHero.rating && <span>★ {activeHero.rating.toFixed(1)}</span>}
                    {activeHero.genres.slice(0, 2).map((g) => (
                      <span key={g}>{g}</span>
                    ))}
                  </div>
                  <h2 className="lm-hero-title">{activeHero.title}</h2>
                  {activeHero.overview && (
                    <p className="lm-hero-overview">{activeHero.overview}</p>
                  )}
                  <div className="lm-hero-actions">
                    <button
                      type="button"
                      className="lm-btn lm-btn-primary"
                      onClick={() => setSelectedItem(activeHero)}
                    >
                      <Play size={16} fill="currentColor" />
                      {t(settings.language, 'play')}
                    </button>
                    <button
                      type="button"
                      className="lm-btn lm-btn-surface"
                      onClick={() => setSelectedItem(activeHero)}
                    >
                      <Info size={16} />
                      {t(settings.language, 'details')}
                    </button>
                  </div>
                </div>
                <div className="lm-hero-dots">
                  {heroItems.map((h, i) => (
                    <button
                      key={h.id}
                      type="button"
                      className={`lm-hero-dot ${i === heroIdx % heroItems.length ? 'active' : ''}`}
                      onClick={() => setHeroIdx(i)}
                      aria-label={`Slide ${i + 1}`}
                    />
                  ))}
                </div>
              </section>
            ) : loadingCatalog ? (
              <div className="lm-skeleton" style={{ height: 340, marginBottom: 24 }} />
            ) : (
              <div className="lm-panel lm-col" style={{ marginBottom: 24, textAlign: 'center', padding: 36 }}>
                <h2 style={{ fontFamily: 'var(--lm-font-display)', margin: 0 }}>
                  {t(settings.language, 'no_sources_title')}
                </h2>
                <p className="lm-muted" style={{ maxWidth: 480, margin: '8px auto 16px' }}>
                  {t(settings.language, 'no_sources_desc')}
                </p>
                <div className="lm-row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
                  <button type="button" className="lm-btn lm-btn-primary" onClick={() => setActiveTab('settings')}>
                    <Plus size={16} /> {t(settings.language, 'add_playlist')}
                  </button>
                  <button type="button" className="lm-btn lm-btn-tonal" onClick={() => setActiveTab('addons')}>
                    <Puzzle size={16} /> {t(settings.language, 'install_addon')}
                  </button>
                </div>
              </div>
            )}

            {/* Moods Filter Row */}
            <div className="lm-chip-row" style={{ marginBottom: 14 }}>
              {MOODS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className={`lm-chip ${activeMood === m.key ? 'active' : ''}`}
                  onClick={() => setActiveMood(m.key)}
                >
                  {t(settings.language, m.labelKey)}
                </button>
              ))}
            </div>

            {/* Continue Watching */}
            {history.length > 0 && (
              <section className="lm-section">
                <div className="lm-section-head">
                  <h3 className="lm-section-title">{t(settings.language, 'continue_watching')}</h3>
                </div>
                <div className="lm-row-scroll">
                  {history.slice(0, 10).map((entry) => {
                    const pct = entry.durationSec > 0 ? Math.min(100, (entry.positionSec / entry.durationSec) * 100) : 0;
                    return (
                      <div
                        key={entry.id}
                        className="lm-cw-card"
                        onClick={() => {
                          if (entry.streamUrl) {
                            startPlayback(
                              {
                                id: entry.mediaId,
                                kind: entry.kind,
                                title: entry.title,
                                genres: [],
                                poster: entry.poster,
                                backdrop: entry.backdrop,
                                streamUrl: entry.streamUrl,
                              },
                              entry.streamUrl,
                              undefined,
                              undefined,
                              entry.positionSec
                            );
                          }
                        }}
                      >
                        <div className="lm-cw-thumb">
                          {(entry.backdrop || entry.poster) && (
                            <img src={entry.backdrop || entry.poster} alt={entry.title} />
                          )}
                          <div className="lm-progress-track">
                            <div className="lm-progress-fill" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                        <div className="lm-cw-body">
                          <div style={{ fontWeight: 700, fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {entry.title}
                          </div>
                          <div className="lm-small lm-muted">
                            {entry.episode ? `S${entry.season}E${entry.episode} · ` : ''}
                            {formatDuration(entry.positionSec)} / {formatDuration(entry.durationSec)}
                            {entry.durationSec > entry.positionSec
                              ? ` · ${t(settings.language, 'ends_at')} ${formatFinishTime(entry.durationSec - entry.positionSec)}`
                              : ''}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Pick for me */}
            {pickForMeItem && (
              <section className="lm-pick-card">
                {pickForMeItem.poster && (
                  <img className="lm-pick-poster" src={pickForMeItem.poster} alt={pickForMeItem.title} />
                )}
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div className="lm-badge" style={{ marginBottom: 6 }}>
                    <Sparkles size={12} /> {t(settings.language, 'pick_for_me')}
                  </div>
                  <h3 style={{ fontFamily: 'var(--lm-font-display)', fontSize: 22, margin: '0 0 4px' }}>
                    {pickForMeItem.title}
                  </h3>
                  <div className="lm-small lm-muted">
                    {[pickForMeItem.year, pickForMeItem.genres.slice(0, 2).join(', '), pickForMeItem.rating ? `★ ${pickForMeItem.rating.toFixed(1)}` : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                <div className="lm-row">
                  <button
                    type="button"
                    className="lm-btn lm-btn-primary"
                    onClick={() => setSelectedItem(pickForMeItem)}
                  >
                    <Play size={15} fill="currentColor" /> {t(settings.language, 'play')}
                  </button>
                  <button
                    type="button"
                    className="lm-btn lm-btn-surface"
                    onClick={() => setPickSeed((s) => s + 1 + Math.floor(Math.random() * 5))}
                  >
                    <Shuffle size={15} /> {t(settings.language, 'try_again')}
                  </button>
                </div>
              </section>
            )}

            {/* Events Now / Live preview */}
            {liveChannels.length > 0 && (
              <section className="lm-section">
                <div className="lm-section-head">
                  <h3 className="lm-section-title">
                    <span className="lm-badge lm-badge-live">LIVE</span>
                    {t(settings.language, 'events_now')}
                  </h3>
                  <button type="button" className="lm-btn lm-btn-surface lm-btn-sm" onClick={() => setMultiviewOpen(true)}>
                    <LayoutGrid size={14} /> {t(settings.language, 'multiview')}
                  </button>
                </div>
                <div className="lm-grid-channels">
                  {liveChannels.slice(0, 6).map((ch) => {
                    const prog = getCurrentProgram(ch);
                    return (
                      <div
                        key={ch.id}
                        className="lm-channel-card"
                        onClick={() => ch.streamUrl && startPlayback(ch, ch.streamUrl)}
                      >
                        <div className="lm-channel-logo">
                          {ch.poster ? <img src={ch.poster} alt={ch.title} /> : ch.title.slice(0, 2).toUpperCase()}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {ch.title}
                          </div>
                          <div className="lm-small lm-muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {prog ? prog.title : ch.group || 'Live TV'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* For You */}
            {forYouItems.length > 0 && (
              <section className="lm-section">
                <div className="lm-section-head">
                  <h3 className="lm-section-title">
                    <Sparkles size={18} color="var(--lm-accent)" />
                    {t(settings.language, 'for_you')}
                  </h3>
                </div>
                <div className="lm-row-scroll">
                  {forYouItems.map((item) => (
                    <PosterCard key={item.id} item={item} onSelect={setSelectedItem} />
                  ))}
                </div>
              </section>
            )}

            {/* Top 10 Movies */}
            {filteredMovies.length > 0 && (
              <section className="lm-section">
                <div className="lm-section-head">
                  <h3 className="lm-section-title">{t(settings.language, 'top_10_movies')}</h3>
                  <button type="button" className="lm-btn lm-btn-surface lm-btn-sm" onClick={() => setActiveTab('movies')}>
                    See all
                  </button>
                </div>
                <div className="lm-row-scroll">
                  {filteredMovies.slice(0, 10).map((m, i) => (
                    <PosterCard key={m.id} item={m} showRank={i + 1} onSelect={setSelectedItem} />
                  ))}
                </div>
              </section>
            )}

            {/* Top 10 Series */}
            {filteredSeries.length > 0 && (
              <section className="lm-section">
                <div className="lm-section-head">
                  <h3 className="lm-section-title">{t(settings.language, 'top_10_series')}</h3>
                  <button type="button" className="lm-btn lm-btn-surface lm-btn-sm" onClick={() => setActiveTab('series')}>
                    See all
                  </button>
                </div>
                <div className="lm-row-scroll">
                  {filteredSeries.slice(0, 10).map((s, i) => (
                    <PosterCard key={s.id} item={s} showRank={i + 1} onSelect={setSelectedItem} />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* LIVE TV */}
        {activeTab === 'live' && (
          <div className="lm-container lm-col" style={{ gap: 16 }}>
            <div className="lm-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <div className="lm-chip-row" style={{ flex: 1, padding: 0 }}>
                {liveGroups.slice(0, 20).map((g) => (
                  <button
                    key={g}
                    type="button"
                    className={`lm-chip ${liveGroup === g ? 'active' : ''}`}
                    onClick={() => setLiveGroup(g)}
                  >
                    {g}
                  </button>
                ))}
              </div>
              {liveChannels.length > 0 && (
                <button type="button" className="lm-btn lm-btn-tonal lm-btn-sm" onClick={() => setMultiviewOpen(true)}>
                  <LayoutGrid size={15} /> {t(settings.language, 'multiview')}
                </button>
              )}
            </div>

            {filteredLive.length === 0 ? (
              <div className="lm-panel" style={{ textAlign: 'center', padding: 36 }}>
                <Tv size={36} opacity={0.5} />
                <h3>No live channels yet</h3>
                <p className="lm-muted lm-small">
                  Add an M3U/M3U8 playlist or Xtream Codes login in Settings to browse Live TV.
                </p>
                <button type="button" className="lm-btn lm-btn-primary" onClick={() => setActiveTab('settings')}>
                  {t(settings.language, 'add_playlist')}
                </button>
              </div>
            ) : (
              <div className="lm-grid-channels">
                {filteredLive.map((ch) => {
                  const prog = getCurrentProgram(ch);
                  return (
                    <div
                      key={ch.id}
                      className="lm-channel-card"
                      onClick={() => ch.streamUrl && startPlayback(ch, ch.streamUrl)}
                    >
                      <div className="lm-channel-logo">
                        {ch.poster ? <img src={ch.poster} alt={ch.title} /> : ch.title.slice(0, 2).toUpperCase()}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {ch.title}
                        </div>
                        <div className="lm-small lm-muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {prog ? prog.title : ch.group || 'Live'}
                        </div>
                      </div>
                      <span className="lm-badge lm-badge-live">LIVE</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* MOVIES */}
        {activeTab === 'movies' && (
          <div className="lm-container lm-col" style={{ gap: 14 }}>
            <div className="lm-chip-row">
              {MOODS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className={`lm-chip ${activeMood === m.key ? 'active' : ''}`}
                  onClick={() => setActiveMood(m.key)}
                >
                  {t(settings.language, m.labelKey)}
                </button>
              ))}
            </div>
            <div className="lm-grid-posters">
              {filteredMovies.map((m) => (
                <PosterCard key={m.id} item={m} onSelect={setSelectedItem} />
              ))}
            </div>
          </div>
        )}

        {/* SERIES */}
        {activeTab === 'series' && (
          <div className="lm-container lm-col" style={{ gap: 14 }}>
            <div className="lm-chip-row">
              {MOODS.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  className={`lm-chip ${activeMood === m.key ? 'active' : ''}`}
                  onClick={() => setActiveMood(m.key)}
                >
                  {t(settings.language, m.labelKey)}
                </button>
              ))}
            </div>
            <div className="lm-grid-posters">
              {filteredSeries.map((s) => (
                <PosterCard key={s.id} item={s} onSelect={setSelectedItem} />
              ))}
            </div>
          </div>
        )}

        {/* TV GUIDE (XMLTV EPG) */}
        {activeTab === 'guide' && (
          <div className="lm-container lm-col" style={{ gap: 14 }}>
            {epg.length === 0 ? (
              <div className="lm-panel" style={{ textAlign: 'center', padding: 36 }}>
                <CalendarClock size={36} opacity={0.5} />
                <h3>No TV guide loaded</h3>
                <p className="lm-muted lm-small">
                  Import an XMLTV EPG URL or .xml file in Settings to view the live programme timeline.
                </p>
                <button type="button" className="lm-btn lm-btn-primary" onClick={() => setActiveTab('settings')}>
                  Open Settings
                </button>
              </div>
            ) : (
              liveChannels.slice(0, 40).map((ch) => {
                const progs =
                  (ch.tvgId && epgByChannel.get(ch.tvgId.toLowerCase())) ||
                  epgByChannel.get(ch.title.toLowerCase()) ||
                  [];
                const upcoming = progs.filter((p) => p.end >= Date.now()).slice(0, 4);
                return (
                  <div key={ch.id} className="lm-panel" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
                    <button
                      type="button"
                      className="lm-row"
                      style={{ width: 200, border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 0, textAlign: 'start' }}
                      onClick={() => ch.streamUrl && startPlayback(ch, ch.streamUrl)}
                    >
                      <div className="lm-channel-logo" style={{ width: 42, height: 42 }}>
                        {ch.poster ? <img src={ch.poster} alt={ch.title} /> : ch.title.slice(0, 2)}
                      </div>
                      <strong style={{ fontSize: 13.5 }}>{ch.title}</strong>
                    </button>
                    <div className="lm-row-scroll" style={{ flex: 1 }}>
                      {upcoming.length > 0 ? (
                        upcoming.map((p) => {
                          const now = Date.now();
                          const isLiveNow = p.start <= now && p.end >= now;
                          const pct = isLiveNow ? Math.round(((now - p.start) / (p.end - p.start)) * 100) : 0;
                          return (
                            <div
                              key={p.id}
                              style={{
                                minWidth: 210,
                                padding: 10,
                                borderRadius: 12,
                                background: isLiveNow ? 'var(--lm-accent-container)' : 'var(--lm-surface-2)',
                                border: '1px solid var(--lm-border)',
                              }}
                            >
                              <div className="lm-small" style={{ opacity: 0.8 }}>
                                {new Date(p.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} –{' '}
                                {new Date(p.end).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </div>
                              <div style={{ fontWeight: 700, fontSize: 13, marginTop: 2 }}>{p.title}</div>
                              {isLiveNow && (
                                <div className="lm-progress-track" style={{ position: 'relative', marginTop: 6, borderRadius: 99 }}>
                                  <div className="lm-progress-fill" style={{ width: `${pct}%` }} />
                                </div>
                              )}
                            </div>
                          );
                        })
                      ) : (
                        <span className="lm-small lm-muted">No schedule data for this channel</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* LIBRARY & DOWNLOADS */}
        {activeTab === 'library' && (
          <div className="lm-container lm-col" style={{ gap: 24 }}>
            <section>
              <h3 className="lm-section-title" style={{ marginBottom: 12 }}>
                <Heart size={18} color="var(--lm-accent)" /> Favourites ({favourites.length})
              </h3>
              {favourites.length === 0 ? (
                <div className="lm-panel lm-muted lm-small">No favourites saved for {activeProfile.name} yet.</div>
              ) : (
                <div className="lm-grid-posters">
                  {favourites.map((item) => (
                    <PosterCard key={item.id} item={item} onSelect={setSelectedItem} />
                  ))}
                </div>
              )}
            </section>

            <section>
              <h3 className="lm-section-title" style={{ marginBottom: 12 }}>
                <Download size={18} color="var(--lm-accent)" /> Tải xuống ngoại tuyến ({downloads.length})
              </h3>
              {downloads.length === 0 ? (
                <div className="lm-panel lm-muted lm-small">
                  Chưa có mục tải xuống nào. Bạn có thể bấm <strong>Tải cả mùa</strong> / <strong>Tải cả series</strong> trong trang chi tiết phim bộ hoặc bấm <strong>Tải</strong> trên từng nguồn HTTP trực tiếp.
                </div>
              ) : (
                <div className="lm-col" style={{ gap: 10 }}>
                  {(() => {
                    const readyCount = downloads.filter((d) => d.status === 'ready').length;
                    const activeCount = downloads.filter((d) => d.status === 'downloading' || d.status === 'queued').length;
                    const seriesGroups = new Set(downloads.map((d) => d.seriesTitle).filter(Boolean)).size;
                    const allMagnets = downloads.map((d) => d.magnetUrl).filter((m): m is string => Boolean(m));
                    return (
                      <div className="lm-panel lm-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', padding: '12px 16px' }}>
                        <div className="lm-small">
                          <strong>{readyCount}/{downloads.length}</strong> hoàn tất
                          {activeCount > 0 ? ` · ${activeCount} đang tải/xếp hàng` : ''}
                          {seriesGroups > 0 ? ` · ${seriesGroups} series` : ''}
                        </div>
                        <div className="lm-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                          {allMagnets.length > 0 && (
                            <button
                              type="button"
                              className="lm-btn lm-btn-tonal lm-btn-sm"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(allMagnets.join('\n'));
                                  notify(`Đã copy ${allMagnets.length} link Magnet — dán 1 lần vào qBittorrent!`);
                                } catch {
                                  notify('Không copy tự động được (trình duyệt chặn quyền clipboard).');
                                }
                              }}
                            >
                              <Copy size={13} /> Copy tất cả Magnet ({allMagnets.length})
                            </button>
                          )}
                          <button
                            type="button"
                            className="lm-btn lm-btn-surface lm-btn-sm"
                            onClick={async () => {
                              for (const d of downloads) {
                                if (d.status === 'downloading') cancelDownloadTask(d.id);
                                if (d.url && d.mode !== 'file') await removeOfflineCacheEntry(d.url);
                                await deleteDownload(d.id);
                              }
                              setDownloads([]);
                              notify('Đã xóa danh sách tải xuống');
                            }}
                          >
                            <Trash2 size={13} /> Xóa tất cả
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {downloads.map((d) => (
                    <div
                      key={d.id}
                      className="lm-panel lm-col"
                      style={{ padding: 14, gap: 8 }}
                    >
                      <div className="lm-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 700, fontSize: 14 }}>
                            {d.title}
                          </div>
                          <div className="lm-small lm-muted" style={{ marginTop: 2 }}>
                            {d.mode === 'qbittorrent'
                              ? 'qBittorrent'
                              : d.mode === 'file'
                                ? 'Tải file'
                                : 'Lưu offline'}{' '}
                            ·{' '}
                            {d.status === 'ready'
                              ? `Hoàn tất${d.sizeBytes ? ` (${formatBytes(d.sizeBytes)})` : ''}`
                              : d.status === 'downloading'
                                ? `Đang tải ${d.progress}%${d.bytesLoaded ? ` (${formatBytes(d.bytesLoaded)}${d.bytesTotal ? ` / ${formatBytes(d.bytesTotal)}` : ''})` : ''}`
                                : d.status === 'queued'
                                  ? 'Đang chờ trong hàng đợi…'
                                  : d.status === 'skipped'
                                    ? 'Đã bỏ qua'
                                    : 'Lỗi'}
                            {d.error ? ` · ${d.error}` : ''}
                          </div>
                        </div>

                        <div className="lm-row" style={{ flexShrink: 0, gap: 6, flexWrap: 'wrap' }}>
                          {d.magnetUrl && (
                            <>
                              <button
                                type="button"
                                className="lm-btn lm-btn-primary lm-btn-sm"
                                onClick={async () => {
                                  if (!settings.qbittorrentUrl.trim()) {
                                    navigator.clipboard?.writeText(d.magnetUrl!).catch(() => {});
                                    notify('Chưa cấu hình qBittorrent WebUI — đã copy Magnet!');
                                    setActiveTab('settings');
                                    return;
                                  }
                                  try {
                                    await sendMagnetsToQBittorrent([d.magnetUrl!], settings);
                                    await updateDownloadItem({
                                      ...d,
                                      status: 'ready',
                                      progress: 100,
                                      error: 'Đã gửi sang qBittorrent WebUI',
                                    });
                                    notify(`Đã gửi "${d.title}" sang qBittorrent!`);
                                  } catch (err: any) {
                                    notify(err?.message || 'Lỗi gửi sang qBittorrent WebUI');
                                  }
                                }}
                              >
                                <Download size={13} /> Gửi qBittorrent
                              </button>
                              <button
                                type="button"
                                className="lm-btn lm-btn-surface lm-btn-sm"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(d.magnetUrl!);
                                    notify(`Đã copy Magnet: ${d.title}`);
                                  } catch {
                                    notify('Không copy tự động được.');
                                  }
                                }}
                              >
                                <Copy size={13} /> Copy Magnet
                              </button>
                              <a
                                className="lm-btn lm-btn-tonal lm-btn-sm"
                                href={d.magnetUrl}
                              >
                                Mở qBittorrent
                              </a>
                            </>
                          )}

                          {d.status === 'ready' && d.mode === 'cache' && d.url && (
                            <button
                              type="button"
                              className="lm-btn lm-btn-primary lm-btn-sm"
                              onClick={async () => {
                                const blobUrl = await getOfflinePlaybackUrl(d.url);
                                if (!blobUrl) {
                                  notify('Không tìm thấy bản cache offline; thử phát online hoặc tải lại.');
                                  return;
                                }
                                startPlayback(
                                  {
                                    id: d.mediaId,
                                    kind: d.season ? 'series' : 'movie',
                                    title: d.title,
                                    genres: ['Offline'],
                                    poster: d.poster,
                                    streamUrl: blobUrl,
                                  },
                                  blobUrl
                                );
                              }}
                            >
                              <Play size={13} fill="currentColor" /> Phát offline
                            </button>
                          )}

                          {d.url && (
                            <button
                              type="button"
                              className="lm-btn lm-btn-surface lm-btn-sm"
                              onClick={() =>
                                triggerBrowserFileDownload(
                                  d.url,
                                  `${sanitizeFilename(d.title)}.${guessExtension(d.url)}`
                                )
                              }
                            >
                              <Download size={13} /> Lưu file
                            </button>
                          )}

                          {d.status === 'downloading' && (
                            <button
                              type="button"
                              className="lm-btn lm-btn-danger lm-btn-sm"
                              onClick={() => cancelDownloadTask(d.id)}
                            >
                              Hủy
                            </button>
                          )}

                          {d.status === 'error' && d.url && (
                            <button
                              type="button"
                              className="lm-btn lm-btn-tonal lm-btn-sm"
                              onClick={() => executeDownloadTask(d, settings.corsProxyUrl, updateDownloadItem)}
                            >
                              Thử lại
                            </button>
                          )}

                          <button
                            type="button"
                            className="lm-icon-btn"
                            aria-label="Remove download"
                            onClick={async () => {
                              if (d.status === 'downloading') cancelDownloadTask(d.id);
                              if (d.url && d.mode !== 'file') await removeOfflineCacheEntry(d.url);
                              await deleteDownload(d.id);
                              setDownloads(await loadDownloads());
                            }}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>

                      {(d.status === 'downloading' || d.status === 'ready') && (
                        <div className="lm-progress-track" style={{ position: 'relative', borderRadius: 99, height: 5 }}>
                          <div className="lm-progress-fill" style={{ width: `${d.progress}%`, borderRadius: 99 }} />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {history.length > 0 && (
              <section>
                <h3 className="lm-section-title" style={{ marginBottom: 12 }}>Watch History ({history.length})</h3>
                <div className="lm-col">
                  {history.slice(0, 20).map((h) => (
                    <div key={h.id} className="lm-panel lm-row" style={{ justifyContent: 'space-between', padding: 12 }}>
                      <div>
                        <div style={{ fontWeight: 700 }}>{h.title}</div>
                        <div className="lm-small lm-muted">
                          {h.episode ? `S${h.season}E${h.episode} · ` : ''}
                          {formatDuration(h.positionSec)} / {formatDuration(h.durationSec)}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="lm-icon-btn"
                        onClick={async () => {
                          await removeHistory(h.id);
                          setHistory(await loadHistory(activeProfile.id));
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* SEARCH */}
        {activeTab === 'search' && (
          <div className="lm-container lm-col" style={{ gap: 18 }}>
            <input
              className="lm-input"
              style={{ fontSize: 16, padding: '14px 18px', borderRadius: 999 }}
              placeholder={t(settings.language, 'search_placeholder')}
              value={searchQuery}
              onChange={(e) => runSearch(e.target.value)}
              autoFocus
            />
            {searching && <div className="lm-small lm-muted">Searching Stremio catalogs…</div>}
            <div className="lm-grid-posters">
              {searchResults.map((item) => (
                <PosterCard
                  key={item.id}
                  item={item}
                  onSelect={(i) => {
                    if (i.kind === 'live' && i.streamUrl) startPlayback(i, i.streamUrl);
                    else setSelectedItem(i);
                  }}
                />
              ))}
            </div>
          </div>
        )}

        {/* ADDONS */}
        {activeTab === 'addons' && (
          <AddonsView
            addons={addons}
            pluginRepos={pluginRepos}
            settings={settings}
            onAddAddon={async (a) => {
              await saveAddon(a);
              setAddons(await loadAddons());
            }}
            onToggleAddon={async (a) => {
              await saveAddon({ ...a, enabled: !a.enabled });
              setAddons(await loadAddons());
            }}
            onDeleteAddon={async (id) => {
              await deleteAddon(id);
              setAddons(await loadAddons());
              notify('Addon removed');
            }}
            onAddPluginRepo={async (r) => {
              await savePluginRepo(r);
              setPluginRepos(await loadPluginRepos());
            }}
            onDeletePluginRepo={async (id) => {
              await deletePluginRepo(id);
              setPluginRepos(await loadPluginRepos());
            }}
            onUpdateSettings={updateSettings}
            onNotify={notify}
          />
        )}

        {/* SETTINGS */}
        {activeTab === 'settings' && (
          <SettingsView
            settings={settings}
            playlists={playlists}
            profiles={profiles}
            activeProfile={activeProfile}
            onUpdateSettings={updateSettings}
            onAddM3UUrl={handleAddM3UUrl}
            onAddM3UText={handleAddM3UText}
            onAddXtream={handleAddXtream}
            onRefreshPlaylist={handleRefreshPlaylist}
            onDeletePlaylist={async (id) => {
              await deletePlaylist(id);
              setPlaylists(await loadPlaylists());
              setChannels(await loadChannels());
              notify('Playlist deleted');
            }}
            onImportXmltvText={handleImportXmltvText}
            onImportXmltvUrl={handleImportXmltvUrl}
            onSaveProfile={async (p) => {
              await saveProfile(p);
              setProfiles(await loadProfiles());
            }}
            onDeleteProfile={async (id) => {
              await deleteProfile(id);
              const next = await loadProfiles();
              setProfiles(next);
              if (settings.activeProfileId === id) {
                updateSettings({ activeProfileId: next[0]?.id || 'default' });
              }
            }}
            onSwitchProfile={handleSwitchProfile}
            onReloadAll={reloadAll}
            onNotify={notify}
          />
        )}
      </main>

      {/* Mobile Floating Bottom Navigation */}
      <nav className="lm-bottom-nav" aria-label="Bottom navigation">
        {mobileNav.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`lm-bnav-btn ${activeTab === item.id ? 'active' : ''}`}
            onClick={() => setActiveTab(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
        <button
          type="button"
          className={`lm-bnav-btn ${activeTab === 'library' ? 'active' : ''}`}
          onClick={() => setActiveTab('library')}
        >
          <Bookmark size={20} />
          <span>{t(settings.language, 'nav_library')}</span>
        </button>
      </nav>

      {/* Title Details Modal */}
      {selectedItem && (
        <DetailsModal
          item={selectedItem}
          addons={addons}
          playlists={playlists}
          corsProxyUrl={settings.corsProxyUrl}
          language={settings.language}
          isFav={favourites.some((f) => f.id === selectedItem.id)}
          resumeEntry={history.find((h) => h.mediaId === selectedItem.id)}
          relatedItems={relatedItems}
          onClose={() => setSelectedItem(null)}
          onToggleFav={async (item) => {
            const added = await toggleFavourite(activeProfile.id, item);
            setFavourites(await loadFavourites(activeProfile.id));
            notify(added ? 'Added to Library' : 'Removed from Library');
          }}
          onPlay={startPlayback}
          onQueueDownload={handleQueueDownload}
          onQueueSeriesDownload={handleQueueSeriesDownload}
          onSendToQBittorrent={handleSendToQBittorrent}
          onSelectRelated={setSelectedItem}
          onNotify={notify}
        />
      )}

      {/* Video Player Overlay */}
      {playback && (
        <VideoPlayer
          payload={playback}
          settings={settings}
          onClose={() => setPlayback(null)}
          onProgress={handleSaveProgress}
          onSwitchChannel={(chId) => {
            const ch = liveChannels.find((c) => c.id === chId);
            if (ch?.streamUrl) startPlayback(ch, ch.streamUrl);
          }}
          onNextEpisode={(ep) => {
            if (ep.streamUrl) {
              startPlayback(playback.item, ep.streamUrl, ep);
            } else {
              setPlayback(null);
              setSelectedItem(playback.item);
            }
          }}
          onNotify={notify}
        />
      )}

      {/* Multiview */}
      {multiviewOpen && (
        <MultiviewModal
          channels={liveChannels}
          corsProxyUrl={settings.corsProxyUrl}
          onClose={() => setMultiviewOpen(false)}
        />
      )}

      {/* Profile PIN Modal */}
      {pinPrompt && (
        <div className="lm-modal-backdrop" onClick={() => setPinPrompt(null)}>
          <div className="lm-modal" style={{ maxWidth: 360, padding: 24 }} onClick={(e) => e.stopPropagation()}>
            <div className="lm-row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
              <strong className="lm-row">
                <Lock size={16} /> Enter PIN for {pinPrompt.profile.name}
              </strong>
              <button type="button" className="lm-icon-btn" onClick={() => setPinPrompt(null)}>
                <X size={16} />
              </button>
            </div>
            <input
              type="password"
              inputMode="numeric"
              className="lm-input"
              placeholder="PIN"
              value={pinPrompt.value}
              onChange={(e) => setPinPrompt({ ...pinPrompt, value: e.target.value, error: undefined })}
              autoFocus
            />
            {pinPrompt.error && (
              <div className="lm-small" style={{ color: 'var(--lm-danger)', marginTop: 6 }}>
                {pinPrompt.error}
              </div>
            )}
            <button
              type="button"
              className="lm-btn lm-btn-primary"
              style={{ width: '100%', marginTop: 12 }}
              onClick={async () => {
                const hash = await sha256Hex(pinPrompt.value.trim());
                if (hash === pinPrompt.profile.pinHash) {
                  const id = pinPrompt.profile.id;
                  updateSettings({ activeProfileId: id });
                  setFavourites(await loadFavourites(id));
                  setHistory(await loadHistory(id));
                  setPinPrompt(null);
                  notify(`Switched to ${pinPrompt.profile.name}`);
                } else {
                  setPinPrompt({ ...pinPrompt, error: 'Incorrect PIN' });
                }
              }}
            >
              Unlock
            </button>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && <div className="lm-toast">{toast}</div>}
    </div>
  );
}

export default App;

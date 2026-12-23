import type { EpgProgram, MediaEpisode, MediaItem, PlaylistSource } from '../types';

/** Wrap a URL with user-configured CORS proxy when set */
export function withCorsProxy(url: string, proxyBase: string): string {
  const clean = proxyBase.trim();
  if (!clean) return url;
  if (clean.includes('{url}')) {
    return clean.replace('{url}', encodeURIComponent(url));
  }
  const sep = clean.endsWith('?') || clean.endsWith('=') || clean.endsWith('/') ? '' : '?url=';
  return `${clean}${sep}${encodeURIComponent(url)}`;
}

export async function fetchWithOptionalProxy(
  url: string,
  proxyBase: string,
  init?: RequestInit
): Promise<Response> {
  const direct = await fetch(url, init).catch(() => null);
  if (direct && direct.ok) return direct;
  if (proxyBase.trim()) {
    return fetch(withCorsProxy(url, proxyBase), init);
  }
  if (direct) return direct;
  throw new Error(`Network / CORS error fetching ${url}`);
}

/** Parse M3U / M3U8 playlist text into MediaItem[] channels */
export function parseM3U(
  content: string,
  playlistId: string,
  sourceName: string,
  existingRenames: Record<string, string> = {},
  hiddenIds: string[] = []
): MediaItem[] {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/);
  const items: MediaItem[] = [];
  const hiddenSet = new Set(hiddenIds);

  let currentExtInf = '';
  let currentHeaders: Record<string, string> = {};

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#EXTINF:')) {
      currentExtInf = line;
      currentHeaders = {};
      continue;
    }

    if (line.startsWith('#EXTVLCOPT:')) {
      const opt = line.slice('#EXTVLCOPT:'.length);
      if (opt.startsWith('http-user-agent=')) {
        currentHeaders['User-Agent'] = opt.slice('http-user-agent='.length).trim();
      } else if (opt.startsWith('http-referrer=')) {
        currentHeaders['Referer'] = opt.slice('http-referrer='.length).trim();
      }
      continue;
    }

    if (line.startsWith('#')) continue;

    if (currentExtInf) {
      const attr = (name: string): string | undefined => {
        const re = new RegExp(`${name}="([^"]*)"`, 'i');
        const m = currentExtInf.match(re);
        return m ? m[1].trim() : undefined;
      };

      const commaIdx = currentExtInf.lastIndexOf(',');
      const rawTitle =
        commaIdx >= 0 ? currentExtInf.slice(commaIdx + 1).trim() : attr('tvg-name') || `Channel ${items.length + 1}`;
      const tvgId = attr('tvg-id') || '';
      const tvgLogo = attr('tvg-logo') || undefined;
      const group = attr('group-title') || 'Uncategorized';
      const catchupDaysStr = attr('catchup-days');
      const catchupDays = catchupDaysStr ? parseInt(catchupDaysStr, 10) || undefined : undefined;

      const id = `m3u:${playlistId}:${tvgId || rawTitle.toLowerCase().replace(/\s+/g, '_')}:${items.length}`;
      const displayName = existingRenames[id] || rawTitle;

      if (!hiddenSet.has(id)) {
        const isVod = /\.(mp4|mkv|avi|mov|webm)(\?|$)/i.test(line) && /movie|vod|phim/i.test(group);
        items.push({
          id,
          kind: isVod ? 'movie' : 'live',
          title: displayName,
          genres: [group],
          group,
          tvgId: tvgId || undefined,
          poster: tvgLogo,
          backdrop: tvgLogo,
          streamUrl: line,
          sourceName,
          playlistId,
          catchupDays,
          headers: Object.keys(currentHeaders).length ? currentHeaders : undefined,
        });
      }

      currentExtInf = '';
      currentHeaders = {};
    }
  }

  return items;
}

/** Parse XMLTV timestamp like 20261223120000 +0700 */
function parseXmltvTime(raw: string | null): number {
  if (!raw) return 0;
  const m = raw.trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\s*([+-]\d{4}|Z)?/);
  if (!m) return 0;
  const [, y, mo, d, h, mi, s, tz] = m;
  const offset =
    !tz || tz === 'Z' ? 'Z' : `${tz.slice(0, 3)}:${tz.slice(3, 5)}`;
  const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}${offset}`;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

/** Parse XMLTV guide XML text into EpgProgram[] */
export function parseXMLTV(xmlText: string): EpgProgram[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  const progNodes = doc.querySelectorAll('programme');
  const programs: EpgProgram[] = [];
  const now = Date.now();
  const minTime = now - 24 * 60 * 60 * 1000;
  const maxTime = now + 72 * 60 * 60 * 1000;

  progNodes.forEach((node, idx) => {
    const start = parseXmltvTime(node.getAttribute('start'));
    const end = parseXmltvTime(node.getAttribute('stop'));
    if (!start || !end || end < minTime || start > maxTime) return;

    const channelId = node.getAttribute('channel') || '';
    const title = node.querySelector('title')?.textContent?.trim() || 'Program';
    const description = node.querySelector('desc')?.textContent?.trim() || undefined;
    const category = node.querySelector('category')?.textContent?.trim() || undefined;

    programs.push({
      id: `epg:${channelId}:${start}:${idx}`,
      channelId,
      title,
      description,
      start,
      end,
      category,
    });
  });

  return programs.sort((a, b) => a.start - b.start);
}

/** Normalize Xtream server URL */
export function normalizeXtreamBase(serverUrl: string): string {
  const trimmed = serverUrl.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
}

/** Fetch Xtream Codes live channels, VOD movies, and series list */
export async function fetchXtreamPlaylist(
  params: {
    name: string;
    serverUrl: string;
    username: string;
    password: string;
    existingId?: string;
    renames?: Record<string, string>;
    hiddenIds?: string[];
  },
  corsProxyUrl: string
): Promise<{ playlist: PlaylistSource; items: MediaItem[] }> {
  const base = normalizeXtreamBase(params.serverUrl);
  const auth = `username=${encodeURIComponent(params.username)}&password=${encodeURIComponent(params.password)}`;
  const api = `${base}/player_api.php?${auth}`;
  const playlistId = params.existingId || `xtream_${Date.now()}`;
  const hiddenSet = new Set(params.hiddenIds || []);
  const renames = params.renames || {};

  const getJson = async (url: string) => {
    const res = await fetchWithOptionalProxy(url, corsProxyUrl);
    if (!res.ok) throw new Error(`Xtream HTTP ${res.status}`);
    return res.json();
  };

  // Validate auth first
  const info = await getJson(api);
  if (info?.user_info && Number(info.user_info.auth) === 0) {
    throw new Error('Invalid Xtream username or password');
  }

  const [liveCats, liveStreams, vodCats, vodStreams, seriesCats, seriesList] = await Promise.all([
    getJson(`${api}&action=get_live_categories`).catch(() => []),
    getJson(`${api}&action=get_live_streams`).catch(() => []),
    getJson(`${api}&action=get_vod_categories`).catch(() => []),
    getJson(`${api}&action=get_vod_streams`).catch(() => []),
    getJson(`${api}&action=get_series_categories`).catch(() => []),
    getJson(`${api}&action=get_series`).catch(() => []),
  ]);

  const catMap = (arr: any[]) =>
    new Map<string, string>((arr || []).map((c) => [String(c.category_id), String(c.category_name)]));

  const liveCatMap = catMap(liveCats);
  const vodCatMap = catMap(vodCats);
  const seriesCatMap = catMap(seriesCats);

  const items: MediaItem[] = [];
  let liveCount = 0;
  let vodCount = 0;
  let seriesCount = 0;

  for (const s of liveStreams || []) {
    const id = `xt:live:${playlistId}:${s.stream_id}`;
    if (hiddenSet.has(id)) continue;
    const group = liveCatMap.get(String(s.category_id)) || 'Live TV';
    items.push({
      id,
      kind: 'live',
      title: renames[id] || String(s.name || 'Channel'),
      genres: [group],
      group,
      tvgId: s.epg_channel_id || undefined,
      poster: s.stream_icon || undefined,
      backdrop: s.stream_icon || undefined,
      streamUrl: `${base}/live/${encodeURIComponent(params.username)}/${encodeURIComponent(params.password)}/${s.stream_id}.m3u8`,
      sourceName: params.name,
      playlistId,
      catchupDays: Number(s.tv_archive_duration) || undefined,
    });
    liveCount++;
  }

  for (const v of vodStreams || []) {
    const id = `xt:vod:${playlistId}:${v.stream_id}`;
    if (hiddenSet.has(id)) continue;
    const group = vodCatMap.get(String(v.category_id)) || 'Movies';
    const ext = v.container_extension || 'mp4';
    items.push({
      id,
      kind: 'movie',
      title: renames[id] || String(v.name || 'Movie'),
      rating: v.rating ? parseFloat(v.rating) || undefined : undefined,
      genres: [group],
      group,
      poster: v.stream_icon || undefined,
      backdrop: v.stream_icon || undefined,
      streamUrl: `${base}/movie/${encodeURIComponent(params.username)}/${encodeURIComponent(params.password)}/${v.stream_id}.${ext}`,
      sourceName: params.name,
      playlistId,
    });
    vodCount++;
  }

  for (const ser of seriesList || []) {
    const id = `xt:series:${playlistId}:${ser.series_id}`;
    if (hiddenSet.has(id)) continue;
    const group = seriesCatMap.get(String(ser.category_id)) || 'Series';
    items.push({
      id,
      kind: 'series',
      title: renames[id] || String(ser.name || 'Series'),
      overview: ser.plot || undefined,
      rating: ser.rating ? parseFloat(ser.rating) || undefined : undefined,
      genres: ser.genre ? String(ser.genre).split(',').map((g) => g.trim()).filter(Boolean) : [group],
      group,
      poster: ser.cover || undefined,
      backdrop: Array.isArray(ser.backdrop_path) ? ser.backdrop_path[0] : ser.cover || undefined,
      cast: ser.cast ? String(ser.cast).split(',').map((c) => c.trim()) : undefined,
      director: ser.director || undefined,
      sourceName: params.name,
      playlistId,
    });
    seriesCount++;
  }

  const playlist: PlaylistSource = {
    id: playlistId,
    name: params.name,
    type: 'xtream',
    url: base,
    epgUrl: `${base}/xmltv.php?${auth}`,
    username: params.username,
    password: params.password,
    channelCount: liveCount,
    vodCount,
    seriesCount,
    lastUpdated: Date.now(),
    renames,
    hiddenIds: params.hiddenIds || [],
  };

  return { playlist, items };
}

/** Fetch Xtream Series Episodes on demand */
export async function fetchXtreamSeriesEpisodes(
  playlist: PlaylistSource,
  seriesId: string,
  corsProxyUrl: string
): Promise<MediaEpisode[]> {
  if (!playlist.url || !playlist.username || !playlist.password) return [];
  const base = normalizeXtreamBase(playlist.url);
  const auth = `username=${encodeURIComponent(playlist.username)}&password=${encodeURIComponent(playlist.password)}`;
  const url = `${base}/player_api.php?${auth}&action=get_series_info&series_id=${encodeURIComponent(seriesId)}`;
  const res = await fetchWithOptionalProxy(url, corsProxyUrl);
  if (!res.ok) return [];
  const data = await res.json();
  const episodes: MediaEpisode[] = [];
  const epsObj = data?.episodes || {};
  for (const seasonKey of Object.keys(epsObj)) {
    const seasonNum = parseInt(seasonKey, 10) || 1;
    for (const ep of epsObj[seasonKey] || []) {
      const ext = ep.container_extension || 'mp4';
      episodes.push({
        id: `xt:ep:${playlist.id}:${ep.id}`,
        season: seasonNum,
        episode: Number(ep.episode_num) || 1,
        title: ep.title || `Episode ${ep.episode_num}`,
        overview: ep.info?.plot || undefined,
        thumbnail: ep.info?.movie_image || undefined,
        released: ep.info?.releasedate || undefined,
        runtimeMinutes: ep.info?.duration_secs ? Math.round(ep.info.duration_secs / 60) : undefined,
        streamUrl: `${base}/series/${encodeURIComponent(playlist.username)}/${encodeURIComponent(playlist.password)}/${ep.id}.${ext}`,
      });
    }
  }
  return episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
}

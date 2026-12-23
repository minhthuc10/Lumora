import type {
  MediaEpisode,
  MediaItem,
  SkipSegment,
  StremioAddon,
  StremioStream,
  SubtitleResult,
} from '../types';
import { fetchWithOptionalProxy } from './parsers';

export const DEFAULT_CINEMETA_URL = 'https://v3-cinemeta.strem.io/manifest.json';

export function normalizeManifestUrl(raw: string): string {
  let u = raw.trim();
  if (u.startsWith('stremio://')) {
    u = 'https://' + u.slice('stremio://'.length);
  }
  if (!/^https?:\/\//i.test(u)) {
    u = 'https://' + u;
  }
  if (!u.endsWith('/manifest.json')) {
    u = u.replace(/\/+$/, '') + '/manifest.json';
  }
  return u;
}

export async function installAddonFromUrl(
  rawUrl: string,
  corsProxyUrl: string
): Promise<StremioAddon> {
  const manifestUrl = normalizeManifestUrl(rawUrl);
  const baseUrl = manifestUrl.replace(/\/manifest\.json$/, '');
  const res = await fetchWithOptionalProxy(manifestUrl, corsProxyUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status} loading manifest`);
  const manifest = await res.json();
  if (!manifest?.id || !manifest?.name) {
    throw new Error('Invalid Stremio addon manifest');
  }
  const resources = (manifest.resources || []).map((r: any) =>
    typeof r === 'string' ? r : String(r.name || '')
  );
  return {
    id: `${manifest.id}::${baseUrl}`,
    url: manifestUrl,
    baseUrl,
    name: String(manifest.name),
    description: manifest.description ? String(manifest.description) : undefined,
    version: manifest.version ? String(manifest.version) : undefined,
    logo: manifest.logo ? String(manifest.logo) : undefined,
    types: Array.isArray(manifest.types) ? manifest.types : ['movie', 'series'],
    resources,
    catalogs: Array.isArray(manifest.catalogs)
      ? manifest.catalogs.map((c: any) => ({
          type: String(c.type || 'movie'),
          id: String(c.id || 'top'),
          name: c.name ? String(c.name) : undefined,
        }))
      : [],
    enabled: true,
    installedAt: Date.now(),
  };
}

function metaToMediaItem(m: any, fallbackType: 'movie' | 'series', sourceName: string, idx?: number): MediaItem {
  const type: 'movie' | 'series' = m.type === 'series' ? 'series' : fallbackType;
  const imdbRating = m.imdbRating ? parseFloat(String(m.imdbRating)) : undefined;
  const runtimeMatch = String(m.runtime || '').match(/(\d+)/);
  const genres: string[] = Array.isArray(m.genres)
    ? m.genres
    : Array.isArray(m.genre)
      ? m.genre
      : [];

  return {
    id: String(m.id || m.imdb_id || `${sourceName}-${idx}`),
    imdbId: String(m.id || '').startsWith('tt') ? String(m.id) : m.imdb_id || undefined,
    kind: type,
    title: String(m.name || 'Untitled'),
    year: m.releaseInfo ? String(m.releaseInfo).slice(0, 4) : m.year ? String(m.year) : undefined,
    rating: Number.isFinite(imdbRating) ? imdbRating : undefined,
    runtimeMinutes: runtimeMatch ? parseInt(runtimeMatch[1], 10) : undefined,
    genres,
    overview: m.description ? String(m.description) : undefined,
    poster: m.poster || undefined,
    backdrop: m.background || m.poster || undefined,
    logo: m.logo || undefined,
    cast: Array.isArray(m.cast) ? m.cast.map(String) : undefined,
    director: Array.isArray(m.director) ? m.director.join(', ') : m.director || undefined,
    sourceName,
    provider: m.provider || undefined,
    maturity: m.maturity || undefined,
    isTop10: idx !== undefined && idx < 10 ? idx + 1 : undefined,
    episodes: Array.isArray(m.videos)
      ? m.videos
          .filter((v: any) => v.season !== undefined)
          .map((v: any): MediaEpisode => ({
            id: String(v.id || `${m.id}:${v.season}:${v.episode}`),
            season: Number(v.season) || 1,
            episode: Number(v.episode || v.number) || 1,
            title: String(v.title || v.name || `Episode ${v.episode || v.number}`),
            overview: v.overview || v.description || undefined,
            thumbnail: v.thumbnail || undefined,
            released: v.released ? String(v.released).slice(0, 10) : undefined,
          }))
          .sort((a: MediaEpisode, b: MediaEpisode) => a.season - b.season || a.episode - b.episode)
      : undefined,
  };
}

/** Fetch a Stremio catalog (e.g., Cinemeta top movies / series or search) */
export async function fetchAddonCatalog(
  addon: StremioAddon,
  type: 'movie' | 'series',
  catalogId: string,
  corsProxyUrl: string,
  extra?: { search?: string; genre?: string; skip?: number }
): Promise<MediaItem[]> {
  let extraPart = '';
  const pairs: string[] = [];
  if (extra?.search) pairs.push(`search=${encodeURIComponent(extra.search)}`);
  if (extra?.genre) pairs.push(`genre=${encodeURIComponent(extra.genre)}`);
  if (extra?.skip) pairs.push(`skip=${extra.skip}`);
  if (pairs.length) extraPart = `/${pairs.join('&')}`;

  const url = `${addon.baseUrl}/catalog/${type}/${encodeURIComponent(catalogId)}${extraPart}.json`;
  const res = await fetchWithOptionalProxy(url, corsProxyUrl);
  if (!res.ok) return [];
  const data = await res.json();
  const metas = Array.isArray(data?.metas) ? data.metas : [];
  return metas.map((m: any, i: number) => metaToMediaItem(m, type, addon.name, i));
}

/** Fetch rich meta (overview, cast, background, episodes) */
export async function fetchAddonMeta(
  addons: StremioAddon[],
  type: 'movie' | 'series',
  id: string,
  corsProxyUrl: string
): Promise<MediaItem | null> {
  const candidates = addons.filter(
    (a) => a.enabled && (a.resources.includes('meta') || a.baseUrl.includes('cinemeta'))
  );
  const targets = candidates.length
    ? candidates
    : [{ baseUrl: 'https://v3-cinemeta.strem.io', name: 'Cinemeta' } as StremioAddon];

  for (const addon of targets) {
    try {
      const url = `${addon.baseUrl}/meta/${type}/${encodeURIComponent(id)}.json`;
      const res = await fetchWithOptionalProxy(url, corsProxyUrl);
      if (!res.ok) continue;
      const data = await res.json();
      if (data?.meta) {
        return metaToMediaItem(data.meta, type, addon.name);
      }
    } catch {
      // try next addon
    }
  }
  return null;
}

/** Query all enabled stream addons in parallel */
export async function fetchStreamsParallel(
  addons: StremioAddon[],
  type: 'movie' | 'series',
  id: string,
  corsProxyUrl: string
): Promise<StremioStream[]> {
  const streamAddons = addons.filter(
    (a) => a.enabled && a.resources.includes('stream') && a.types.includes(type)
  );
  if (!streamAddons.length) return [];

  const results = await Promise.all(
    streamAddons.map(async (addon): Promise<StremioStream[]> => {
      try {
        const url = `${addon.baseUrl}/stream/${type}/${encodeURIComponent(id)}.json`;
        const res = await fetchWithOptionalProxy(url, corsProxyUrl);
        if (!res.ok) return [];
        const data = await res.json();
        const streams = Array.isArray(data?.streams) ? data.streams : [];
        return streams.map((s: any): StremioStream => {
          const text = `${s.name || ''} ${s.title || ''}`;
          const qualMatch = text.match(/\b(4K|2160p|1080p|720p|480p|HD|SD)\b/i);
          return {
            addonName: addon.name,
            name: s.name || undefined,
            title: s.title || s.description || undefined,
            url: s.url || undefined,
            infoHash: s.infoHash || undefined,
            fileIdx: s.fileIdx,
            externalUrl: s.externalUrl || undefined,
            behaviorHints: s.behaviorHints,
            quality: qualMatch ? qualMatch[1].toUpperCase() : undefined,
            isTorrent: Boolean(s.infoHash),
          };
        });
      } catch {
        return [];
      }
    })
  );

  return results.flat();
}

/** Query subtitles from Stremio subtitle addons */
export async function fetchAddonSubtitles(
  addons: StremioAddon[],
  type: 'movie' | 'series',
  id: string,
  corsProxyUrl: string
): Promise<SubtitleResult[]> {
  const subAddons = addons.filter((a) => a.enabled && a.resources.includes('subtitles'));
  const results = await Promise.all(
    subAddons.map(async (addon): Promise<SubtitleResult[]> => {
      try {
        const url = `${addon.baseUrl}/subtitles/${type}/${encodeURIComponent(id)}.json`;
        const res = await fetchWithOptionalProxy(url, corsProxyUrl);
        if (!res.ok) return [];
        const data = await res.json();
        return (data?.subtitles || []).map((s: any, i: number) => ({
          id: `${addon.id}:${i}`,
          lang: String(s.lang || 'und'),
          label: `${String(s.lang || 'Sub').toUpperCase()} (${addon.name})`,
          url: String(s.url),
          source: addon.name,
        }));
      } catch {
        return [];
      }
    })
  );
  return results.flat();
}

/** Sign in with Stremio account and retrieve installed addons */
export async function loginStremioAccount(
  email: string,
  password: string,
  corsProxyUrl: string
): Promise<{ authKey: string; email: string; addons: StremioAddon[] }> {
  const loginRes = await fetchWithOptionalProxy('https://api.strem.io/api/login', corsProxyUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, type: 'Login' }),
  });
  const loginData = await loginRes.json();
  const authKey = loginData?.result?.authKey;
  if (!authKey) {
    throw new Error(loginData?.error?.message || 'Stremio login failed');
  }

  const colRes = await fetchWithOptionalProxy(
    'https://api.strem.io/api/addonCollectionGet',
    corsProxyUrl,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authKey, type: 'AddonCollectionGet' }),
    }
  );
  const colData = await colRes.json();
  const rawAddons = colData?.result?.addons || [];
  const addons: StremioAddon[] = rawAddons
    .filter((entry: any) => entry?.transportUrl && entry?.manifest?.id)
    .map((entry: any) => {
      const m = entry.manifest;
      const url = normalizeManifestUrl(entry.transportUrl);
      const baseUrl = url.replace(/\/manifest\.json$/, '');
      const resources = (m.resources || []).map((r: any) =>
        typeof r === 'string' ? r : String(r.name || '')
      );
      return {
        id: `${m.id}::${baseUrl}`,
        url,
        baseUrl,
        name: String(m.name || 'Addon'),
        description: m.description ? String(m.description) : undefined,
        version: m.version ? String(m.version) : undefined,
        logo: m.logo ? String(m.logo) : undefined,
        types: Array.isArray(m.types) ? m.types : ['movie', 'series'],
        resources,
        catalogs: Array.isArray(m.catalogs)
          ? m.catalogs.map((c: any) => ({
              type: String(c.type || 'movie'),
              id: String(c.id || 'top'),
              name: c.name ? String(c.name) : undefined,
            }))
          : [],
        enabled: true,
        installedAt: Date.now(),
      };
    });

  return { authKey, email, addons };
}

/** Fetch skip intro/recap segments from IntroDB or AniSkip */
export async function fetchSkipSegments(
  item: MediaItem,
  season?: number,
  episode?: number
): Promise<SkipSegment[]> {
  const segments: SkipSegment[] = [];
  if (item.imdbId && season && episode) {
    try {
      const res = await fetch(
        `https://api.introdb.app/segments?imdb_id=${encodeURIComponent(item.imdbId)}&season=${season}&episode=${episode}`
      );
      if (res.ok) {
        const d = await res.json();
        if (d?.intro?.start_sec !== undefined && d?.intro?.end_sec !== undefined) {
          segments.push({
            type: 'intro',
            startSec: Number(d.intro.start_sec),
            endSec: Number(d.intro.end_sec),
            source: 'IntroDB',
          });
        }
        if (d?.recap?.start_sec !== undefined && d?.recap?.end_sec !== undefined) {
          segments.push({
            type: 'recap',
            startSec: Number(d.recap.start_sec),
            endSec: Number(d.recap.end_sec),
            source: 'IntroDB',
          });
        }
      }
    } catch {
      // Optional enhancement
    }
  }
  if (item.malId && episode) {
    try {
      const res = await fetch(
        `https://api.aniskip.com/v2/skip-times/${item.malId}/${episode}?types[]=op&types[]=ed&episodeLength=0`
      );
      if (res.ok) {
        const d = await res.json();
        for (const r of d?.results || []) {
          if (r.skipType === 'op' && r.interval) {
            segments.push({
              type: 'intro',
              startSec: r.interval.startTime,
              endSec: r.interval.endTime,
              source: 'AniSkip',
            });
          }
          if (r.skipType === 'ed' && r.interval) {
            segments.push({
              type: 'outro',
              startSec: r.interval.startTime,
              endSec: r.interval.endTime,
              source: 'AniSkip',
            });
          }
        }
      }
    } catch {
      // Optional enhancement
    }
  }
  return segments;
}

/** Convert SRT subtitle text to WebVTT text */
export function srtToVtt(srt: string): string {
  const clean = srt.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const vttBody = clean.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return vttBody.startsWith('WEBVTT') ? vttBody : `WEBVTT\n\n${vttBody}`;
}

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AppSettings,
  DownloadItem,
  EpgProgram,
  MediaItem,
  NuvioPluginRepo,
  PlaylistSource,
  Profile,
  StremioAddon,
  WatchEntry,
} from '../types';

interface LumoraDB extends DBSchema {
  playlists: {
    key: string;
    value: PlaylistSource;
  };
  channels: {
    key: string;
    value: MediaItem;
    indexes: { 'by-playlist': string; 'by-group': string };
  };
  epg: {
    key: string;
    value: EpgProgram;
    indexes: { 'by-channel': string };
  };
  favourites: {
    key: string;
    value: { key: string; profileId: string; item: MediaItem; addedAt: number };
    indexes: { 'by-profile': string };
  };
  history: {
    key: string;
    value: WatchEntry;
    indexes: { 'by-profile': string };
  };
  addons: {
    key: string;
    value: StremioAddon;
  };
  plugins: {
    key: string;
    value: NuvioPluginRepo;
  };
  profiles: {
    key: string;
    value: Profile;
  };
  downloads: {
    key: string;
    value: DownloadItem;
  };
  kv: {
    key: string;
    value: unknown;
  };
}

let dbPromise: Promise<IDBPDatabase<LumoraDB>> | null = null;

export function getDB() {
  if (!dbPromise) {
    dbPromise = openDB<LumoraDB>('lumora-pwa-db', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('playlists')) {
          db.createObjectStore('playlists', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('channels')) {
          const store = db.createObjectStore('channels', { keyPath: 'id' });
          store.createIndex('by-playlist', 'playlistId');
          store.createIndex('by-group', 'group');
        }
        if (!db.objectStoreNames.contains('epg')) {
          const store = db.createObjectStore('epg', { keyPath: 'id' });
          store.createIndex('by-channel', 'channelId');
        }
        if (!db.objectStoreNames.contains('favourites')) {
          const store = db.createObjectStore('favourites', { keyPath: 'key' });
          store.createIndex('by-profile', 'profileId');
        }
        if (!db.objectStoreNames.contains('history')) {
          const store = db.createObjectStore('history', { keyPath: 'id' });
          store.createIndex('by-profile', 'profileId');
        }
        if (!db.objectStoreNames.contains('addons')) {
          db.createObjectStore('addons', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('plugins')) {
          db.createObjectStore('plugins', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('profiles')) {
          db.createObjectStore('profiles', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('downloads')) {
          db.createObjectStore('downloads', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv');
        }
      },
    });
  }
  return dbPromise;
}

export const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'dark',
  appColour: 'watching',
  livingArt: true,
  language: 'vi',
  corsProxyUrl: '',
  qbittorrentUrl: '',
  qbittorrentUser: '',
  qbittorrentPassword: '',
  qbittorrentCategory: 'Lumora',
  qbittorrentSavePath: '',
  autoplayTrailers: false,
  autoplayNextEpisode: true,
  skipIntroAuto: false,
  defaultPlaybackSpeed: 1,
  defaultAspectMode: 'fit',
  preferredSubLang: 'vi',
  subFontSize: 18,
  subBackgroundOpacity: 0.65,
  openSubtitlesApiKey: '',
  traktClientId: '',
  traktToken: '',
  simklClientId: '',
  simklToken: '',
  stremioEmail: '',
  stremioAuthKey: '',
  activeProfileId: 'default',
  showStreamingRows: true,
  dataSaver: false,
  tabBarScrollMode: 'shrink',
};

export const DEFAULT_PROFILE: Profile = {
  id: 'default',
  name: 'Lumora',
  avatarColor: '#FFA64A',
  avatarInitial: 'L',
  maxMaturity: 'NC-17',
  kidMode: false,
  createdAt: Date.now(),
};

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDB();
  const saved = (await db.get('kv', 'settings')) as Partial<AppSettings> | undefined;
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDB();
  await db.put('kv', settings, 'settings');
}

export async function loadProfiles(): Promise<Profile[]> {
  const db = await getDB();
  const all = await db.getAll('profiles');
  if (all.length === 0) {
    await db.put('profiles', DEFAULT_PROFILE);
    return [DEFAULT_PROFILE];
  }
  return all;
}

export async function saveProfile(profile: Profile): Promise<void> {
  const db = await getDB();
  await db.put('profiles', profile);
}

export async function deleteProfile(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('profiles', id);
}

export async function loadPlaylists(): Promise<PlaylistSource[]> {
  const db = await getDB();
  return db.getAll('playlists');
}

export async function savePlaylistWithChannels(
  playlist: PlaylistSource,
  channels: MediaItem[]
): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['playlists', 'channels'], 'readwrite');
  await tx.objectStore('playlists').put(playlist);
  const chStore = tx.objectStore('channels');
  const existingKeys = await chStore.index('by-playlist').getAllKeys(playlist.id);
  for (const k of existingKeys) {
    await chStore.delete(k);
  }
  for (const ch of channels) {
    await chStore.put({ ...ch, playlistId: playlist.id });
  }
  await tx.done;
}

export async function deletePlaylist(id: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['playlists', 'channels'], 'readwrite');
  await tx.objectStore('playlists').delete(id);
  const chStore = tx.objectStore('channels');
  const keys = await chStore.index('by-playlist').getAllKeys(id);
  for (const k of keys) {
    await chStore.delete(k);
  }
  await tx.done;
}

export async function loadChannels(): Promise<MediaItem[]> {
  const db = await getDB();
  return db.getAll('channels');
}

export async function saveEpgPrograms(programs: EpgProgram[]): Promise<void> {
  const db = await getDB();
  const tx = db.transaction('epg', 'readwrite');
  const store = tx.objectStore('epg');
  // Cap at 8000 entries to keep IndexedDB snappy
  const slice = programs.slice(0, 8000);
  for (const p of slice) {
    await store.put(p);
  }
  await tx.done;
}

export async function loadEpgPrograms(): Promise<EpgProgram[]> {
  const db = await getDB();
  return db.getAll('epg');
}

export async function loadFavourites(profileId: string): Promise<MediaItem[]> {
  const db = await getDB();
  const rows = await db.getAllFromIndex('favourites', 'by-profile', profileId);
  return rows.sort((a, b) => b.addedAt - a.addedAt).map((r) => r.item);
}

export async function toggleFavourite(profileId: string, item: MediaItem): Promise<boolean> {
  const db = await getDB();
  const key = `${profileId}::${item.id}`;
  const existing = await db.get('favourites', key);
  if (existing) {
    await db.delete('favourites', key);
    return false;
  }
  await db.put('favourites', { key, profileId, item, addedAt: Date.now() });
  return true;
}

export async function loadHistory(profileId: string): Promise<WatchEntry[]> {
  const db = await getDB();
  const rows = await db.getAllFromIndex('history', 'by-profile', profileId);
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function upsertHistory(entry: WatchEntry): Promise<void> {
  const db = await getDB();
  await db.put('history', entry);
}

export async function removeHistory(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('history', id);
}

export async function loadAddons(): Promise<StremioAddon[]> {
  const db = await getDB();
  return db.getAll('addons');
}

export async function saveAddon(addon: StremioAddon): Promise<void> {
  const db = await getDB();
  await db.put('addons', addon);
}

export async function deleteAddon(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('addons', id);
}

export async function loadPluginRepos(): Promise<NuvioPluginRepo[]> {
  const db = await getDB();
  return db.getAll('plugins');
}

export async function savePluginRepo(repo: NuvioPluginRepo): Promise<void> {
  const db = await getDB();
  await db.put('plugins', repo);
}

export async function deletePluginRepo(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('plugins', id);
}

export async function loadDownloads(): Promise<DownloadItem[]> {
  const db = await getDB();
  const all = await db.getAll('downloads');
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveDownload(item: DownloadItem): Promise<void> {
  const db = await getDB();
  await db.put('downloads', item);
}

export async function deleteDownload(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('downloads', id);
}

export async function exportBackupJSON(): Promise<string> {
  const db = await getDB();
  const data = {
    app: 'lumora-pwa',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: await db.get('kv', 'settings'),
    profiles: await db.getAll('profiles'),
    playlists: await db.getAll('playlists'),
    addons: await db.getAll('addons'),
    plugins: await db.getAll('plugins'),
    favourites: await db.getAll('favourites'),
    history: await db.getAll('history'),
  };
  return JSON.stringify(data, null, 2);
}

export async function importBackupJSON(raw: string): Promise<void> {
  const parsed = JSON.parse(raw);
  if (!parsed || parsed.app !== 'lumora-pwa') {
    throw new Error('Invalid Lumora backup file');
  }
  const db = await getDB();
  if (parsed.settings) await db.put('kv', parsed.settings, 'settings');
  for (const p of parsed.profiles ?? []) await db.put('profiles', p);
  for (const pl of parsed.playlists ?? []) await db.put('playlists', pl);
  for (const a of parsed.addons ?? []) await db.put('addons', a);
  for (const r of parsed.plugins ?? []) await db.put('plugins', r);
  for (const f of parsed.favourites ?? []) await db.put('favourites', f);
  for (const h of parsed.history ?? []) await db.put('history', h);
}

export async function sha256Hex(text: string): Promise<string> {
  const enc = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

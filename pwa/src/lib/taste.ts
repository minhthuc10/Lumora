import type { MediaItem, MoodKey, WatchEntry } from '../types';

export const MOODS: { key: MoodKey; labelKey: string; genres: string[] }[] = [
  { key: 'all', labelKey: 'mood_all', genres: [] },
  { key: 'tense', labelKey: 'mood_tense', genres: ['thriller', 'crime', 'action', 'war'] },
  { key: 'cosy', labelKey: 'mood_cosy', genres: ['romance', 'animation', 'family', 'comedy'] },
  { key: 'mind-bending', labelKey: 'mood_mind', genres: ['sci-fi', 'science fiction', 'mystery', 'thriller'] },
  { key: 'epic', labelKey: 'mood_epic', genres: ['adventure', 'fantasy', 'action', 'history'] },
  { key: 'feel-good', labelKey: 'mood_feelgood', genres: ['comedy', 'music', 'family', 'romance'] },
  { key: 'mystery', labelKey: 'mood_mystery', genres: ['mystery', 'crime', 'drama'] },
  { key: 'sci-fi', labelKey: 'mood_scifi', genres: ['sci-fi', 'science fiction', 'fantasy'] },
  { key: 'comedy', labelKey: 'mood_comedy', genres: ['comedy'] },
  { key: 'drama', labelKey: 'mood_drama', genres: ['drama', 'biography'] },
  { key: 'horror', labelKey: 'mood_horror', genres: ['horror', 'thriller'] },
  { key: 'family', labelKey: 'mood_family', genres: ['family', 'animation'] },
];

export function matchesMood(item: MediaItem, mood: MoodKey): boolean {
  if (mood === 'all') return true;
  if (item.moods?.includes(mood)) return true;
  const def = MOODS.find((m) => m.key === mood);
  if (!def) return true;
  const lower = item.genres.map((g) => g.toLowerCase());
  return def.genres.some((target) => lower.some((g) => g.includes(target)));
}

/** Local-only "For you" recommendation scorer (runs entirely on device) */
export function rankForYou(
  candidates: MediaItem[],
  history: WatchEntry[],
  favourites: MediaItem[]
): MediaItem[] {
  const genreScore = new Map<string, number>();
  const seenIds = new Set<string>();

  for (const h of history) {
    seenIds.add(h.mediaId);
  }

  for (const fav of favourites) {
    for (const g of fav.genres) {
      const k = g.toLowerCase();
      genreScore.set(k, (genreScore.get(k) || 0) + 3);
    }
  }

  for (const h of history.slice(0, 20)) {
    const match = candidates.find((c) => c.id === h.mediaId);
    if (match) {
      for (const g of match.genres) {
        const k = g.toLowerCase();
        genreScore.set(k, (genreScore.get(k) || 0) + 1.5);
      }
    }
  }

  return [...candidates]
    .filter((c) => c.kind !== 'live')
    .sort((a, b) => {
      const score = (item: MediaItem) => {
        let s = (item.rating || 6) * 0.5;
        for (const g of item.genres) {
          s += genreScore.get(g.toLowerCase()) || 0;
        }
        if (seenIds.has(item.id)) s -= 2;
        return s;
      };
      return score(b) - score(a);
    });
}

/** Check if an item is allowed under the profile's max maturity setting */
const MATURITY_ORDER: Record<string, number> = {
  G: 0,
  ALL: 0,
  'TV-Y': 0,
  'TV-G': 0,
  PG: 1,
  'TV-PG': 1,
  'PG-13': 2,
  'TV-14': 2,
  R: 3,
  'TV-MA': 3,
  'NC-17': 4,
};

export function isAllowedByMaturity(
  item: MediaItem,
  maxMaturity: 'ALL' | 'PG' | 'PG-13' | 'R' | 'NC-17',
  kidMode?: boolean
): boolean {
  if (kidMode) {
    const isKidGenre = item.genres.some((g) =>
      /animation|family|kids|comedy|adventure|children/i.test(g)
    );
    const mat = item.maturity ? MATURITY_ORDER[item.maturity.toUpperCase()] ?? 1 : 1;
    return mat <= 1 && (isKidGenre || item.kind === 'live');
  }
  if (maxMaturity === 'NC-17') return true;
  if (!item.maturity) return true;
  const itemLevel = MATURITY_ORDER[item.maturity.toUpperCase()] ?? 2;
  const limitLevel = MATURITY_ORDER[maxMaturity] ?? 4;
  return itemLevel <= limitLevel;
}

/** Format estimated finish time like "Ends 23:45" */
export function formatFinishTime(remainingSec: number): string {
  const end = new Date(Date.now() + Math.max(0, remainingSec) * 1000);
  const hh = String(end.getHours()).padStart(2, '0');
  const mm = String(end.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

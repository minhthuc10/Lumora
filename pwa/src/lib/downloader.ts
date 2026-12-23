import type { DownloadItem, StremioStream } from '../types';
import { withCorsProxy } from './parsers';

export const OFFLINE_CACHE_NAME = 'lumora-offline-media';

const activeControllers = new Map<string, AbortController>();

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx >= 2 ? 1 : 0)} ${units[idx]}`;
}

export function isHlsUrl(url: string): boolean {
  return /\.m3u8(\?|$)/i.test(url);
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function guessExtension(url: string, contentType?: string | null): string {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('webm')) return 'webm';
  if (ct.includes('matroska') || ct.includes('mkv')) return 'mkv';
  if (ct.includes('mp4')) return 'mp4';
  const match = url.split('?')[0].match(/\.(mp4|webm|mkv|mov|avi|ts)$/i);
  return match ? match[1].toLowerCase() : 'mp4';
}

/** Pick the best direct non-torrent HTTP stream from Stremio addon results */
export function pickBestDirectStream(streams: StremioStream[]): StremioStream | null {
  const direct = streams.filter((s) => Boolean(s.url) && /^https?:\/\//i.test(s.url!) && !s.isTorrent);
  if (!direct.length) return null;

  const score = (s: StremioStream) => {
    let pts = 0;
    if (!isHlsUrl(s.url!)) pts += 100; // prefer direct MP4/MKV over HLS playlist
    const q = (s.quality || '').toUpperCase();
    if (q === '1080P') pts += 40;
    else if (q === '720P') pts += 30;
    else if (q === '4K' || q === '2160P') pts += 25;
    else if (q === '480P') pts += 15;
    return pts;
  };

  return [...direct].sort((a, b) => score(b) - score(a))[0];
}

/** Trigger native browser file download */
export function triggerBrowserFileDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  a.target = '_blank';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/** Cancel an in-flight download by ID */
export function cancelDownloadTask(id: string): void {
  const ctrl = activeControllers.get(id);
  if (ctrl) {
    ctrl.abort();
    activeControllers.delete(id);
  }
}

/** Read a cached offline media entry back into a playable Blob URL */
export async function getOfflinePlaybackUrl(url: string): Promise<string | null> {
  if (!('caches' in window)) return null;
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const res = await cache.match(url);
    if (!res) return null;
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

/** Remove an item's cached response from Cache API */
export async function removeOfflineCacheEntry(url: string): Promise<void> {
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    await cache.delete(url);
  } catch {
    // ignore
  }
}

/**
 * Download a single media URL with live progress updates.
 * - mode='cache': streams bytes into Cache API for offline playback inside the PWA.
 * - mode='file': streams bytes into a Blob and triggers browser Save File (or falls back to native anchor download if CORS blocks fetch).
 */
export async function executeDownloadTask(
  item: DownloadItem,
  corsProxyUrl: string,
  onUpdate: (next: DownloadItem) => void
): Promise<DownloadItem> {
  const mode = item.mode || 'cache';

  if (isHlsUrl(item.url) && mode === 'cache') {
    const skipped: DownloadItem = {
      ...item,
      status: 'error',
      progress: 0,
      error: 'Luồng HLS (.m3u8) không thể lưu offline dạng 1 file trong trình duyệt. Hãy dùng link MP4 trực tiếp hoặc mở bằng trình tải ngoài.',
    };
    onUpdate(skipped);
    return skipped;
  }

  const controller = new AbortController();
  activeControllers.set(item.id, controller);

  const started: DownloadItem = {
    ...item,
    status: 'downloading',
    progress: 0,
    bytesLoaded: 0,
    error: undefined,
  };
  onUpdate(started);

  const fetchUrl = async (target: string) =>
    fetch(target, { signal: controller.signal });

  try {
    let res: Response | null = null;
    try {
      res = await fetchUrl(item.url);
    } catch {
      if (corsProxyUrl.trim()) {
        res = await fetchUrl(withCorsProxy(item.url, corsProxyUrl));
      } else {
        throw new Error('CORS_BLOCKED');
      }
    }

    if (!res.ok) {
      if (corsProxyUrl.trim() && res.status >= 400 && res.status < 500) {
        const proxyRes = await fetchUrl(withCorsProxy(item.url, corsProxyUrl));
        if (proxyRes.ok) res = proxyRes;
        else throw new Error(`HTTP ${res.status}`);
      } else {
        throw new Error(`HTTP ${res.status}`);
      }
    }

    const total = Number(res.headers.get('content-length')) || 0;
    const contentType = res.headers.get('content-type') || 'video/mp4';

    // Stream response chunks for real progress %
    const reader = res.body?.getReader();
    const chunks: BlobPart[] = [];
    let loaded = 0;
    let lastEmit = 0;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          const now = Date.now();
          if (now - lastEmit > 250) {
            lastEmit = now;
            const pct = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 50;
            onUpdate({
              ...started,
              bytesLoaded: loaded,
              bytesTotal: total || undefined,
              progress: pct,
            });
          }
        }
      }
    } else {
      const buf = await res.arrayBuffer();
      chunks.push(buf);
      loaded = buf.byteLength;
    }

    const blob = new Blob(chunks, { type: contentType });

    if (mode === 'file') {
      const ext = guessExtension(item.url, contentType);
      const fname = `${sanitizeFilename(item.title)}.${ext}`;
      const blobUrl = URL.createObjectURL(blob);
      triggerBrowserFileDownload(blobUrl, fname);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } else if ('caches' in window) {
      const cache = await caches.open(OFFLINE_CACHE_NAME);
      const cacheRes = new Response(blob, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(blob.size),
        },
      });
      await cache.put(item.url, cacheRes);
    }

    const finished: DownloadItem = {
      ...started,
      status: 'ready',
      progress: 100,
      bytesLoaded: blob.size,
      bytesTotal: blob.size,
      sizeBytes: blob.size,
    };
    onUpdate(finished);
    return finished;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      const cancelled: DownloadItem = {
        ...started,
        status: 'error',
        progress: 0,
        error: 'Đã hủy tải xuống',
      };
      onUpdate(cancelled);
      return cancelled;
    }

    // If user asked for file download and CORS blocked fetch, hand off to browser native download
    if (mode === 'file') {
      const ext = guessExtension(item.url);
      triggerBrowserFileDownload(item.url, `${sanitizeFilename(item.title)}.${ext}`);
      const handedOff: DownloadItem = {
        ...started,
        status: 'ready',
        progress: 100,
        error: 'Đã chuyển sang trình tải xuống mặc định của trình duyệt (do CORS).',
      };
      onUpdate(handedOff);
      return handedOff;
    }

    const failed: DownloadItem = {
      ...started,
      status: 'error',
      progress: 0,
      error:
        err?.message === 'CORS_BLOCKED'
          ? 'Bị chặn CORS khi lưu offline. Hãy thử chế độ "Tải file" hoặc cấu hình CORS proxy trong Cài đặt.'
          : err?.message || 'Lỗi tải xuống',
    };
    onUpdate(failed);
    return failed;
  } finally {
    activeControllers.delete(item.id);
  }
}

/** Run download tasks with limited concurrency (default 2 at a time) */
export async function runBatchDownloads(
  items: DownloadItem[],
  corsProxyUrl: string,
  onUpdate: (next: DownloadItem) => void,
  concurrency = 2
): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const next = queue.shift();
      if (!next) return;
      if (next.status === 'skipped' || next.status === 'ready') continue;
      await executeDownloadTask(next, corsProxyUrl, onUpdate);
    }
  });
  await Promise.all(workers);
}

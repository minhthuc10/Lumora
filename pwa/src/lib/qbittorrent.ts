import type { AppSettings, StremioStream } from '../types';
import { withCorsProxy } from './parsers';

export function buildMagnetLink(infoHash: string, title?: string): string {
  const cleanHash = infoHash.trim().toLowerCase();
  const dn = title ? `&dn=${encodeURIComponent(title)}` : '';
  return `magnet:?xt=urn:btih:${cleanHash}${dn}`;
}

/** Pick the best torrent stream (preferring 1080p > 720p > 4K > 480p) */
export function pickBestTorrentStream(streams: StremioStream[]): StremioStream | null {
  const torrents = streams.filter((s) => Boolean(s.infoHash));
  if (!torrents.length) return null;

  const score = (s: StremioStream) => {
    const q = (s.quality || '').toUpperCase();
    if (q === '1080P') return 40;
    if (q === '720P') return 30;
    if (q === '4K' || q === '2160P') return 25;
    if (q === '480P') return 15;
    return 10;
  };

  return [...torrents].sort((a, b) => score(b) - score(a))[0];
}

function normalizeBase(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function qbEndpoint(base: string, path: string, corsProxyUrl: string): string {
  const full = `${normalizeBase(base)}${path}`;
  return corsProxyUrl.trim() ? withCorsProxy(full, corsProxyUrl) : full;
}

/** Test connectivity to qBittorrent WebUI API v2 */
export async function testQBittorrentConnection(settings: AppSettings): Promise<string> {
  if (!settings.qbittorrentUrl.trim()) {
    throw new Error('Chưa nhập địa chỉ qBittorrent WebUI (ví dụ: http://localhost:8080)');
  }

  // Try login if credentials provided
  if (settings.qbittorrentUser.trim() || settings.qbittorrentPassword) {
    const loginBody = new URLSearchParams({
      username: settings.qbittorrentUser.trim(),
      password: settings.qbittorrentPassword,
    });
    const loginRes = await fetch(
      qbEndpoint(settings.qbittorrentUrl, '/api/v2/auth/login', settings.corsProxyUrl),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: loginBody.toString(),
        credentials: 'include',
      }
    );
    const loginText = await loginRes.text();
    if (!loginRes.ok || loginText.trim() === 'Fails.') {
      throw new Error('Đăng nhập qBittorrent thất bại. Kiểm tra tài khoản/mật khẩu.');
    }
  }

  const verRes = await fetch(
    qbEndpoint(settings.qbittorrentUrl, '/api/v2/app/version', settings.corsProxyUrl),
    { credentials: 'include' }
  );
  if (!verRes.ok) {
    throw new Error(`HTTP ${verRes.status} từ qBittorrent WebUI`);
  }
  return (await verRes.text()).trim();
}

/** Send one or more magnet links to qBittorrent WebUI API v2 */
export async function sendMagnetsToQBittorrent(
  magnets: string[],
  settings: AppSettings
): Promise<void> {
  if (!settings.qbittorrentUrl.trim()) {
    throw new Error('Chưa cấu hình qBittorrent WebUI trong Cài đặt.');
  }
  if (!magnets.length) return;

  // Authenticate if credentials are set
  if (settings.qbittorrentUser.trim() || settings.qbittorrentPassword) {
    const loginBody = new URLSearchParams({
      username: settings.qbittorrentUser.trim(),
      password: settings.qbittorrentPassword,
    });
    const loginRes = await fetch(
      qbEndpoint(settings.qbittorrentUrl, '/api/v2/auth/login', settings.corsProxyUrl),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: loginBody.toString(),
        credentials: 'include',
      }
    );
    const loginText = await loginRes.text();
    if (!loginRes.ok || loginText.trim() === 'Fails.') {
      throw new Error('Đăng nhập qBittorrent thất bại.');
    }
  }

  const form = new URLSearchParams();
  form.set('urls', magnets.join('\n'));
  if (settings.qbittorrentCategory.trim()) {
    form.set('category', settings.qbittorrentCategory.trim());
  }
  if (settings.qbittorrentSavePath.trim()) {
    form.set('savepath', settings.qbittorrentSavePath.trim());
  }

  const addRes = await fetch(
    qbEndpoint(settings.qbittorrentUrl, '/api/v2/torrents/add', settings.corsProxyUrl),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      credentials: 'include',
    }
  );
  if (!addRes.ok) {
    throw new Error(`Không gửi được sang qBittorrent (HTTP ${addRes.status})`);
  }
}

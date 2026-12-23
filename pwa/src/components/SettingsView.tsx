import React, { useState } from 'react';
import {
  Palette,
  Tv,
  Globe,
  Shield,
  Download,
  Upload,
  Trash2,
  Plus,
  RefreshCw,
  UserPlus,
  Lock,
  Info,
  Sliders,
} from 'lucide-react';
import type {
  AppColourChoice,
  AppSettings,
  PlaylistSource,
  Profile,
  ThemeMode,
} from '../types';
import { APP_COLOUR_SEEDS } from '../lib/colorExtract';
import { LANGUAGES, t } from '../lib/i18n';
import {
  exportBackupJSON,
  importBackupJSON,
  sha256Hex,
} from '../lib/db';
import { testQBittorrentConnection } from '../lib/qbittorrent';

interface SettingsViewProps {
  settings: AppSettings;
  playlists: PlaylistSource[];
  profiles: Profile[];
  activeProfile: Profile;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddM3UUrl: (name: string, url: string, epgUrl?: string) => Promise<void>;
  onAddM3UText: (name: string, content: string) => Promise<void>;
  onAddXtream: (name: string, serverUrl: string, username: string, password: string) => Promise<void>;
  onRefreshPlaylist: (pl: PlaylistSource) => Promise<void>;
  onDeletePlaylist: (id: string) => Promise<void>;
  onImportXmltvText: (xmlText: string) => Promise<void>;
  onImportXmltvUrl: (url: string) => Promise<void>;
  onSaveProfile: (p: Profile) => Promise<void>;
  onDeleteProfile: (id: string) => Promise<void>;
  onSwitchProfile: (id: string) => void;
  onReloadAll: () => Promise<void>;
  onNotify: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  playlists,
  profiles,
  activeProfile,
  onUpdateSettings,
  onAddM3UUrl,
  onAddM3UText,
  onAddXtream,
  onRefreshPlaylist,
  onDeletePlaylist,
  onImportXmltvText,
  onImportXmltvUrl,
  onSaveProfile,
  onDeleteProfile,
  onSwitchProfile,
  onReloadAll,
  onNotify,
}) => {
  const [m3uName, setM3uName] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uEpgUrl, setM3uEpgUrl] = useState('');
  const [xmltvUrl, setXmltvUrl] = useState('');

  const [xtName, setXtName] = useState('');
  const [xtServer, setXtServer] = useState('');
  const [xtUser, setXtUser] = useState('');
  const [xtPass, setXtPass] = useState('');

  const [newProfName, setNewProfName] = useState('');
  const [newProfPin, setNewProfPin] = useState('');
  const [newProfMaturity, setNewProfMaturity] = useState<Profile['maxMaturity']>('NC-17');
  const [newProfKid, setNewProfKid] = useState(false);

  const handleExport = async () => {
    const json = await exportBackupJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lumora-pwa-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Backup exported');
  };

  const handleImport = async (file: File) => {
    try {
      const text = await file.text();
      await importBackupJSON(text);
      await onReloadAll();
      onNotify('Backup restored successfully');
    } catch (err: any) {
      onNotify(err?.message || 'Failed to restore backup');
    }
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfName.trim()) return;
    const colors = ['#FFA64A', '#F0506E', '#4F9DFF', '#26C6B4', '#62C96B', '#AB6BFF'];
    const color = colors[profiles.length % colors.length];
    const pinHash = newProfPin.trim().length >= 4 ? await sha256Hex(newProfPin.trim()) : undefined;
    await onSaveProfile({
      id: `prof_${Date.now()}`,
      name: newProfName.trim(),
      avatarColor: color,
      avatarInitial: newProfName.trim()[0].toUpperCase(),
      pinHash,
      maxMaturity: newProfMaturity,
      kidMode: newProfKid,
      createdAt: Date.now(),
    });
    setNewProfName('');
    setNewProfPin('');
    onNotify('Profile created');
  };

  return (
    <div className="lm-container lm-col" style={{ gap: 20 }}>
      {/* Appearance */}
      <section className="lm-panel lm-col" style={{ gap: 14 }}>
        <div className="lm-row">
          <Palette size={18} color="var(--lm-accent)" />
          <strong>{t(settings.language, 'settings_appearance')}</strong>
        </div>

        <div>
          <div className="lm-small lm-muted" style={{ marginBottom: 8 }}>
            {t(settings.language, 'theme_mode')}
          </div>
          <div className="lm-chip-row" style={{ padding: 0 }}>
            {(['dark', 'light', 'pure-black'] as ThemeMode[]).map((m) => (
              <button
                key={m}
                type="button"
                className={`lm-chip ${settings.themeMode === m ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ themeMode: m })}
              >
                {m === 'dark'
                  ? t(settings.language, 'theme_dark')
                  : m === 'light'
                    ? t(settings.language, 'theme_light')
                    : t(settings.language, 'theme_pure')}
              </button>
            ))}
          </div>
        </div>

        <label className="lm-row" style={{ cursor: 'pointer', justifyContent: 'space-between' }}>
          <span>{t(settings.language, 'living_art')}</span>
          <input
            type="checkbox"
            checked={settings.livingArt}
            onChange={(e) => onUpdateSettings({ livingArt: e.target.checked })}
            style={{ width: 18, height: 18, accentColor: 'var(--lm-accent)' }}
          />
        </label>

        <div>
          <div className="lm-small lm-muted" style={{ marginBottom: 8 }}>
            {t(settings.language, 'app_colour')}
          </div>
          <div className="lm-row" style={{ flexWrap: 'wrap' }}>
            {(Object.keys(APP_COLOUR_SEEDS) as AppColourChoice[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => onUpdateSettings({ appColour: key })}
                className={`lm-chip ${settings.appColour === key ? 'active' : ''}`}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <span
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: '50%',
                    background: APP_COLOUR_SEEDS[key],
                    display: 'inline-block',
                  }}
                />
                {key === 'watching' ? 'Dynamic' : key.charAt(0).toUpperCase() + key.slice(1)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="lm-small lm-muted" style={{ display: 'block', marginBottom: 6 }}>
            <Globe size={13} style={{ verticalAlign: 'middle', marginInlineEnd: 4 }} />
            {t(settings.language, 'language')} (21)
          </label>
          <select
            className="lm-select"
            value={settings.language}
            onChange={(e) => onUpdateSettings({ language: e.target.value })}
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.native} — {l.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* IPTV Playlists & Xtream Codes */}
      <section className="lm-panel lm-col" style={{ gap: 14 }}>
        <div className="lm-row">
          <Tv size={18} color="var(--lm-accent)" />
          <strong>{t(settings.language, 'settings_sources')} (IPTV / M3U / Xtream / XMLTV)</strong>
        </div>

        <div>
          <label className="lm-small lm-muted" style={{ display: 'block', marginBottom: 6 }}>
            {t(settings.language, 'cors_proxy')}
          </label>
          <input
            className="lm-input"
            placeholder="https://your-cors-proxy.example.com/?url={url}"
            value={settings.corsProxyUrl}
            onChange={(e) => onUpdateSettings({ corsProxyUrl: e.target.value })}
          />
          <div className="lm-small lm-muted" style={{ marginTop: 4 }}>
            Optional: used automatically if an IPTV playlist, Xtream API, or HLS stream blocks browser CORS.
          </div>
        </div>

        {/* M3U URL / File */}
        <div style={{ padding: 14, borderRadius: 14, background: 'var(--lm-surface-2)' }} className="lm-col">
          <strong className="lm-small">Add M3U / M3U8 playlist</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
            <input className="lm-input" placeholder="Playlist name" value={m3uName} onChange={(e) => setM3uName(e.target.value)} />
            <input className="lm-input" placeholder="https://.../playlist.m3u8" value={m3uUrl} onChange={(e) => setM3uUrl(e.target.value)} />
            <input className="lm-input" placeholder="XMLTV EPG URL (optional)" value={m3uEpgUrl} onChange={(e) => setM3uEpgUrl(e.target.value)} />
          </div>
          <div className="lm-row" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              className="lm-btn lm-btn-primary lm-btn-sm"
              onClick={async () => {
                if (!m3uUrl.trim()) return;
                await onAddM3UUrl(m3uName.trim() || 'M3U Playlist', m3uUrl.trim(), m3uEpgUrl.trim() || undefined);
                setM3uName('');
                setM3uUrl('');
                setM3uEpgUrl('');
              }}
            >
              <Plus size={14} /> Add URL
            </button>
            <label className="lm-btn lm-btn-surface lm-btn-sm">
              <Upload size={14} /> Upload .m3u / .m3u8
              <input
                type="file"
                accept=".m3u,.m3u8,.txt"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const text = await f.text();
                  await onAddM3UText(m3uName.trim() || f.name.replace(/\.(m3u8?|txt)$/i, ''), text);
                }}
              />
            </label>
          </div>
        </div>

        {/* Xtream Codes */}
        <div style={{ padding: 14, borderRadius: 14, background: 'var(--lm-surface-2)' }} className="lm-col">
          <strong className="lm-small">Add Xtream Codes login</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
            <input className="lm-input" placeholder="Name" value={xtName} onChange={(e) => setXtName(e.target.value)} />
            <input className="lm-input" placeholder="http://server:port" value={xtServer} onChange={(e) => setXtServer(e.target.value)} />
            <input className="lm-input" placeholder="Username" value={xtUser} onChange={(e) => setXtUser(e.target.value)} />
            <input className="lm-input" type="password" placeholder="Password" value={xtPass} onChange={(e) => setXtPass(e.target.value)} />
          </div>
          <button
            type="button"
            className="lm-btn lm-btn-tonal lm-btn-sm"
            style={{ alignSelf: 'flex-start' }}
            onClick={async () => {
              if (!xtServer || !xtUser || !xtPass) return;
              await onAddXtream(xtName.trim() || 'Xtream IPTV', xtServer.trim(), xtUser.trim(), xtPass.trim());
              setXtName('');
              setXtServer('');
              setXtUser('');
              setXtPass('');
            }}
          >
            <Plus size={14} /> Connect Xtream
          </button>
        </div>

        {/* XMLTV EPG */}
        <div style={{ padding: 14, borderRadius: 14, background: 'var(--lm-surface-2)' }} className="lm-col">
          <strong className="lm-small">Import XMLTV TV Guide (EPG)</strong>
          <div className="lm-row" style={{ flexWrap: 'wrap' }}>
            <input
              className="lm-input"
              style={{ flex: 1, minWidth: 200 }}
              placeholder="https://.../epg.xml"
              value={xmltvUrl}
              onChange={(e) => setXmltvUrl(e.target.value)}
            />
            <button
              type="button"
              className="lm-btn lm-btn-surface lm-btn-sm"
              onClick={async () => {
                if (!xmltvUrl.trim()) return;
                await onImportXmltvUrl(xmltvUrl.trim());
                setXmltvUrl('');
              }}
            >
              Fetch EPG
            </button>
            <label className="lm-btn lm-btn-surface lm-btn-sm">
              Upload .xml
              <input
                type="file"
                accept=".xml"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  await onImportXmltvText(await f.text());
                }}
              />
            </label>
          </div>
        </div>

        {/* Installed playlists */}
        {playlists.length > 0 && (
          <div className="lm-col">
            <strong className="lm-small">Saved playlists ({playlists.length})</strong>
            {playlists.map((pl) => (
              <div
                key={pl.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: 10,
                  borderRadius: 12,
                  background: 'var(--lm-surface-2)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                    {pl.name} <span className="lm-badge">{pl.type.toUpperCase()}</span>
                  </div>
                  <div className="lm-small lm-muted">
                    {pl.channelCount} live
                    {pl.vodCount ? ` · ${pl.vodCount} movies` : ''}
                    {pl.seriesCount ? ` · ${pl.seriesCount} series` : ''}
                  </div>
                </div>
                <div className="lm-row">
                  <button type="button" className="lm-icon-btn" onClick={() => onRefreshPlaylist(pl)} aria-label="Refresh">
                    <RefreshCw size={15} />
                  </button>
                  <button type="button" className="lm-icon-btn" onClick={() => onDeletePlaylist(pl.id)} aria-label="Delete">
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Playback & Subtitles */}
      <section className="lm-panel lm-col" style={{ gap: 12 }}>
        <div className="lm-row">
          <Sliders size={18} color="var(--lm-accent)" />
          <strong>{t(settings.language, 'settings_playback')} & {t(settings.language, 'settings_subtitles')}</strong>
        </div>
        <label className="lm-row" style={{ justifyContent: 'space-between', cursor: 'pointer' }}>
          <span>Autoplay next episode</span>
          <input
            type="checkbox"
            checked={settings.autoplayNextEpisode}
            onChange={(e) => onUpdateSettings({ autoplayNextEpisode: e.target.checked })}
          />
        </label>
        <label className="lm-row" style={{ justifyContent: 'space-between', cursor: 'pointer' }}>
          <span>Auto-skip intros (IntroDB / AniSkip)</span>
          <input
            type="checkbox"
            checked={settings.skipIntroAuto}
            onChange={(e) => onUpdateSettings({ skipIntroAuto: e.target.checked })}
          />
        </label>
        <label className="lm-row" style={{ justifyContent: 'space-between', cursor: 'pointer' }}>
          <span>Show streaming-service rows</span>
          <input
            type="checkbox"
            checked={settings.showStreamingRows}
            onChange={(e) => onUpdateSettings({ showStreamingRows: e.target.checked })}
          />
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          <div>
            <label className="lm-small lm-muted">OpenSubtitles API key (optional)</label>
            <input
              className="lm-input"
              placeholder="API key"
              value={settings.openSubtitlesApiKey}
              onChange={(e) => onUpdateSettings({ openSubtitlesApiKey: e.target.value })}
            />
          </div>
          <div>
            <label className="lm-small lm-muted">Trakt Client ID (optional)</label>
            <input
              className="lm-input"
              placeholder="Client ID"
              value={settings.traktClientId}
              onChange={(e) => onUpdateSettings({ traktClientId: e.target.value })}
            />
          </div>
          <div>
            <label className="lm-small lm-muted">Simkl Client ID (optional)</label>
            <input
              className="lm-input"
              placeholder="Client ID"
              value={settings.simklClientId}
              onChange={(e) => onUpdateSettings({ simklClientId: e.target.value })}
            />
          </div>
        </div>
      </section>

      {/* qBittorrent WebUI */}
      <section className="lm-panel lm-col" style={{ gap: 12 }}>
        <div className="lm-row">
          <Download size={18} color="var(--lm-accent)" />
          <strong>Liên kết qBittorrent (WebUI API)</strong>
        </div>
        <p className="lm-small lm-muted" style={{ margin: 0 }}>
          Khi phim/series chỉ có nguồn <strong>Torrent</strong>, Lumora sẽ gửi thẳng link magnet sang qBittorrent của bạn (bật trong qBittorrent → Settings → Web UI).
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          <input
            className="lm-input"
            placeholder="http://localhost:8080"
            value={settings.qbittorrentUrl}
            onChange={(e) => onUpdateSettings({ qbittorrentUrl: e.target.value })}
          />
          <input
            className="lm-input"
            placeholder="Username (tuỳ chọn)"
            value={settings.qbittorrentUser}
            onChange={(e) => onUpdateSettings({ qbittorrentUser: e.target.value })}
          />
          <input
            className="lm-input"
            type="password"
            placeholder="Password (tuỳ chọn)"
            value={settings.qbittorrentPassword}
            onChange={(e) => onUpdateSettings({ qbittorrentPassword: e.target.value })}
          />
          <input
            className="lm-input"
            placeholder="Category (vd: Lumora)"
            value={settings.qbittorrentCategory}
            onChange={(e) => onUpdateSettings({ qbittorrentCategory: e.target.value })}
          />
          <input
            className="lm-input"
            placeholder="Save path (tuỳ chọn)"
            value={settings.qbittorrentSavePath}
            onChange={(e) => onUpdateSettings({ qbittorrentSavePath: e.target.value })}
          />
        </div>
        <div className="lm-row" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="lm-btn lm-btn-tonal lm-btn-sm"
            onClick={async () => {
              try {
                const ver = await testQBittorrentConnection(settings);
                onNotify(`Kết nối qBittorrent thành công (${ver})`);
              } catch (err: any) {
                onNotify(
                  err?.message ||
                    'Không kết nối được qBittorrent. Kiểm tra CORS, Mixed Content (HTTPS -> HTTP) hoặc bật Bypass localhost auth.'
                );
              }
            }}
          >
            Kiểm tra kết nối
          </button>
        </div>
        <div className="lm-small lm-muted">
          Lưu ý: khi mở Lumora trên HTTPS (GitHub Pages), trình duyệt có thể chặn gọi <code>http://localhost:8080</code> do <strong>Mixed Content / CORS</strong>. Bạn có thể dùng reverse proxy HTTPS có CORS, chạy Lumora ở <code>localhost</code>, hoặc bấm <strong>Mở qBittorrent</strong> / copy <strong>Magnet</strong> trực tiếp mà không cần cấu hình WebUI.
        </div>
      </section>

      {/* Profiles & Parental Controls */}
      <section className="lm-panel lm-col" style={{ gap: 12 }}>
        <div className="lm-row">
          <Shield size={18} color="var(--lm-accent)" />
          <strong>{t(settings.language, 'settings_parental')}</strong>
        </div>

        <div className="lm-row" style={{ flexWrap: 'wrap' }}>
          {profiles.map((p) => (
            <div
              key={p.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 12px',
                borderRadius: 999,
                background: p.id === activeProfile.id ? 'var(--lm-accent-container)' : 'var(--lm-surface-2)',
                border: '1px solid var(--lm-border)',
                cursor: 'pointer',
              }}
              onClick={() => onSwitchProfile(p.id)}
            >
              <span
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  background: p.avatarColor,
                  color: '#111',
                  fontWeight: 800,
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 13,
                }}
              >
                {p.avatarInitial}
              </span>
              <span style={{ fontWeight: 700, fontSize: 13 }}>
                {p.name} {p.pinHash && <Lock size={11} />}
                {p.kidMode ? ' (Kids)' : ''}
              </span>
              {p.id !== 'default' && (
                <button
                  type="button"
                  style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 0 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteProfile(p.id);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          ))}
        </div>

        <form className="lm-row" style={{ flexWrap: 'wrap' }} onSubmit={handleCreateProfile}>
          <input
            className="lm-input"
            style={{ width: 160 }}
            placeholder="Profile name"
            value={newProfName}
            onChange={(e) => setNewProfName(e.target.value)}
          />
          <input
            className="lm-input"
            style={{ width: 130 }}
            type="password"
            placeholder="PIN (4-8 digits)"
            value={newProfPin}
            onChange={(e) => setNewProfPin(e.target.value)}
          />
          <select
            className="lm-select"
            style={{ width: 120 }}
            value={newProfMaturity}
            onChange={(e) => setNewProfMaturity(e.target.value as Profile['maxMaturity'])}
          >
            <option value="ALL">ALL</option>
            <option value="PG">PG</option>
            <option value="PG-13">PG-13</option>
            <option value="R">R</option>
            <option value="NC-17">NC-17</option>
          </select>
          <label className="lm-row lm-small" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={newProfKid} onChange={(e) => setNewProfKid(e.target.checked)} />
            Kid mode
          </label>
          <button type="submit" className="lm-btn lm-btn-tonal lm-btn-sm">
            <UserPlus size={14} /> Add profile
          </button>
        </form>
      </section>

      {/* Backup & About */}
      <section className="lm-panel lm-col" style={{ gap: 12 }}>
        <div className="lm-row">
          <Info size={18} color="var(--lm-accent)" />
          <strong>{t(settings.language, 'settings_about')}</strong>
        </div>
        <div className="lm-row" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="lm-btn lm-btn-surface lm-btn-sm" onClick={handleExport}>
            <Download size={14} /> Export JSON backup
          </button>
          <label className="lm-btn lm-btn-surface lm-btn-sm">
            <Upload size={14} /> Restore JSON backup
            <input
              type="file"
              accept=".json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImport(f);
              }}
            />
          </label>
        </div>
        <p className="lm-small lm-muted" style={{ margin: 0 }}>
          Lumora PWA v0.1.3-pwa · GPL-3.0. Local-first: all playlists, addons, profiles, watch history, and recommendations stay in your browser IndexedDB.
        </p>
      </section>
    </div>
  );
};

import React, { useState } from 'react';
import { Puzzle, Plus, Trash2, LogIn, Globe, Check, Loader2, Shield } from 'lucide-react';
import type { AppSettings, NuvioPluginRepo, StremioAddon } from '../types';
import { installAddonFromUrl, loginStremioAccount } from '../lib/stremio';
import { t } from '../lib/i18n';

interface AddonsViewProps {
  addons: StremioAddon[];
  pluginRepos: NuvioPluginRepo[];
  settings: AppSettings;
  onAddAddon: (addon: StremioAddon) => Promise<void>;
  onToggleAddon: (addon: StremioAddon) => Promise<void>;
  onDeleteAddon: (id: string) => Promise<void>;
  onAddPluginRepo: (repo: NuvioPluginRepo) => Promise<void>;
  onDeletePluginRepo: (id: string) => Promise<void>;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onNotify: (msg: string) => void;
}

export const AddonsView: React.FC<AddonsViewProps> = ({
  addons,
  pluginRepos,
  settings,
  onAddAddon,
  onToggleAddon,
  onDeleteAddon,
  onAddPluginRepo,
  onDeletePluginRepo,
  onUpdateSettings,
  onNotify,
}) => {
  const [addonUrl, setAddonUrl] = useState('');
  const [installing, setInstalling] = useState(false);

  const [stremioEmail, setStremioEmail] = useState(settings.stremioEmail || '');
  const [stremioPass, setStremioPass] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const [repoName, setRepoName] = useState('');
  const [repoUrl, setRepoUrl] = useState('');

  const handleInstall = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addonUrl.trim()) return;
    setInstalling(true);
    try {
      const addon = await installAddonFromUrl(addonUrl, settings.corsProxyUrl);
      await onAddAddon(addon);
      setAddonUrl('');
      onNotify(`Installed addon: ${addon.name}`);
    } catch (err: any) {
      onNotify(err?.message || 'Failed to install addon');
    } finally {
      setInstalling(false);
    }
  };

  const handleStremioLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stremioEmail || !stremioPass) return;
    setSigningIn(true);
    try {
      const res = await loginStremioAccount(stremioEmail, stremioPass, settings.corsProxyUrl);
      onUpdateSettings({ stremioEmail: res.email, stremioAuthKey: res.authKey });
      for (const a of res.addons) {
        await onAddAddon(a);
      }
      setStremioPass('');
      onNotify(`Synced ${res.addons.length} addons from Stremio`);
    } catch (err: any) {
      onNotify(err?.message || 'Stremio login failed (try configuring a CORS proxy in Settings)');
    } finally {
      setSigningIn(false);
    }
  };

  const handleAddRepo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repoUrl.trim()) return;
    await onAddPluginRepo({
      id: `repo_${Date.now()}`,
      name: repoName.trim() || 'Plugin Repo',
      url: repoUrl.trim(),
      enabled: true,
      addedAt: Date.now(),
    });
    setRepoName('');
    setRepoUrl('');
    onNotify('Added Nuvio plugin repository');
  };

  return (
    <div className="lm-container lm-col" style={{ gap: 20 }}>
      {/* Install Addon */}
      <form className="lm-panel lm-col" onSubmit={handleInstall}>
        <div className="lm-row">
          <Puzzle size={18} color="var(--lm-accent)" />
          <strong>{t(settings.language, 'install_addon')}</strong>
        </div>
        <p className="lm-small lm-muted" style={{ margin: 0 }}>
          Paste any Stremio addon manifest URL (<code>https://.../manifest.json</code> or <code>stremio://...</code>).
        </p>
        <div className="lm-row" style={{ flexWrap: 'wrap' }}>
          <input
            className="lm-input"
            style={{ flex: 1, minWidth: 220 }}
            placeholder="https://v3-cinemeta.strem.io/manifest.json"
            value={addonUrl}
            onChange={(e) => setAddonUrl(e.target.value)}
          />
          <button type="submit" className="lm-btn lm-btn-primary" disabled={installing}>
            {installing ? <Loader2 size={15} /> : <Plus size={15} />} Install
          </button>
        </div>
      </form>

      {/* Sign in with Stremio */}
      <form className="lm-panel lm-col" onSubmit={handleStremioLogin}>
        <div className="lm-row">
          <LogIn size={18} color="var(--lm-accent)" />
          <strong>{t(settings.language, 'sign_in_stremio')}</strong>
          {settings.stremioAuthKey && <span className="lm-badge">Signed in</span>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          <input
            className="lm-input"
            type="email"
            placeholder="Email"
            value={stremioEmail}
            onChange={(e) => setStremioEmail(e.target.value)}
          />
          <input
            className="lm-input"
            type="password"
            placeholder="Password"
            value={stremioPass}
            onChange={(e) => setStremioPass(e.target.value)}
          />
        </div>
        <div className="lm-row">
          <button type="submit" className="lm-btn lm-btn-tonal" disabled={signingIn}>
            {signingIn ? <Loader2 size={15} /> : <LogIn size={15} />} Sync addons
          </button>
          {settings.stremioAuthKey && (
            <button
              type="button"
              className="lm-btn lm-btn-surface lm-btn-sm"
              onClick={() => onUpdateSettings({ stremioAuthKey: '', stremioEmail: '' })}
            >
              Sign out
            </button>
          )}
        </div>
      </form>

      {/* Installed Addons List */}
      <div className="lm-panel lm-col">
        <strong>Installed addons ({addons.length})</strong>
        {addons.map((a) => (
          <div
            key={a.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: 12,
              borderRadius: 14,
              background: 'var(--lm-surface-2)',
              border: '1px solid var(--lm-border)',
            }}
          >
            <div className="lm-row" style={{ minWidth: 0 }}>
              {a.logo ? (
                <img src={a.logo} alt={a.name} style={{ width: 40, height: 40, borderRadius: 10, objectFit: 'contain' }} />
              ) : (
                <div style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--lm-surface-3)', display: 'grid', placeItems: 'center' }}>
                  <Globe size={18} />
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>
                  {a.name} {a.version && <span className="lm-small lm-muted">v{a.version}</span>}
                </div>
                <div className="lm-small lm-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {a.resources.join(' · ')} — {a.description || a.url}
                </div>
              </div>
            </div>
            <div className="lm-row" style={{ flexShrink: 0 }}>
              <button
                type="button"
                className={`lm-btn lm-btn-sm ${a.enabled ? 'lm-btn-tonal' : 'lm-btn-surface'}`}
                onClick={() => onToggleAddon(a)}
              >
                {a.enabled ? <><Check size={13} /> On</> : 'Off'}
              </button>
              <button
                type="button"
                className="lm-icon-btn"
                aria-label="Remove addon"
                onClick={() => onDeleteAddon(a.id)}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Nuvio-format Plugin Repositories */}
      <div className="lm-panel lm-col">
        <div className="lm-row">
          <Shield size={18} color="var(--lm-accent)" />
          <strong>Plugin repositories (Nuvio format)</strong>
        </div>
        <p className="lm-small lm-muted" style={{ margin: 0 }}>
          Manage scraper repository manifests. On the web PWA, repositories are stored locally in IndexedDB and isolated from your accounts.
        </p>
        <form className="lm-row" style={{ flexWrap: 'wrap' }} onSubmit={handleAddRepo}>
          <input
            className="lm-input"
            style={{ width: 180 }}
            placeholder="Repository name"
            value={repoName}
            onChange={(e) => setRepoName(e.target.value)}
          />
          <input
            className="lm-input"
            style={{ flex: 1, minWidth: 200 }}
            placeholder="https://.../manifest.json"
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
          />
          <button type="submit" className="lm-btn lm-btn-surface">
            <Plus size={15} /> Add repo
          </button>
        </form>
        {pluginRepos.map((r) => (
          <div
            key={r.id}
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
              <div style={{ fontWeight: 700, fontSize: 13.5 }}>{r.name}</div>
              <div className="lm-small lm-muted">{r.url}</div>
            </div>
            <button type="button" className="lm-icon-btn" onClick={() => onDeletePluginRepo(r.id)}>
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

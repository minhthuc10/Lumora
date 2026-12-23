import React, { useEffect, useState } from 'react';
import {
  X,
  Play,
  Heart,
  Download,
  ExternalLink,
  Copy,
  Sparkles,
  Loader2,
  Clock,
  Star,
} from 'lucide-react';
import type {
  MediaEpisode,
  MediaItem,
  PlaylistSource,
  StremioAddon,
  StremioStream,
  SubtitleResult,
  WatchEntry,
} from '../types';
import { fetchAddonMeta, fetchAddonSubtitles, fetchStreamsParallel } from '../lib/stremio';
import { fetchXtreamSeriesEpisodes } from '../lib/parsers';
import { PosterCard } from './PosterCard';
import { t } from '../lib/i18n';

interface DetailsModalProps {
  item: MediaItem;
  addons: StremioAddon[];
  playlists: PlaylistSource[];
  corsProxyUrl: string;
  language: string;
  isFav: boolean;
  resumeEntry?: WatchEntry;
  relatedItems: MediaItem[];
  onClose: () => void;
  onToggleFav: (item: MediaItem) => void;
  onPlay: (
    item: MediaItem,
    streamUrl: string,
    episode?: MediaEpisode,
    subtitles?: SubtitleResult[],
    startPos?: number
  ) => void;
  onQueueDownload: (
    item: MediaItem,
    url: string,
    opts?: { episode?: MediaEpisode; mode?: 'cache' | 'file' | 'qbittorrent' }
  ) => void;
  onQueueSeriesDownload: (
    item: MediaItem,
    episodes: MediaEpisode[],
    mode: 'cache' | 'file' | 'qbittorrent'
  ) => Promise<void>;
  onSendToQBittorrent: (infoHash: string, title: string, episode?: MediaEpisode) => Promise<void>;
  onSelectRelated: (item: MediaItem) => void;
  onNotify: (msg: string) => void;
}

export const DetailsModal: React.FC<DetailsModalProps> = ({
  item,
  addons,
  playlists,
  corsProxyUrl,
  language,
  isFav,
  resumeEntry,
  relatedItems,
  onClose,
  onToggleFav,
  onPlay,
  onQueueDownload,
  onQueueSeriesDownload,
  onSendToQBittorrent,
  onSelectRelated,
  onNotify,
}) => {
  const [meta, setMeta] = useState<MediaItem>(item);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [selectedEp, setSelectedEp] = useState<MediaEpisode | undefined>();
  const [streams, setStreams] = useState<StremioStream[]>([]);
  const [loadingStreams, setLoadingStreams] = useState(false);
  const [subtitles, setSubtitles] = useState<SubtitleResult[]>([]);
  const [downloadMode, setDownloadMode] = useState<'cache' | 'file' | 'qbittorrent'>('cache');
  const [batchStarting, setBatchStarting] = useState(false);

  useEffect(() => {
    setMeta(item);
    setStreams([]);
    setSelectedEp(undefined);

    let cancelled = false;
    const load = async () => {
      // Xtream series episodes
      if (item.kind === 'series' && item.id.startsWith('xt:series:') && item.playlistId) {
        const pl = playlists.find((p) => p.id === item.playlistId);
        const seriesId = item.id.split(':').pop();
        if (pl && seriesId) {
          setLoadingMeta(true);
          try {
            const eps = await fetchXtreamSeriesEpisodes(pl, seriesId, corsProxyUrl);
            if (!cancelled && eps.length) {
              setMeta((prev) => ({ ...prev, episodes: eps }));
              setSelectedSeason(eps[0].season);
            }
          } finally {
            if (!cancelled) setLoadingMeta(false);
          }
          return;
        }
      }

      // Stremio meta enrichment
      if (item.kind !== 'live' && !item.id.startsWith('xt:') && !item.id.startsWith('m3u:')) {
        setLoadingMeta(true);
        try {
          const rich = await fetchAddonMeta(addons, item.kind, item.id, corsProxyUrl);
          if (!cancelled && rich) {
            setMeta((prev) => ({ ...prev, ...rich, poster: rich.poster || prev.poster }));
            if (rich.episodes?.length) {
              const firstRegular = rich.episodes.find((e) => e.season > 0) || rich.episodes[0];
              setSelectedSeason(firstRegular.season);
            }
          }
        } finally {
          if (!cancelled) setLoadingMeta(false);
        }
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [item, addons, playlists, corsProxyUrl]);

  const queryStreams = async (ep?: MediaEpisode) => {
    const queryId = ep ? ep.id : meta.id;
    const targetUrl = ep?.streamUrl || meta.streamUrl;

    if (targetUrl) {
      onPlay(meta, targetUrl, ep, subtitles, resumeEntry?.positionSec);
      return;
    }

    if (meta.kind === 'live') return;

    setSelectedEp(ep);
    setLoadingStreams(true);
    setStreams([]);
    try {
      const [foundStreams, foundSubs] = await Promise.all([
        fetchStreamsParallel(addons, meta.kind, queryId, corsProxyUrl),
        fetchAddonSubtitles(addons, meta.kind, queryId, corsProxyUrl),
      ]);
      setStreams(foundStreams);
      setSubtitles(foundSubs);
      if (foundStreams.length === 0) {
        onNotify('No stream addons returned sources. Install a stream addon in Addons.');
      }
    } finally {
      setLoadingStreams(false);
    }
  };

  const seasons = Array.from(new Set((meta.episodes || []).map((e) => e.season))).sort((a, b) => a - b);
  const seasonEpisodes = (meta.episodes || []).filter((e) => e.season === selectedSeason);

  return (
    <div className="lm-modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="lm-modal" onClick={(e) => e.stopPropagation()}>
        {/* Hero Backdrop */}
        <div style={{ position: 'relative', minHeight: 260, overflow: 'hidden' }}>
          {(meta.backdrop || meta.poster) && (
            <img
              src={meta.backdrop || meta.poster}
              alt={meta.title}
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                filter: 'saturate(1.1)',
              }}
            />
          )}
          <div className="lm-hero-scrim" />
          <button
            type="button"
            className="lm-icon-btn"
            onClick={onClose}
            aria-label="Close"
            style={{ position: 'absolute', top: 16, insetInlineEnd: 16, zIndex: 4 }}
          >
            <X size={18} />
          </button>

          <div style={{ position: 'relative', zIndex: 2, padding: '120px 24px 20px' }}>
            <div className="lm-hero-meta">
              {meta.year && <span>{meta.year}</span>}
              {meta.rating && (
                <span className="lm-row" style={{ gap: 3 }}>
                  <Star size={13} fill="currentColor" /> {meta.rating.toFixed(1)}
                </span>
              )}
              {meta.runtimeMinutes && (
                <span className="lm-row" style={{ gap: 3 }}>
                  <Clock size={13} /> {meta.runtimeMinutes}m
                </span>
              )}
              {meta.genres.slice(0, 3).map((g) => (
                <span key={g} className="lm-badge">
                  {g}
                </span>
              ))}
            </div>
            <h2 className="lm-hero-title" style={{ fontSize: 'clamp(24px, 3.6vw, 36px)' }}>
              {meta.title}
            </h2>

            <div className="lm-hero-actions">
              {meta.kind !== 'series' || meta.streamUrl ? (
                <button
                  type="button"
                  className="lm-btn lm-btn-primary"
                  onClick={() => queryStreams(undefined)}
                >
                  <Play size={16} fill="currentColor" />
                  {resumeEntry && resumeEntry.positionSec > 15 ? t(language, 'resume') : t(language, 'play')}
                </button>
              ) : null}

              <button
                type="button"
                className={`lm-btn ${isFav ? 'lm-btn-tonal' : 'lm-btn-surface'}`}
                onClick={() => onToggleFav(meta)}
              >
                <Heart size={16} fill={isFav ? 'currentColor' : 'none'} />
                {isFav ? t(language, 'fav_remove') : t(language, 'fav_add')}
              </button>

              {meta.streamUrl && meta.kind !== 'live' && (
                <button
                  type="button"
                  className="lm-btn lm-btn-surface"
                  onClick={() => onQueueDownload(meta, meta.streamUrl!)}
                >
                  <Download size={16} /> Offline
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
          {meta.overview && (
            <p style={{ margin: 0, lineHeight: 1.6, color: 'var(--lm-text-secondary)', fontSize: 14.5 }}>
              {meta.overview}
            </p>
          )}

          {(meta.cast?.length || meta.director) && (
            <div className="lm-small lm-muted" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {meta.director && (
                <div>
                  <strong style={{ color: 'var(--lm-text)' }}>Director:</strong> {meta.director}
                </div>
              )}
              {meta.cast?.length ? (
                <div>
                  <strong style={{ color: 'var(--lm-text)' }}>Cast:</strong> {meta.cast.slice(0, 8).join(', ')}
                </div>
              ) : null}
            </div>
          )}

          {/* Streams Picker */}
          {(loadingStreams || streams.length > 0) && (
            <div className="lm-panel">
              <div className="lm-row" style={{ marginBottom: 12 }}>
                <Sparkles size={16} color="var(--lm-accent)" />
                <strong>
                  Streams {selectedEp ? `· S${selectedEp.season}E${selectedEp.episode}` : ''}
                </strong>
                {loadingStreams && <Loader2 size={15} className="spin" />}
              </div>

              {loadingStreams ? (
                <div className="lm-muted lm-small">Querying installed Stremio addons in parallel…</div>
              ) : (
                <div className="lm-col">
                  {streams.slice(0, 16).map((s, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: 10,
                        borderRadius: 12,
                        background: 'var(--lm-surface-2)',
                        border: '1px solid var(--lm-border)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div className="lm-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          <span className="lm-badge">{s.addonName}</span>
                          {s.quality && <span className="lm-badge">{s.quality}</span>}
                          {s.isTorrent && (
                            <span className="lm-badge" style={{ background: 'rgba(240,80,110,0.2)', color: 'var(--lm-danger)' }}>
                              Torrent
                            </span>
                          )}
                        </div>
                        <div
                          className="lm-small"
                          style={{ marginTop: 4, whiteSpace: 'pre-line', color: 'var(--lm-text)' }}
                        >
                          {s.title || s.name || s.url || s.infoHash}
                        </div>
                      </div>

                      <div className="lm-row" style={{ flexShrink: 0 }}>
                        {s.url ? (
                          <>
                            <button
                              type="button"
                              className="lm-btn lm-btn-surface lm-btn-sm"
                              onClick={() =>
                                onQueueDownload(meta, s.url!, {
                                  episode: selectedEp,
                                  mode: downloadMode,
                                })
                              }
                            >
                              <Download size={13} /> Tải
                            </button>
                            <button
                              type="button"
                              className="lm-btn lm-btn-primary lm-btn-sm"
                              onClick={() => onPlay(meta, s.url!, selectedEp, subtitles)}
                            >
                              <Play size={13} fill="currentColor" /> Play
                            </button>
                          </>
                        ) : s.infoHash ? (
                          <>
                            <button
                              type="button"
                              className="lm-btn lm-btn-primary lm-btn-sm"
                              onClick={() =>
                                onSendToQBittorrent(
                                  s.infoHash!,
                                  selectedEp
                                    ? `${meta.title} S${String(selectedEp.season).padStart(2, '0')}E${String(selectedEp.episode).padStart(2, '0')}`
                                    : meta.title,
                                  selectedEp
                                )
                              }
                            >
                              <Download size={13} /> qBittorrent
                            </button>
                            <button
                              type="button"
                              className="lm-btn lm-btn-surface lm-btn-sm"
                              onClick={() => {
                                const magnet = `magnet:?xt=urn:btih:${s.infoHash}`;
                                navigator.clipboard?.writeText(magnet);
                                onNotify('Đã copy link Magnet');
                              }}
                            >
                              <Copy size={13} /> Magnet
                            </button>
                            <a
                              className="lm-btn lm-btn-tonal lm-btn-sm"
                              href={`magnet:?xt=urn:btih:${s.infoHash}`}
                            >
                              <ExternalLink size={13} /> Open
                            </a>
                          </>
                        ) : s.externalUrl ? (
                          <a
                            className="lm-btn lm-btn-tonal lm-btn-sm"
                            href={s.externalUrl}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <ExternalLink size={13} /> Open
                          </a>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Series Episodes */}
          {meta.kind === 'series' && (
            <div>
              <div className="lm-row" style={{ justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap' }}>
                <div className="lm-row">
                  <strong style={{ fontSize: 16 }}>Episodes</strong>
                  {loadingMeta && <Loader2 size={15} />}
                </div>

                {(meta.episodes?.length || 0) > 0 && (
                  <div className="lm-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                    <select
                      className="lm-select"
                      style={{ width: 'auto', padding: '6px 10px', fontSize: 12, borderRadius: 999 }}
                      value={downloadMode}
                      onChange={(e) => setDownloadMode(e.target.value as 'cache' | 'file' | 'qbittorrent')}
                      aria-label="Download mode"
                    >
                      <option value="cache">Lưu offline (app)</option>
                      <option value="file">Tải file (.mp4)</option>
                      <option value="qbittorrent">Gửi sang qBittorrent</option>
                    </select>

                    <button
                      type="button"
                      className="lm-btn lm-btn-tonal lm-btn-sm"
                      disabled={batchStarting}
                      onClick={async () => {
                        if (!seasonEpisodes.length) return;
                        setBatchStarting(true);
                        try {
                          await onQueueSeriesDownload(meta, seasonEpisodes, downloadMode);
                        } finally {
                          setBatchStarting(false);
                        }
                      }}
                    >
                      {batchStarting ? <Loader2 size={13} /> : <Download size={13} />}
                      Tải mùa {selectedSeason} ({seasonEpisodes.length} tập)
                    </button>

                    <button
                      type="button"
                      className="lm-btn lm-btn-primary lm-btn-sm"
                      disabled={batchStarting}
                      onClick={async () => {
                        const regular = (meta.episodes || []).filter((e) => e.season > 0);
                        const targets = regular.length ? regular : meta.episodes || [];
                        if (!targets.length) return;
                        setBatchStarting(true);
                        try {
                          await onQueueSeriesDownload(meta, targets, downloadMode);
                        } finally {
                          setBatchStarting(false);
                        }
                      }}
                    >
                      {batchStarting ? <Loader2 size={13} /> : <Download size={13} />}
                      Tải cả series ({((meta.episodes || []).filter((e) => e.season > 0).length || meta.episodes?.length || 0)} tập)
                    </button>
                  </div>
                )}
              </div>

              {seasons.length > 0 ? (
                <>
                  <div className="lm-chip-row">
                    {seasons.map((sn) => (
                      <button
                        key={sn}
                        type="button"
                        className={`lm-chip ${selectedSeason === sn ? 'active' : ''}`}
                        onClick={() => setSelectedSeason(sn)}
                      >
                        {sn === 0 ? 'Specials' : `Season ${sn}`}
                      </button>
                    ))}
                  </div>

                  <div className="lm-col">
                    {seasonEpisodes.map((ep) => (
                      <div
                        key={ep.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          padding: 10,
                          borderRadius: 14,
                          background: 'var(--lm-surface)',
                          border: '1px solid var(--lm-border)',
                          cursor: 'pointer',
                        }}
                        onClick={() => queryStreams(ep)}
                      >
                        {ep.thumbnail ? (
                          <img
                            src={ep.thumbnail}
                            alt={ep.title}
                            style={{ width: 96, height: 56, borderRadius: 10, objectFit: 'cover', flexShrink: 0 }}
                          />
                        ) : (
                          <div
                            style={{
                              width: 96,
                              height: 56,
                              borderRadius: 10,
                              background: 'var(--lm-surface-2)',
                              display: 'grid',
                              placeItems: 'center',
                              fontWeight: 700,
                              flexShrink: 0,
                            }}
                          >
                            E{ep.episode}
                          </div>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                            {ep.episode}. {ep.title}
                          </div>
                          {ep.overview && (
                            <div
                              className="lm-small lm-muted"
                              style={{
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                                marginTop: 2,
                              }}
                            >
                              {ep.overview}
                            </div>
                          )}
                        </div>
                        {ep.streamUrl && (
                          <button
                            type="button"
                            className="lm-icon-btn"
                            aria-label="Download episode"
                            onClick={(e) => {
                              e.stopPropagation();
                              onQueueDownload(meta, ep.streamUrl!, {
                                episode: ep,
                                mode: downloadMode,
                              });
                            }}
                          >
                            <Download size={15} />
                          </button>
                        )}
                        <button type="button" className="lm-icon-btn" aria-label="Play episode">
                          <Play size={15} fill="currentColor" />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                !loadingMeta && (
                  <div className="lm-muted lm-small">No episodes metadata available yet.</div>
                )
              )}
            </div>
          )}

          {/* More like this */}
          {relatedItems.length > 0 && (
            <div>
              <strong style={{ fontSize: 16, display: 'block', marginBottom: 10 }}>
                More like this
              </strong>
              <div className="lm-row-scroll">
                {relatedItems.slice(0, 10).map((rel) => (
                  <PosterCard key={rel.id} item={rel} onSelect={onSelectRelated} />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

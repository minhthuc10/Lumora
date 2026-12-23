import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  X,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  PictureInPicture2,
  SkipForward,
  Moon,
  Subtitles,
  ListVideo,
  Cast,
  Gauge,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  AppSettings,
  MediaEpisode,
  PlaybackPayload,
  SkipSegment,
} from '../types';
import { fetchSkipSegments, srtToVtt } from '../lib/stremio';
import { withCorsProxy } from '../lib/parsers';
import { formatDuration, formatFinishTime } from '../lib/taste';
import { t } from '../lib/i18n';

interface VideoPlayerProps {
  payload: PlaybackPayload;
  settings: AppSettings;
  onClose: () => void;
  onProgress: (posSec: number, durSec: number, completed?: boolean) => void;
  onSwitchChannel?: (channelId: string) => void;
  onNextEpisode?: (ep: MediaEpisode) => void;
  onNotify: (msg: string) => void;
}

const ASPECT_CSS: Record<AppSettings['defaultAspectMode'], React.CSSProperties['objectFit']> = {
  fit: 'contain',
  fill: 'cover',
  zoom: 'cover',
  '16:9': 'fill',
  '4:3': 'contain',
};

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  payload,
  settings,
  onClose,
  onProgress,
  onSwitchChannel,
  onNextEpisode,
  onNotify,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimer = useRef<number | null>(null);

  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [hudVisible, setHudVisible] = useState(true);
  const [speed, setSpeed] = useState(settings.defaultPlaybackSpeed);
  const [aspect, setAspect] = useState<AppSettings['defaultAspectMode']>(settings.defaultAspectMode);
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [showChannels, setShowChannels] = useState(false);
  const [showSubMenu, setShowSubMenu] = useState(false);
  const [subUrl, setSubUrl] = useState<string | null>(null);
  const [skipSegments, setSkipSegments] = useState<SkipSegment[]>([]);
  const [activeSkip, setActiveSkip] = useState<SkipSegment | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [useProxy, setUseProxy] = useState(false);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);

  const effectiveUrl =
    useProxy && settings.corsProxyUrl
      ? withCorsProxy(payload.streamUrl, settings.corsProxyUrl)
      : payload.streamUrl;

  // Next episode lookup
  const nextEp = (() => {
    if (!payload.episode || !payload.item.episodes?.length) return null;
    const idx = payload.item.episodes.findIndex((e) => e.id === payload.episode!.id);
    if (idx >= 0 && idx + 1 < payload.item.episodes.length) {
      return payload.item.episodes[idx + 1];
    }
    return null;
  })();

  // Setup HLS / native video playback
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setErrorMsg(null);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const isHls = /\.m3u8(\?|$)/i.test(payload.streamUrl) || payload.isLive;

    if (isHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: Boolean(payload.isLive),
      });
      hlsRef.current = hls;
      hls.loadSource(effectiveUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (payload.startPositionSec && !payload.isLive) {
          video.currentTime = payload.startPositionSec;
        }
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) {
          if (!useProxy && settings.corsProxyUrl) {
            setUseProxy(true);
            onNotify('Retrying stream through CORS proxy…');
          } else {
            setErrorMsg(
              `Stream failed (${data.details}). If this is a CORS or mixed-content block, configure a CORS proxy URL in Settings.`
            );
          }
        }
      });
    } else {
      video.src = effectiveUrl;
      video.load();
      if (payload.startPositionSec && !payload.isLive) {
        video.onloadedmetadata = () => {
          video.currentTime = payload.startPositionSec!;
        };
      }
      video.play().catch(() => {});
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [effectiveUrl, payload.isLive, payload.streamUrl, payload.startPositionSec, settings.corsProxyUrl, useProxy, onNotify]);

  // Fetch IntroDB / AniSkip segments
  useEffect(() => {
    if (payload.isLive) return;
    fetchSkipSegments(payload.item, payload.episode?.season, payload.episode?.episode).then(
      setSkipSegments
    );
  }, [payload.item, payload.episode, payload.isLive]);

  // Sleep timer
  useEffect(() => {
    if (!sleepMinutes) return;
    const id = window.setTimeout(() => {
      videoRef.current?.pause();
      setSleepMinutes(null);
      onNotify('Sleep timer paused playback.');
    }, sleepMinutes * 60 * 1000);
    return () => window.clearTimeout(id);
  }, [sleepMinutes, onNotify]);

  // Up next countdown
  useEffect(() => {
    if (nextCountdown === null) return;
    if (nextCountdown <= 0 && nextEp && onNextEpisode) {
      onNextEpisode(nextEp);
      setNextCountdown(null);
      return;
    }
    const id = window.setTimeout(() => setNextCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => window.clearTimeout(id);
  }, [nextCountdown, nextEp, onNextEpisode]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const video = videoRef.current;
      if (!video) return;
      if (e.key === ' ') {
        e.preventDefault();
        video.paused ? video.play() : video.pause();
      } else if (e.key === 'ArrowRight') {
        video.currentTime = Math.min(video.duration || 0, video.currentTime + 10);
      } else if (e.key === 'ArrowLeft') {
        video.currentTime = Math.max(0, video.currentTime - 10);
      } else if (e.key === 'm' || e.key === 'M') {
        video.muted = !video.muted;
        setMuted(video.muted);
      } else if (e.key === 'f' || e.key === 'F') {
        toggleFullscreen();
      } else if (e.key === 'Escape') {
        onClose();
      }
      revealHud();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const revealHud = () => {
    setHudVisible(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setHudVisible(false), 3600);
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
    revealHud();
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  const togglePiP = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (v.requestPictureInPicture) {
        await v.requestPictureInPicture();
      }
    } catch {
      onNotify('Picture-in-Picture is not supported on this browser.');
    }
  };

  const triggerCast = async () => {
    const v = videoRef.current as any;
    if (v?.remote?.prompt) {
      try {
        await v.remote.prompt();
        return;
      } catch {
        // cancelled or unavailable
      }
    }
    onNotify('Remote casting requires AirPlay/Cast browser support.');
  };

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    setCurrentTime(v.currentTime);
    setDuration(v.duration || 0);

    // Check skip segments
    const seg = skipSegments.find((s) => v.currentTime >= s.startSec && v.currentTime < s.endSec - 1);
    setActiveSkip(seg || null);
    if (seg && settings.skipIntroAuto && seg.type === 'intro') {
      v.currentTime = seg.endSec;
      onNotify(`Skipped intro (${seg.source})`);
    }

    // Save progress every ~5s
    if (!payload.isLive && v.duration > 30 && Math.floor(v.currentTime) % 5 === 0) {
      const done = v.currentTime / v.duration > 0.92;
      onProgress(v.currentTime, v.duration, done);
    }

    // Up next prompt in last 20s
    if (
      settings.autoplayNextEpisode &&
      nextEp &&
      v.duration > 60 &&
      v.duration - v.currentTime <= 20 &&
      nextCountdown === null
    ) {
      setNextCountdown(12);
    }
  };

  const handleUploadSubtitle = async (file: File) => {
    const text = await file.text();
    const vtt = file.name.endsWith('.srt') ? srtToVtt(text) : text;
    const blob = new Blob([vtt], { type: 'text/vtt' });
    setSubUrl(URL.createObjectURL(blob));
    setShowSubMenu(false);
    onNotify(`Loaded subtitle: ${file.name}`);
  };

  const cycleSpeed = () => {
    const steps = [0.75, 1, 1.25, 1.5, 2];
    const next = steps[(steps.indexOf(speed) + 1) % steps.length];
    setSpeed(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
    onNotify(`Speed: ${next}x`);
  };

  const cycleAspect = () => {
    const modes: AppSettings['defaultAspectMode'][] = ['fit', 'fill', 'zoom', '16:9', '4:3'];
    const next = modes[(modes.indexOf(aspect) + 1) % modes.length];
    setAspect(next);
    onNotify(`Aspect: ${next}`);
  };

  return (
    <div
      ref={containerRef}
      className="lm-player-overlay"
      onMouseMove={revealHud}
      onClick={revealHud}
    >
      <video
        ref={videoRef}
        className="lm-player-video"
        style={{ objectFit: ASPECT_CSS[aspect] }}
        autoPlay
        playsInline
        crossOrigin="anonymous"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={handleTimeUpdate}
        onError={() => {
          if (!useProxy && settings.corsProxyUrl) {
            setUseProxy(true);
          } else {
            setErrorMsg('Playback error. Stream may be offline, DRM-protected, or blocked by CORS.');
          }
        }}
      >
        {subUrl && <track kind="subtitles" src={subUrl} default label="Subtitles" />}
      </video>

      {errorMsg && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            background: 'rgba(0,0,0,0.82)',
            padding: 24,
            textAlign: 'center',
            zIndex: 10,
          }}
        >
          <div className="lm-panel" style={{ maxWidth: 460 }}>
            <h3 style={{ margin: '0 0 8px' }}>Unable to play stream</h3>
            <p className="lm-muted lm-small" style={{ margin: '0 0 16px' }}>
              {errorMsg}
            </p>
            <div className="lm-row" style={{ justifyContent: 'center' }}>
              {settings.corsProxyUrl && !useProxy && (
                <button type="button" className="lm-btn lm-btn-tonal" onClick={() => setUseProxy(true)}>
                  Retry with proxy
                </button>
              )}
              <button type="button" className="lm-btn lm-btn-primary" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Skip Intro / Recap floating button */}
      {activeSkip && (
        <button
          type="button"
          className="lm-btn lm-btn-primary"
          onClick={(e) => {
            e.stopPropagation();
            if (videoRef.current) videoRef.current.currentTime = activeSkip.endSec;
            setActiveSkip(null);
          }}
          style={{ position: 'absolute', bottom: 110, insetInlineEnd: 24, zIndex: 12 }}
        >
          <SkipForward size={16} />
          {t(settings.language, 'skip_intro')} ({activeSkip.source})
        </button>
      )}

      {/* Up Next countdown card */}
      {nextCountdown !== null && nextEp && (
        <div
          className="lm-panel"
          style={{
            position: 'absolute',
            bottom: 110,
            insetInlineEnd: 24,
            zIndex: 14,
            width: 280,
            background: 'rgba(18,18,22,0.92)',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="lm-small lm-muted">
            {t(settings.language, 'up_next')} · {nextCountdown}s
          </div>
          <div style={{ fontWeight: 700, margin: '4px 0 10px' }}>
            S{nextEp.season}E{nextEp.episode} — {nextEp.title}
          </div>
          <div className="lm-row">
            <button
              type="button"
              className="lm-btn lm-btn-primary lm-btn-sm"
              onClick={() => onNextEpisode?.(nextEp)}
            >
              Play now
            </button>
            <button
              type="button"
              className="lm-btn lm-btn-surface lm-btn-sm"
              onClick={() => setNextCountdown(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Player HUD */}
      <div className={`lm-player-hud ${hudVisible ? '' : 'hidden'}`} onClick={(e) => e.stopPropagation()}>
        {/* Top bar */}
        <div className="lm-row" style={{ justifyContent: 'space-between' }}>
          <div className="lm-row" style={{ minWidth: 0 }}>
            <button type="button" className="lm-icon-btn" onClick={onClose} aria-label="Close player">
              <X size={20} />
            </button>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 16, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {payload.title}
              </div>
              <div className="lm-small" style={{ color: 'rgba(255,255,255,0.72)' }}>
                {payload.isLive ? (
                  <span className="lm-badge lm-badge-live">LIVE</span>
                ) : (
                  <>
                    {payload.subtitle || ''}
                    {duration > 0 && ` · ${t(settings.language, 'ends_at')} ${formatFinishTime(duration - currentTime)}`}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="lm-row" style={{ position: 'relative' }}>
            {payload.allChannels && payload.allChannels.length > 1 && (
              <button
                type="button"
                className="lm-icon-btn"
                onClick={() => setShowChannels((v) => !v)}
                aria-label="Channel drawer"
              >
                <ListVideo size={18} />
              </button>
            )}
            <button type="button" className="lm-icon-btn" onClick={() => setShowSubMenu((v) => !v)} aria-label="Subtitles">
              <Subtitles size={18} />
            </button>
            <button type="button" className="lm-icon-btn" onClick={() => setShowSleepMenu((v) => !v)} aria-label="Sleep timer">
              <Moon size={18} />
            </button>
            <button type="button" className="lm-icon-btn" onClick={cycleSpeed} aria-label="Playback speed">
              <Gauge size={18} />
            </button>
            <button type="button" className="lm-icon-btn" onClick={cycleAspect} aria-label="Aspect ratio">
              <SlidersHorizontal size={18} />
            </button>
            <button type="button" className="lm-icon-btn" onClick={triggerCast} aria-label="Cast">
              <Cast size={18} />
            </button>
            <button type="button" className="lm-icon-btn" onClick={togglePiP} aria-label="Picture in Picture">
              <PictureInPicture2 size={18} />
            </button>

            {showSleepMenu && (
              <div
                className="lm-panel"
                style={{ position: 'absolute', top: 48, insetInlineEnd: 0, width: 170, zIndex: 20, background: 'rgba(18,18,22,0.95)' }}
              >
                <div className="lm-small" style={{ fontWeight: 700, marginBottom: 8 }}>
                  {t(settings.language, 'sleep_timer')}
                </div>
                {[null, 15, 30, 45, 60, 90].map((m) => (
                  <button
                    key={String(m)}
                    type="button"
                    className={`lm-btn lm-btn-sm ${sleepMinutes === m ? 'lm-btn-primary' : 'lm-btn-surface'}`}
                    style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 4 }}
                    onClick={() => {
                      setSleepMinutes(m);
                      setShowSleepMenu(false);
                      onNotify(m ? `Sleep timer set: ${m} min` : 'Sleep timer off');
                    }}
                  >
                    {m ? `${m} min` : 'Off'}
                  </button>
                ))}
              </div>
            )}

            {showSubMenu && (
              <div
                className="lm-panel"
                style={{ position: 'absolute', top: 48, insetInlineEnd: 0, width: 240, zIndex: 20, background: 'rgba(18,18,22,0.95)' }}
              >
                <div className="lm-small" style={{ fontWeight: 700, marginBottom: 8 }}>
                  Subtitles
                </div>
                <label className="lm-btn lm-btn-tonal lm-btn-sm" style={{ width: '100%', marginBottom: 8 }}>
                  Load local .srt / .vtt
                  <input
                    type="file"
                    accept=".srt,.vtt"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadSubtitle(f);
                    }}
                  />
                </label>
                {payload.subtitleTracks?.slice(0, 6).map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    className="lm-btn lm-btn-surface lm-btn-sm"
                    style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 4 }}
                    onClick={() => {
                      setSubUrl(tr.url);
                      setShowSubMenu(false);
                      onNotify(`Subtitle: ${tr.label}`);
                    }}
                  >
                    {tr.label}
                  </button>
                ))}
                {subUrl && (
                  <button
                    type="button"
                    className="lm-btn lm-btn-danger lm-btn-sm"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setSubUrl(null);
                      setShowSubMenu(false);
                    }}
                  >
                    Disable subtitles
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Center controls */}
        <div className="lm-row" style={{ justifyContent: 'center', gap: 24 }}>
          {!payload.isLive && (
            <button
              type="button"
              className="lm-icon-btn"
              style={{ width: 52, height: 52 }}
              onClick={() => {
                if (videoRef.current) videoRef.current.currentTime = Math.max(0, currentTime - 10);
              }}
              aria-label="Back 10s"
            >
              <RotateCcw size={22} />
            </button>
          )}
          <button
            type="button"
            className="lm-btn lm-btn-primary"
            style={{ width: 68, height: 68, padding: 0, borderRadius: '50%' }}
            onClick={togglePlay}
            aria-label={playing ? 'Pause' : 'Play'}
          >
            {playing ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" />}
          </button>
          {!payload.isLive && (
            <button
              type="button"
              className="lm-icon-btn"
              style={{ width: 52, height: 52 }}
              onClick={() => {
                if (videoRef.current) videoRef.current.currentTime = Math.min(duration, currentTime + 10);
              }}
              aria-label="Forward 10s"
            >
              <RotateCw size={22} />
            </button>
          )}
        </div>

        {/* Bottom bar */}
        <div className="lm-col" style={{ gap: 8 }}>
          {!payload.isLive && duration > 0 && (
            <div className="lm-row">
              <span className="lm-small" style={{ minWidth: 48 }}>{formatDuration(currentTime)}</span>
              <input
                type="range"
                min={0}
                max={duration || 1}
                value={currentTime}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (videoRef.current) videoRef.current.currentTime = val;
                  setCurrentTime(val);
                }}
                style={{ flex: 1, accentColor: 'var(--lm-accent)' }}
              />
              <span className="lm-small" style={{ minWidth: 48, textAlign: 'end' }}>
                {formatDuration(duration)}
              </span>
            </div>
          )}

          <div className="lm-row" style={{ justifyContent: 'space-between' }}>
            <div className="lm-row">
              <button
                type="button"
                className="lm-icon-btn"
                onClick={() => {
                  if (!videoRef.current) return;
                  videoRef.current.muted = !muted;
                  setMuted(!muted);
                }}
                aria-label="Mute"
              >
                {muted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  setMuted(v === 0);
                  if (videoRef.current) {
                    videoRef.current.volume = v;
                    videoRef.current.muted = v === 0;
                  }
                }}
                style={{ width: 90, accentColor: 'var(--lm-accent)' }}
              />
              <span className="lm-small" style={{ color: 'rgba(255,255,255,0.72)' }}>
                {speed}x · {aspect}
              </span>
            </div>

            <button type="button" className="lm-icon-btn" onClick={toggleFullscreen} aria-label="Fullscreen">
              <Maximize size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Live Channel Drawer */}
      {showChannels && payload.allChannels && (
        <div
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            insetInlineEnd: 0,
            width: 300,
            maxWidth: '85vw',
            background: 'rgba(14,14,18,0.95)',
            backdropFilter: 'blur(20px)',
            borderInlineStart: '1px solid rgba(255,255,255,0.12)',
            zIndex: 25,
            display: 'flex',
            flexDirection: 'column',
            padding: 16,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="lm-row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
            <strong>Channels</strong>
            <button type="button" className="lm-icon-btn" onClick={() => setShowChannels(false)}>
              <X size={16} />
            </button>
          </div>
          <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {payload.allChannels.slice(0, 80).map((ch) => (
              <button
                key={ch.id}
                type="button"
                className={`lm-btn lm-btn-sm ${ch.id === payload.item.id ? 'lm-btn-primary' : 'lm-btn-surface'}`}
                style={{ justifyContent: 'flex-start', textAlign: 'start' }}
                onClick={() => {
                  onSwitchChannel?.(ch.id);
                  setShowChannels(false);
                }}
              >
                {ch.title}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

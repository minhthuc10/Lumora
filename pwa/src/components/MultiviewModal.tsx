import React, { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { X, Volume2, VolumeX, Plus, Trash2 } from 'lucide-react';
import type { MediaItem } from '../types';
import { withCorsProxy } from '../lib/parsers';

interface TileProps {
  channel: MediaItem;
  focused: boolean;
  corsProxyUrl: string;
  onFocus: () => void;
  onRemove: () => void;
}

const MultiviewTile: React.FC<TileProps> = ({ channel, focused, corsProxyUrl, onFocus, onRemove }) => {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = ref.current;
    if (!v || !channel.streamUrl) return;
    const url = corsProxyUrl ? withCorsProxy(channel.streamUrl, corsProxyUrl) : channel.streamUrl;
    let hls: Hls | null = null;
    if (/\.m3u8(\?|$)/i.test(channel.streamUrl) && Hls.isSupported()) {
      hls = new Hls({ lowLatencyMode: true });
      hls.loadSource(url);
      hls.attachMedia(v);
      hls.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => {}));
    } else {
      v.src = url;
      v.play().catch(() => {});
    }
    return () => hls?.destroy();
  }, [channel.streamUrl, corsProxyUrl]);

  useEffect(() => {
    if (ref.current) {
      ref.current.muted = !focused;
    }
  }, [focused]);

  return (
    <div className={`lm-mv-tile ${focused ? 'focused' : ''}`} onClick={onFocus}>
      <video ref={ref} style={{ width: '100%', height: '100%', objectFit: 'cover' }} autoPlay playsInline muted={!focused} />
      <div
        style={{
          position: 'absolute',
          top: 8,
          insetInline: 8,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          pointerEvents: 'none',
        }}
      >
        <span className="lm-badge" style={{ background: 'rgba(0,0,0,0.72)', color: '#fff' }}>
          {focused ? <Volume2 size={12} /> : <VolumeX size={12} />} {channel.title}
        </span>
        <button
          type="button"
          className="lm-icon-btn"
          style={{ width: 28, height: 28, pointerEvents: 'auto' }}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
};

interface MultiviewModalProps {
  channels: MediaItem[];
  corsProxyUrl: string;
  onClose: () => void;
}

export const MultiviewModal: React.FC<MultiviewModalProps> = ({ channels, corsProxyUrl, onClose }) => {
  const [selected, setSelected] = useState<MediaItem[]>(channels.slice(0, 2));
  const [focusedIdx, setFocusedIdx] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);

  const count = Math.max(1, Math.min(4, selected.length));

  return (
    <div className="lm-player-overlay">
      <div className="lm-row" style={{ padding: '12px 16px', justifyContent: 'space-between', background: '#0b0b0e' }}>
        <div className="lm-row">
          <strong>Multiview ({selected.length}/4)</strong>
          <span className="lm-small" style={{ color: 'rgba(255,255,255,0.65)' }}>
            Click a tile to switch audio
          </span>
        </div>
        <div className="lm-row">
          {selected.length < 4 && (
            <button type="button" className="lm-btn lm-btn-tonal lm-btn-sm" onClick={() => setPickerOpen(true)}>
              <Plus size={14} /> Add channel
            </button>
          )}
          <button type="button" className="lm-icon-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
      </div>

      <div className={`lm-multiview-grid lm-mv-${count}`}>
        {selected.map((ch, idx) => (
          <MultiviewTile
            key={`${ch.id}-${idx}`}
            channel={ch}
            focused={idx === focusedIdx}
            corsProxyUrl={corsProxyUrl}
            onFocus={() => setFocusedIdx(idx)}
            onRemove={() => setSelected((prev) => prev.filter((_, i) => i !== idx))}
          />
        ))}
      </div>

      {pickerOpen && (
        <div className="lm-modal-backdrop" onClick={() => setPickerOpen(false)}>
          <div className="lm-modal" style={{ maxWidth: 460, padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <div className="lm-row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
              <strong>Select live channel</strong>
              <button type="button" className="lm-icon-btn" onClick={() => setPickerOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="lm-col" style={{ maxHeight: 380, overflowY: 'auto' }}>
              {channels.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  className="lm-btn lm-btn-surface"
                  style={{ justifyContent: 'flex-start' }}
                  onClick={() => {
                    setSelected((prev) => (prev.length < 4 ? [...prev, ch] : prev));
                    setPickerOpen(false);
                  }}
                >
                  {ch.title}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

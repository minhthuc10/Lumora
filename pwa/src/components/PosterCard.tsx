import React from 'react';
import { Tv, Film, Clapperboard } from 'lucide-react';
import type { MediaItem } from '../types';

interface PosterCardProps {
  item: MediaItem;
  onSelect: (item: MediaItem) => void;
  showRank?: number;
}

export const PosterCard: React.FC<PosterCardProps> = ({ item, onSelect, showRank }) => {
  const FallbackIcon = item.kind === 'live' ? Tv : item.kind === 'series' ? Clapperboard : Film;

  return (
    <button
      type="button"
      className="lm-poster-card"
      onClick={() => onSelect(item)}
      aria-label={item.title}
    >
      <div className="lm-poster-frame">
        {item.poster ? (
          <img
            src={item.poster}
            alt={item.title}
            loading="lazy"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
              const next = e.currentTarget.nextElementSibling as HTMLElement | null;
              if (next) next.style.display = 'flex';
            }}
          />
        ) : null}
        <div
          className="lm-poster-fallback"
          style={{ display: item.poster ? 'none' : 'flex', gap: 8 }}
        >
          <FallbackIcon size={28} opacity={0.6} />
          <span>{item.title}</span>
        </div>

        {item.rating ? (
          <span className="lm-poster-rating">★ {item.rating.toFixed(1)}</span>
        ) : null}

        {item.kind === 'live' && (
          <span
            className="lm-badge lm-badge-live"
            style={{ position: 'absolute', top: 8, insetInlineStart: 8 }}
          >
            LIVE
          </span>
        )}

        {showRank ? <span className="lm-top10-num">{showRank}</span> : null}
      </div>

      <span className="lm-poster-title">{item.title}</span>
      <span className="lm-poster-sub">
        {[item.year, item.genres[0], item.sourceName].filter(Boolean).slice(0, 2).join(' · ') ||
          (item.kind === 'series' ? 'Series' : item.kind === 'live' ? 'Live TV' : 'Movie')}
      </span>
    </button>
  );
};

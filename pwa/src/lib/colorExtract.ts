import type { AppColourChoice, ThemeMode } from '../types';

/** Exact Lumora AppColour seeds from app/src/main/java/com/fahadali/lumora/ui/lumen/AppColour.kt */
export const APP_COLOUR_SEEDS: Record<AppColourChoice, string> = {
  watching: '#E3A257', // LUMORA_LIGHT_SEED warm lamp amber
  amber: '#FFA64A',
  red: '#EF5350',
  pink: '#F2689F',
  purple: '#AB6BFF',
  blue: '#4F9DFF',
  teal: '#26C6B4',
  green: '#62C96B',
};

const extractCache = new Map<string, string>();

/** Convert hex to HSL [0..360, 0..100, 0..100] */
export function hexToHsl(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h /= 6;
  }
  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

export function hslToHex(h: number, s: number, l: number): string {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lNorm - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Generate a readable onPrimary ink color for contrast */
export function getContrastInk(hex: string): string {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58 ? '#12100e' : '#f8f6f3';
}

/** Apply Material 3 Expressive dynamic tokens to document root */
export function applyLumoraTheme(
  accentHex: string,
  mode: ThemeMode,
  livingArt: boolean
): void {
  const root = document.documentElement;
  root.setAttribute('data-theme', mode);

  const [h, s] = hexToHsl(accentHex);
  const sat = Math.max(42, Math.min(88, s || 64));

  const isDark = mode !== 'light';
  const primary = isDark ? hslToHex(h, sat, 68) : hslToHex(h, Math.min(82, sat), 42);
  const primaryContainer = isDark ? hslToHex(h, Math.min(48, sat), 22) : hslToHex(h, Math.min(55, sat), 88);
  const onPrimaryContainer = isDark ? hslToHex(h, Math.min(72, sat), 88) : hslToHex(h, Math.min(60, sat), 18);
  const glow = livingArt
    ? `hsla(${h}, ${Math.min(76, sat)}%, ${isDark ? 55 : 62}%, ${isDark ? 0.24 : 0.16})`
    : `hsla(${h}, 0%, 50%, 0)`;

  const glowSecondary = livingArt
    ? `hsla(${(h + 38) % 360}, ${Math.min(68, sat)}%, ${isDark ? 48 : 58}%, ${isDark ? 0.14 : 0.08})`
    : `hsla(${h}, 0%, 50%, 0)`;

  root.style.setProperty('--lm-accent', primary);
  root.style.setProperty('--lm-accent-raw', accentHex);
  root.style.setProperty('--lm-on-accent', getContrastInk(primary));
  root.style.setProperty('--lm-accent-container', primaryContainer);
  root.style.setProperty('--lm-on-accent-container', onPrimaryContainer);
  root.style.setProperty('--lm-glow', glow);
  root.style.setProperty('--lm-glow-2', glowSecondary);

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute(
      'content',
      mode === 'pure-black' ? '#000000' : mode === 'light' ? '#f6f4f0' : '#0e0e11'
    );
  }
}

/** Extract dominant vibrant accent color from an image URL (with CORS fallback) */
export function extractDominantColor(url?: string, fallback = APP_COLOUR_SEEDS.watching): Promise<string> {
  if (!url) return Promise.resolve(fallback);
  if (extractCache.has(url)) return Promise.resolve(extractCache.get(url)!);

  // Known hosts without Access-Control-Allow-Origin headers: skip canvas fetch to avoid CORS console noise
  if (/metahub\.space/i.test(url)) {
    const curated = ['#E3A257', '#EF7A50', '#4F9DFF', '#26C6B4', '#F2689F', '#62C96B', '#FFA64A'];
    let hash = 0;
    for (let i = 0; i < url.length; i++) hash = (hash * 31 + url.charCodeAt(i)) | 0;
    const picked = curated[Math.abs(hash) % curated.length];
    extractCache.set(url, picked);
    return Promise.resolve(picked);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = setTimeout(() => resolve(fallback), 3000);
    img.onload = () => {
      clearTimeout(timeout);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(fallback);
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let bestHex = fallback;
        let bestScore = -1;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          if (a < 180) continue;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const l = (max + min) / 510;
          if (l < 0.14 || l > 0.86) continue;
          const sat = max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255));
          const score = sat * (1 - Math.abs(l - 0.5) * 1.4);
          if (score > bestScore) {
            bestScore = score;
            bestHex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
          }
        }
        extractCache.set(url, bestHex);
        resolve(bestHex);
      } catch {
        resolve(fallback);
      }
    };
    img.onerror = () => {
      clearTimeout(timeout);
      resolve(fallback);
    };
    img.src = url;
  });
}

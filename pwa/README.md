# Lumora PWA

Web / Progressive Web App clone of **Lumora** built with React, Vite, TypeScript, `hls.js`, `idb` (IndexedDB), and `vite-plugin-pwa`.

## Run locally

```bash
cd pwa
npm install
npm run dev
```

## Build production bundle

```bash
npm run build
npm run preview
```

Outputs `dist/` with `manifest.webmanifest`, `sw.js`, and precached offline assets.

## Features included

- **Living Art & Material 3 Expressive UI**: Dynamic accent color extraction from poster/backdrop art, breathing ambient backdrop, Dark / Light / Pure Black (OLED) themes, and all 8 Lumora App Colour presets.
- **Responsive Phone & Fold/Desktop shell**: Floating frosted bottom navigation bar on mobile, navigation rail on wider screens (`>= 820px`).
- **Home & Discovery**: Hero carousel, Mood filters, Continue Watching (with finish time estimate), Pick for Me, For You (local-only recommender), Top 10 Movies & Series.
- **IPTV**: M3U/M3U8 (URL or file upload), Xtream Codes (Live, Movies, Series & episodes), XMLTV TV guide (EPG), live groups, favourites, and **Multiview** (up to 4 simultaneous live streams).
- **Stremio**: Install addons by manifest URL, Stremio account sign-in/sync, parallel stream aggregation, Cinemeta catalog/meta auto-seeded, and Nuvio-format plugin repository manager.
- **Video Player**: HTML5 + `hls.js`, Skip Intro/Recap (IntroDB & AniSkip), Up Next countdown, Sleep Timer, PiP, playback speed, aspect ratios, remote Cast/AirPlay prompt, local `.srt`/`.vtt` subtitle upload & addon subtitles, live channel drawer, and keyboard shortcuts (`Space`, `←/→`, `M`, `F`, `Esc`).
- **Personalization & Offline**: 21 languages (20 Lumora languages + Vietnamese, RTL support for Arabic/Urdu), Profiles with SHA-256 PIN lock & parental controls, offline download cache queue, JSON backup/restore, and optional CORS proxy URL setting.

## Browser platform notes

Because PWAs run inside the browser sandbox (no native Android/NDK access):
- **BitTorrent / P2P (`libtorrent4j`)** streams show magnet copy / external handoff buttons (use a debrid service in your Stremio addon for instant in-browser playback).
- **CORS**: Some IPTV/Xtream/XMLTV servers block direct browser requests. Configure an optional CORS proxy URL in **Settings → Sources & accounts**.
- **Native DRM (Widevine) & FFmpeg audio**: Dependent on browser/OS codec support.
- **Android home-screen widget**: Replaced by PWA app shortcuts in `manifest.webmanifest`.

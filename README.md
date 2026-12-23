# Cutroom

Client-side multi-track browser video editor prototype. Import local video and audio, cut on a multi-track timeline, grade and title the picture, then export an H.264/AAC MP4 without a backend.

## Features

- Multi-track timeline with video, audio, and text tracks (add, mute, hide, lock, solo)
- Drag-and-drop media, clip move/trim, snapping, zoom, split, delete, undo/redo
- Playhead scrubbing with live canvas preview and transport controls
- Web Audio playback with per-clip, per-track, and master volume, mute/solo, and a master meter. The export uses the same volumes.
- Per-clip brightness, contrast, saturation, and color grade (exposure, temperature, tint, lift/gamma/gain, shadows/highlights, cinematic presets)
- Text overlays and clip transitions (crossfade, dip to black, slide, wipe)
- Client-side MP4 export at 480p / 720p / 1080p and 24 / 30 fps

## Run

```bash
npm install
npm run dev
```

Open the local Vite URL, then click **Load Sample** to generate short H.264/AAC clips in the browser.

## Test

```bash
npm test
npm run build
npx playwright test
```

The end-to-end tests need `ffmpeg` and `ffprobe` on the PATH. They build a separate `dist-e2e` bundle, which adds a small test API (`window.__CUTROOM__`). The production build does not contain it.

Export uses WebCodecs for H.264. When the browser cannot encode AAC (typical on Linux Chromium), a single-thread `ffmpeg.wasm` core muxes AAC audio so the download is a standard MP4. The core is served from `/ffmpeg` and does not need SharedArrayBuffer or COOP/COEP headers.

## Stack

React, TypeScript, Vite, Web Audio API, WebCodecs, `mp4-muxer`, and single-thread `ffmpeg.wasm`.

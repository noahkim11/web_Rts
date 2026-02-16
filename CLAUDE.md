# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Web-based 3D RTS game interface for replaying robotics data from a construction truck. The project draws architectural inspiration from **slowroads.io** — a procedural 3D driving game built entirely in the browser.

## Reference Architecture (slowroads.io)

The technology choices for this project are informed by slowroads.io's proven browser-based 3D stack:

- **Three.js** over WebGL — primary 3D rendering library (not Babylon.js or raw WebGL)
- **Custom minimal physics** — no heavy physics library; only what's needed for the replay context
- **Procedural terrain** via modified Perlin noise heightmaps with level-of-detail tiling
- **Instanced geometry** for repeated objects (vegetation, debris, site markers)
- **Custom shaders** for terrain mixing (ground materials blended in a single pass)
- **WebP textures** to minimize bundle size
- **Object pooling / treadmill pattern** — recycle geometry that scrolls out of view
- **Pre-allocated loop variables** — avoid GC pressure in the render loop (no `Array.map()`, `Object.keys()` in hot paths)
- **Proactive scheduling** — spread expensive generation work across frames to avoid FPS drops
- **Web Audio API** for procedural/synthesized sound (optional)
- **Alea PRNG** for seedable/replicable procedural generation

## Core Domain

This is a **replay viewer**, not a real-time simulation. The interface:
1. Ingests recorded robotics telemetry data (position, orientation, sensor readings) from a construction truck
2. Renders a 3D scene with terrain, the truck model, and relevant construction site context
3. Provides RTS-style camera controls (pan, zoom, rotate, top-down/perspective toggle)
4. Offers timeline scrubbing, playback speed control, and data overlays

## Key Architectural Decisions

- **Three.js** is the rendering foundation — all 3D code builds on it
- **RTS camera** means: detached camera (not first-person), orbital/top-down controls, selectable viewpoints
- **Data-driven replay** — the scene state at any frame is fully determined by the telemetry data, enabling random-access seeking
- **Chunk-based terrain** with LoD, following slowroads.io's tile approach for large construction sites
- **Adaptive quality settings** — support hardware from laptops to desktops (configurable draw distance, shadow quality, geometry detail)

## Build & Development

```bash
npm install          # Install dependencies
npm run dev          # Start Vite dev server (opens browser, HMR enabled)
npm run build        # Type-check + production build to dist/
npm run preview      # Preview production build locally
npm run lint         # Lint src/ with ESLint
npm run lint:fix     # Lint and auto-fix
npm run format       # Format src/ with Prettier
npx tsc --noEmit     # Type-check only (no output)
```

**Stack:** Vite 7 + TypeScript + Three.js. Path alias `@/` maps to `src/`.

## Project Structure

```
src/
  core/
    Engine.ts          — Main loop, integrates all systems, lifecycle
    RTSCamera.ts       — RTS camera (pan, zoom, rotate, top-down toggle)
    SceneSetup.ts      — Scene initialization (lighting, sky, fog)
  terrain/
    HeightmapGenerator.ts — Perlin noise FBM heightmap, seedable via Alea PRNG
    TerrainChunk.ts    — Single terrain tile with bilinear height lookup
    TerrainManager.ts  — Chunk loading/pooling around camera (treadmill pattern)
  replay/
    TelemetryData.ts   — Data format, parser, binary-search frame lookup, slerp interpolation
    PlaybackEngine.ts  — Play/pause/seek/speed, event system, frame interpolation
    SampleData.ts      — Generates 3 autonomy sessions with shared start path, then diverging
    PathTrace.ts       — 3D line trail behind truck (pre-allocated buffer, GC-free, per-session color)
    SessionManager.ts  — Multi-session orchestrator (each session = truck + telemetry + path trace)
  vehicles/
    Truck.ts           — Multi-mesh truck (body, cab, bed, wheels), applies telemetry frames
  utils/
    Noise.ts           — Alea PRNG + 2D Perlin noise with FBM
    ObjectPool.ts      — Generic object pool for chunk recycling
  ui/
    UIManager.ts       — Creates/manages all DOM overlays
    TimelineBar.ts     — Bottom scrub bar, play/pause, speed controls
    HUD.ts             — Top-left live telemetry readout (speed, position, heading)
    LayersPanel.ts     — Top-right toggles for data layers (path, grid, waypoints, sensors)
    SettingsPanel.ts   — Slide-out settings (quality presets, view distance, shadows)
    SessionPanel.ts    — Autonomy session selector (toggle 1/2/3, play simultaneously, live speed)
    styles.css         — All UI styling (dark theme, glassmorphism panels)
  main.ts              — Entry point
```

### Controls
**Camera:**
- **WASD / Arrow keys** — Pan
- **Right mouse drag** — Orbit/rotate
- **Middle mouse drag** — Pan
- **Scroll wheel** — Zoom in/out
- **Q / E** — Rotate left/right
- **T** — Toggle top-down view

**Playback:**
- **Space** — Play/pause
- **[ / ]** — Decrease/increase playback speed (1.5x steps)
- **Home / End** — Jump to start/end

### Multi-Session Architecture
- **SessionManager** orchestrates multiple autonomy sessions sharing one global playback clock
- Each session has: `TelemetryData` + `Truck` (color-coded) + `PathTrace` (color-coded)
- Sessions can be individually toggled on/off; all enabled sessions animate simultaneously
- 3 sample sessions share an initial approach path (~10s) then diverge:
  - Session 1 (gold) — wide right loop
  - Session 2 (green) — sweeping S-curve
  - Session 3 (blue) — figure-8

### Telemetry Data Format
JSON with `metadata` and `frames[]` arrays. Each frame: `{ t, pos: [x,y,z], rot: [x,y,z,w], speed, steer, sensors? }`. See `TelemetryData.ts` for the full interface. Binary search + slerp interpolation enables smooth random-access seeking.

### Performance Rules (from slowroads.io)
- No `Array.map()`, `Object.keys()`, `Array.filter()` in the render loop — these allocate
- Pre-allocate reusable `THREE.Vector3` / `THREE.Spherical` etc. as class fields
- Use object pooling for any geometry that enters/leaves the scene
- Profile with Chrome DevTools before and after optimization

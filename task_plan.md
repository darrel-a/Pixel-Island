# Task Plan: Pixel Island — Release-Ready Polish & Audit

## Goal
Audit the current Pixel Island codebase and upgrade it into a polished, release-ready 32-bit GBA build while preserving all existing CC0 Majadroid/animal assets, save schemas, Capacitor Android/iOS setup, and core mechanics.

## Phases
- [x] **Phase 0: Deep Repository Scan & Audit** — Mapped all source modules, sprite atlases, audio, CSS, save schemas, and tests; documented findings in `findings.md`.
- [x] **Phase 1: Codebase Stability & Save Recovery**
  - Added backward-compatible legacy save migrators in `src/core/storage.ts` (`tokens` → `coins`, missing `islandSeed`/`chestProgress`/`chestsOpened`, stale `defaultDifficulty`) wired into primary and backup recovery paths.
  - Added `pagehide` flush hook in `src/app.ts`; stripped stale `defaultDifficulty` from `src/data/tasks.json`.
  - Fixed first-gesture Web Audio unlock in `src/audio/sfx.ts` so first tap schedules sound cleanly after `ctx.resume()`.
  - Added dedicated 16×16 pixelated icons (`food_biscuit`, `food_honey`, `icon_chest_open`, `icon_sound_on`, `icon_sound_off`) in `scripts/build_assets.py` & `src/data/shop.json`.
- [x] **Phase 2: 32-Bit GBA Visual & Audio Polish**
  - Added outlined floating pixel text popups (`+5g`, `+28 ♥`, `CHEST +Xg!`) and subtle 1px critter idle breathing bounce in `src/core/worldRenderer.ts`.
  - Added GBA bevelled highlights, snappy `:active` button depress states, shaking `.chest-ready` animation, and smooth drawer transitions in `src/styles/firered.css` (all honoring `reducedMotion`).
  - Added `chest` fanfare and `pop` chiptune SFX in `src/audio/sfx.ts` plus working HUD quick-mute toggle in `src/app.ts`.
- [x] **Phase 3: Core Loop, Reward Chests & Critter Inspect/Naming**
  - Added backward-compatible 3-task Reward Chest loop (`CHEST_TASK_TARGET = 3`, `rollChestReward()` in `src/systems/economy.ts`) with HUD progress (`0/3` → shaking `OPEN!`), burst particles, fanfare, bonus coins, and stored treat.
  - Added hibernation failsafe recovery banner, inline custom critter naming, and zero-dependency client-side `24×24` Photo-to-Pixel avatar downscaler (`src/core/pixelPhoto.ts`) inside `src/ui/CareDrawer.ts` with MIME/5MB validation.
- [x] **Phase 4: Performance & Android/Desktop Polish**
  - Cached deterministic 11×11 island masks per `(seed, biome)` in `src/core/worldRenderer.ts` to eliminate 60Hz array allocations.
  - Skipped redundant `localStorage` writes on unchanged 30s ticks; centered wide desktop frame (`max-width: 1040px`) while keeping `100dvh` Android portrait & `>= 48px` tap targets.
- [x] **Phase 5: Full Verification & Walkthrough**
  - Ran `npm run build:assets`, `npm run build`, `npx cap sync`, `npm test` (9/9 files, 24/24 tests), `npm run test:e2e` (2/2 Playwright tests, 0 console errors), and `npm run audit:deps` (0 vulnerabilities).
  - Visually inspected all portrait screenshots (`home`, `tasks`, `worldmap`, `shop`, `storage`, `settings`) and updated `walkthrough.md`.

## Decisions
- Preserved `GameProgressSchema` backward compatibility using `.default(0)` for `chestProgress` & `chestsOpened`, optional bounded `avatarDataUrl`, and legacy `tokens` → `coins` auto-migration.
- Kept zero new runtime dependencies (pure Canvas 2D + Web Audio API + CSS micro-animations).
- Kept `PrivateTasks` strictly device-local; custom photos are quantized locally to `24×24` PNG data URLs and never uploaded.

## Errors Encountered
| Error | Attempt | Resolution |
| :--- | :--- | :--- |
| PowerShell `\|` inside double-quoted `python -c` audit script | 1 | Used direct `view_file` inspection across all source and atlas files. |
| TS2554 `body.appendChild` called with 2 args in `CareDrawer.ts` | 1 | Switched to `body.append(...)`. |
| Playwright 30s timeout when running 2 Chromium workers in parallel on Windows | 1 | Verified sequential run passed cleanly (0 app errors), then set `workers: 1` and `timeout: 60_000` in `playwright.config.ts` and cached `buildIslandMask` in `worldRenderer.ts`. |

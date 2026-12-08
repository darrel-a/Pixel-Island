# Findings: Pixel Island Codebase Audit

## 1. Architecture & Assets Inventory
- **Stack:** TypeScript 5.9 + Vite 8 + HTML5 Canvas 2D + Zod 4 + Capacitor 8 (`android/` & `ios/`) + Supabase Free Tier + WebAuthn Passkeys.
- **Atlases:** Compiled via zero-dependency `scripts/build_assets.py` into `public/assets/atlas_pets.png` (11 species × idle/walk/sleep) and `public/assets/atlas_world.png` (16×16 tiles sliced from CC0 `Tiny-Islands-by-Majadroid/tilemap.png` + custom icons & wind-swaying grass).
- **Storage:** Dual-slot primary + `_backup` atomic saves partitioned into `GameProgress` (`island_pets_progress_v1`) and local-only `PrivateTasks` (`island_pets_private_tasks_v1`), sanitized via `sanitizeJsonValue()`.

## 2. Concrete Bugs & Gaps Identified

### Stability & Persistence
1. **No legacy save migration (`src/core/storage.ts:L107-136`):** Saves from earlier schema versions (`tokens: { small, medium, big }` or missing `islandSeed`, or `customTasks[].defaultDifficulty`) fail strict Zod parse and reset to defaults instead of migrating coins/tasks forward.
2. **Missing `pagehide` persistence (`src/app.ts:L949-973`):** Only `visibilitychange` persists `lastTickAt` on backgrounding; Android WebView and iOS Safari rely on `pagehide` during quick app kills/reloads.
3. **Silent first-click SFX (`src/audio/sfx.ts:L38-45`):** First interaction calls `void this.ctx.resume()` asynchronously, then immediately returns because `ctx.state !== 'running'`, dropping the very first tap sound.
4. **Placeholder shop food icons (`src/data/shop.json:L18,29`):** `Warm Biscuit` uses `token_medium` (seashell) and `Honey Cake` uses `token_big` (star gem) instead of actual food sprites.
5. **Stale `defaultDifficulty` field (`src/data/tasks.json`):** Unused property remains on all 13 starter tasks.

### Visual, Audio & Core Loop Polish
6. **No Reward Chest milestone loop:** Completing tasks awards coins directly, but there is no progress meter toward a collectible Reward Chest with shake/open burst animation + `chest` chiptune fanfare.
7. **No floating canvas text popups or idle critter breathing bounce (`src/core/worldRenderer.ts`):** Rewards spawn static icon particles only—adding crisp outlined floating text (`+5g`, `+28 ♥`, `CHEST!`) and gentle critter bounce elevates 32-bit GBA feel immediately.
8. **No critter renaming / inspection or photo-to-pixel preview (`src/ui/CareDrawer.ts`):** Players cannot rename critters or preview a downscaled pixelated portrait badge.
9. **Drawer reveal & GBA bevel micro-animations (`src/styles/firered.css`):** Drawers appear abruptly; adding a crisp 140ms slide-up transition, bevelled GBA highlights, and chest shake keyframes (disabled under `reducedMotion`) improves tactile feel.
10. **Quick Mute Toggle accessibility:** Sound toggle currently lives inside Settings; adding a compact pixel audio toggle or ensuring instant mute feedback makes testing/muting effortless.

### Performance & Layout
11. **Redundant 30s writes in `Gentle Mode` (`src/app.ts:L986-1001`):** `startLoop()` serializes & writes both localStorage slots every 30s even when pet values are unchanged.
12. **Desktop centering (`src/styles/firered.css:L471-491`):** On very wide desktop monitors (`> 1100px`), `.app-shell` stretches across the entire width instead of centering cleanly in a balanced frame.

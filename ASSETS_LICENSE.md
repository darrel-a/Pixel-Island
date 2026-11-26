# Asset Licensing & Provenance

| Asset | Source | License | Commercial Use | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `pixel_animals_pack/` (24×24 sprites) | Provided in workspace (`README.txt`) | **CC0** | Allowed, no credit required | Used directly in `public/assets/atlas_pets.png` (`bunny`, `fox`, `frog`, `duck`, `pig`, `cat`, `penguin`, `turtle`, `bat`, `chicken`) |
| `pixel_animals_v2/` (48×48 sprites) | Provided in workspace (`README.txt`) | **CC0** | Allowed, no credit required | Source archive for future normalized packs |
| `pixel_animals_v3/` (64×64 sprites) | Provided in workspace (`README.txt`) | **CC0** | Allowed, no credit required | Source archive for future normalized packs |
| `pixel_birds_v4/` (96×96 sprites) | Provided in workspace (`README.txt`) | **CC0** | Allowed, no credit required | Source archive for future normalized packs |
| `sprite sheets/Tiny-Islands-by-Majadroid/` (`tilemap.png`) | Maik Hoffmann ([majadroid.itch.io](https://majadroid.itch.io/)) | **CC0** | Allowed, attribution appreciated | Compiled directly into `public/assets/atlas_world.png` (ocean, waves, coastlines, pine groves, rocks, ships, gold coin, map frame) |
| `camel` sprite, `sleep` frames, UI icons & wind grass | Generated via `scripts/build_assets.py` | **Project-owned / CC0** | Allowed | Original procedural pixel overlays & UI icons aligned with Majadroid & `pixel_animals_pack` |
| `Press Start 2P` pixel font | `@fontsource/press-start-2p` | **SIL Open Font License 1.1** | Allowed | Bundled locally in `dist/` for 100% offline use |
| Chiptune SFX | Synthesized via Web Audio API (`src/audio/sfx.ts`) | **Project-owned** | Allowed | Zero external audio dependencies |

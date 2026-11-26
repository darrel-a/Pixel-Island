# Island Pets

A calm, local-first pixel habit tracker and virtual pet island built with **TypeScript**, **HTML5 Canvas 2D**, and **Capacitor** (Android & iOS), featuring authentic CC0 `Tiny-Islands-by-Majadroid` terrain, random organic islands with sandy beach perimeters, animated wind-swaying grass, and zero-guilt daily habits.

---

## Features

- **100% Nature-Only Random Islands:** Every save generates a unique organic island silhouette wrapped in a golden sand beach perimeter, Majadroid cliffs & sea foam, pine groves, mountain rocks, bushes, wildflowers, drifting sailboats, and grass swaying in the wind.
- **Zero-Guilt Habits & Single Currency:** Complete any task to earn a random **2–6 coins** (`+1` bonus when **Struggling Today** is enabled). No broken streaks, no timers in **Gentle Mode**.
- **Privacy First:** Custom tasks stay strictly on your device (`localStorage`) and are never uploaded to cloud backups.
- **Pixelated Controls:**
  - **Tasks:** Quick `+ Add` button right beside the header for private custom tasks.
  - **Storage (Chest):** Tap directly on any collected food or toy to feed/play with your companion.
  - **Shop:** Spend coins on food, toys, nature decor, 4 unlockable habitats, and 11 pixel companions.
  - **Settings (Gear):** Gentle Mode, Sound, High-Legibility Font, Reduced Motion, Colour-Blind Safe Palette, Sky Time Tint, and 13+ gated Account Backup.
- **\$0 Auth & Cloud Backup:**
  - **4-Card Sliding Intro** ending with **WebAuthn Passkey** sign-in (Windows Hello, Face ID, Android Biometrics), **Google**, **Email 6-digit OTP**, or **Play Offline**.
  - Free-tier Supabase Postgres backup with Row-Level Security, optimistic locking, and in-app account deletion.

---

## Quick Start (30 Seconds)

**Prerequisites:** Node.js `20+` (and Python `3.10+` only if rebuilding sprite atlases).

```bash
# 1. Install dependencies
npm install

# 2. Start local dev server (works 100% offline immediately)
npm run dev
```

Open **[http://127.0.0.1:5173](http://127.0.0.1:5173)** in your browser.  
*(Tip: Press `F12` → `Ctrl+Shift+M` in Chrome/Edge to preview the mobile portrait layout at `390×844`.)*

---

## Available Scripts

| Command | What it does |
| :--- | :--- |
| `npm run dev` | Starts local Vite server on `http://127.0.0.1:5173` |
| `npm run build` | Strict TypeScript check (`tsc --noEmit`) + production bundle (`dist/`) |
| `npm run build:assets` | Recompiles `public/assets/atlas_pets.png` & `atlas_world.png` from raw sprite sheets |
| `npm test` | Runs Vitest unit tests (economy, pet needs, storage, auth, passkey, cloud sync, XSS safety) |
| `npm run test:e2e` | Runs Playwright portrait & landscape E2E tests |
| `npm run audit:deps` | Checks npm dependencies for moderate+ vulnerabilities |
| `npm run cap:sync` | Builds `dist/` and syncs assets + plugins to `android/` and `ios/` |
| `npm run cap:android` | Opens `android/` in Android Studio |
| `npm run cap:ios` | Opens `ios/` in Xcode (requires macOS) |

---

## Optional: Enable Live Google / Email Cloud Sync (\$0 Setup)

The app works **100% offline** with zero configuration. To enable live cross-device cloud backup on Supabase's free tier:

1. Create a free project at [supabase.com](https://supabase.com) (no credit card required).
2. In the Supabase SQL Editor, run [`supabase/migrations/001_init.sql`](supabase/migrations/001_init.sql).
3. Enable **Email** and **Google** providers in **Authentication → Providers** (create free OAuth Client IDs in Google Cloud Console).
4. Copy `.env.example` to `.env` and fill in your keys:
   ```bash
   cp .env.example .env
   ```
   ```env
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   VITE_GOOGLE_WEB_CLIENT_ID=your-google-web-client-id
   VITE_GOOGLE_IOS_CLIENT_ID=your-google-ios-client-id
   ```
5. Rebuild and sync mobile projects:
   ```bash
   npm run cap:sync
   ```

---

## Building for Android & iOS

### Android (Windows / macOS / Linux — \$0)
1. Install [Android Studio](https://developer.android.com/studio) (includes JDK & Android SDK).
2. Run `npm run cap:sync` then `npm run cap:android`.
3. Click **Run ▶** to test on an emulator/phone, or **Build → Generate Signed APK/AAB**.

### iOS (macOS + Xcode)
1. Run `npm run cap:sync` then `npm run cap:ios`.
2. Select your simulator or device in Xcode and click **Run ▶**.

---

## Project Structure

```text
├── public/                 # Compiled sprite atlases, PWA manifest & favicon
├── scripts/build_assets.py # Zero-dependency Python sprite & tileset compiler
├── sprite sheets/          # Source CC0 Tiny-Islands-by-Majadroid & animal packs
├── src/
│   ├── audio/              # Offline Web Audio API chiptune SFX
│   ├── core/               # Canvas renderer, storage, Zod schema, auth, passkey, cloudSync
│   ├── data/               # Biomes, species, tasks & shop JSON catalogs
│   ├── styles/             # FireRed / Majadroid responsive portrait-first CSS
│   ├── systems/            # Single-currency economy, pet needs & task helpers
│   └── ui/                 # XSS-safe DOM builders (Onboarding, Tasks, Storage, Shop, Settings)
├── supabase/migrations/    # Postgres RLS table + optimistic-lock & account-delete RPCs
├── tests/                  # Vitest unit tests & Playwright E2E suite
├── android/                # Hardened Capacitor Android project (allowBackup=false)
└── ios/                    # Capacitor iOS Xcode project
```

---

## Security & Asset Licenses

- Security architecture & privacy guardrails: [`docs/security-architecture.md`](docs/security-architecture.md)
- CC0 & open-source asset provenance: [`ASSETS_LICENSE.md`](ASSETS_LICENSE.md)

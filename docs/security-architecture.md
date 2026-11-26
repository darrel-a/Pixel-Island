# Island Pets — Security, Privacy & Cloud Architecture Spec (Phase 1.2+)

This document defines mandatory security and privacy guardrails derived from the PRD and OWASP Top 10:2025 before any Supabase, Capacitor, or social code is implemented.

## 1. Local-First Data Classification & Minimisation (PRD §10)

Data is strictly partitioned into two separate storage namespaces:

| Store | Keys | Contents | Cloud Eligibility |
| :--- | :--- | :--- | :--- |
| **`GameProgress`** | `island_pets_progress_v1` | Tokens (`small`/`medium`/`big`), never-resetting streak count + `lastActiveDay`, pets (`species`, `name`, `hunger`, `energy`, `mood`, `state`), `unlockedBiomes`, `collection`, `inventory`, `decorations`, `settings` | Eligible for opt-in cloud backup (Phase 1.2) |
| **`PrivateTasks`** | `island_pets_private_tasks_v1` | Player-authored `customTasks` and `"Struggling Today"` toggle metadata | **Device-local by default.** Never included in `island_snapshots` or cloud backups unless explicitly opted in and client-side encrypted |

### Client-Side JSON Hardening
- All JSON reads pass through `sanitizeJsonValue()` (deleting `__proto__`, `constructor`, `prototype` keys recursively) before strict `zod` schema parsing.
- Dual-slot atomic saves (`primary` + `_backup`) recover automatically from truncated or tampered storage without crashing on startup.
- All DOM rendering bans `innerHTML` / `insertAdjacentHTML`; user text and snapshot labels are assigned strictly via `textContent`.

## 2. Age Gate (`13+` Option — PRD §6.1 & §13)

- Local settings track `ageGateConfirmed13Plus` before enabling future social sign-in, friend codes, or public island Explore features.
- Under-13 or unconfirmed players retain full offline gameplay (`World`, `Habitat`, `Tasks`, `Shop`, `Dex`) with social/cloud endpoints disabled.

## 3. Android Capacitor Hardening (Phase 1.2)

- Set `android:allowBackup="false"` and `android:fullBackupContent="false"` in `AndroidManifest.xml` so private task text is not silently synced to OS cloud backups without user consent.
- Enforce **PKCE + verified HTTPS Android App Links** (`assetlinks.json`) for magic-link login; never pass session tokens via custom URL schemes (`islandpets://`) vulnerable to intent hijacking.
- Keep strict Content Security Policy (`default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'`) in `index.html`.

## 4. Supabase RLS, Save Integrity & Social Abuse Controls (Phase 1.2)

- **Optimistic-Lock Cloud Save RPC:** Writes execute only through a Postgres `SECURITY DEFINER` function verifying:
  1. `auth.uid() = owner_id`
  2. `expected_version = current_version` (atomic `UPDATE ... WHERE version = expected_version` preventing multi-device TOCTOU races)
  3. Payload byte size `<= 200 KB`, bounded arrays, finite non-negative numbers, and strict exclusion of `customTasks` unless encrypted opt-in is enabled.
- **Snapshot Allow-List (`src/core/snapshot.ts`):** Client builds snapshots from an explicit allow-list (`displayName`, `unlockedBiomes`, `pets` species/name/state, `decorations`) and Postgres `CHECK` constraints verify no forbidden fields (`customTasks`, `tokens`, `streak`, `mood`) exist.
- **Friend Code Enumeration & Rate Limiting:** Friend code lookup RPC enforces per-user and per-IP rate limits + exponential backoff; codes use unambiguous base-32 characters.
- **Anonymous Public Cheers/Gifts:** Host-facing views/RPCs never project `sender_id` and quantize/jitter timestamps (e.g., 15-minute buckets) to prevent timing correlation.
- **Brigading-Resistant Reporting:** Auto-hiding an island after 3 distinct reports requires weighted trust (e.g., distinct verified accounts older than 48h) to prevent throwaway-account griefing.

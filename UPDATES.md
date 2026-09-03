# UPDATES

Single source of truth for project status. Read this first. Keep it current, prune resolved/stale entries rather than piling on. See `CLAUDE.md` for the maintenance rule.

## Android track (2026-08-29) — new EAS project, separate from iOS

Branch `release-1.0.4-android` has a large uncommitted migration to a **new, separate EAS project**: `@wzubedi/bixi` (id `fee04748-6dad-49aa-9fe1-00ae33d2a9a1`), distinct from the old iOS project (`waleedzubedi24`/`09adf238-...`) that the "Hard rule" below was originally written about. `mobile/eas.json` build profiles still reference the OLD project id in `EXPO_PUBLIC_EAS_PROJECT_ID` env vars — uncommitted mismatch, not yet cleaned up. `mobile/app.json` (uncommitted) is at version 1.0.5, `google-services.json` + Android billing permission added. This new project currently has only a `production` channel (no `preview` channel exists yet) and its Android production track was confirmed **live to real users** (2026-08-29).

**Bug found + fixed (2026-08-29): sad idle video bleeding through on Android.** `BixiHero.tsx` hard-codes `happy=true` (mood bands disabled per Waleed after an earlier "sad Bixi on load" complaint), but users still visually saw the sad idle clip. Root cause: all three idle `VideoView`s (happy/sad/dormant) were kept mounted and toggled via `opacity`, but `expo-video`'s Android `VideoView` defaults to `surfaceType: 'surfaceView'`, a hardware overlay that ignores RN's opacity/z-order — so the paused `sadBase` layer (frozen at frame 0) visibly punched through the playing happy layer despite `opacity: 0`. **Fix**: only mount the active idle layer's `VideoView` (conditional render instead of opacity toggle) — shipped as OTA `0be42bfe-2350-49a2-b3af-ac41443f0ff2`, runtime 1.0.5, `production`/Android.

Debug overlay used to diagnose this has been removed and shipped (OTA `384dea43-cdc8-47fc-bcb5-9dba3cfea949`). Resolved.

## Current status (2026-08-27)

**Bixi** (`world.bixi.app`), on branch `release-1.0.4`, app.json version **1.0.5** (staged for next TestFlight build; nothing submitted yet).

**Live App Store version**: 1.0.4, ~1999 users. Currently pinned to embedded JS (rollback OTA `2e077a0f-5e94-4957-a021-68992b97c9cf` published 2026-08-26, live). Do not touch.

**Hard rule**: no OTA to runtime 1.0.4. All future updates ship to `preview` channel (TestFlight 1.0.5 only). This was the fire on 2026-08-26 — a prior backport to 1.0.4 shipped BlurView code that the 1.0.4 binary couldn't render (expo-blur mismatch), showing 1999 users a giant red "Unimplemented component" bar. Rolled back same day. Never again.

## Today's monetization plan (locked 2026-08-27)

Decided in-session with Waleed. This replaces the earlier Day-15 / Day-40 free-unlock roadmap.

- **Accessories page reverted to V1** (hero + card list). V2 layout scrapped; `AccessoriesV2` code kept in file until follow-up cleanup.
- **Growth Bixi is the final free skin.** Move unlock Day-15 → **Day-20 streak**. Grandfather all existing owners. **Server change deferred** until the next 1.0.5 App Store binary ships (avoid client/server mismatch on live 1.0.4).
- **Radiant Bixi** = new paid skin (1200 coins). Added as gated "coming soon" placeholder card. Clips + native binary bundling pending Waleed.
- **Heart-glasses on Growth** = accessory placeholder, sits as the existing Glasses card at 300 coins, "coming soon" until clips arrive.
- **Mega coin pack** = 3000 coins ($19.99 target). Added to `COIN_PACKS` (`iap.ts`) + `coin_products` table (active=false pending App Store Connect setup). UI reads dynamically, will appear as soon as active.
- **Doodling feature** (2026-08-27, redesigned): now a **local-only home-page overlay**, not a modal-based send flow. Unlock CTA still 20 coins → `useBixi.doodleUnlocked`. Once unlocked, a small "Doodle" pill appears under the GlowNote card; tapping opens `HomeDoodleOverlay` (`src/ui/HomeDoodleOverlay.tsx`) — a full-screen SVG that captures Gesture.Pan while Bixi + care buttons keep playing beneath. Strokes persist locally via `useBixi.homeDoodle` (zustand + AsyncStorage), rendering read-only over the home page when the mode is off (pointerEvents='none'). Overlay ships with X (exit), Clear (wipe), and a compact color/width palette. Server-side send RPCs (`unlock_doodle`, `send_doodle`, `fetch_pending_doodles`, `mark_doodle_seen`) still exist in `api.ts` but are **not wired** — send-to-coparent deferred. Old modal-based doodle tab in GlowNote fully removed; `src/ui/DoodleCanvas.tsx` deleted.
- **New gift types** (teddy, cake, chocolate, seasonal, etc.) — pending Waleed providing MP4 clips.

## In progress / uncommitted this session

- `mobile/src/game/types.ts` — added `'radiant'` to `SkinKey`
- `mobile/src/game/sync.ts` — `KNOWN_SKINS` now includes `'radiant'`
- `mobile/src/app/(tabs)/accessories.tsx` — removed V2 gate (V1 is only path), added Radiant placeholder card
- `mobile/src/lib/iap.ts` — added `world.bixi.coins.3000` to `COIN_PACKS`
- `mobile/src/lib/api.ts` — appended doodle API wrappers
- `mobile/src/ui/BlurShim.tsx` — added 2026-08-26 hotfix; keep until next native binary rebuilds expo-blur correctly
- `mobile/src/ui/DoodleCanvas.tsx` + edits to `GlowNote.tsx` — being written by delegated subagent

## Ship state (OTA)

- **runtime 1.0.4**, channel `production` → **rollback-to-embedded**. Frozen. Do not overwrite.
- **runtime 1.0.5**, channel `production` → `fbd36a25-…` (2026-08-26, BlurView shim). Dormant — no 1.0.5 App Store binary exists.
- **runtime 1.0.5**, channel `preview` → `86183039-…` (2026-08-26, new videos + Accessories V2 + shim). Ready for TestFlight.
- **Not shipped**: today's V1 revert + Radiant + doodle work. Waiting on doodle client UI to finish before pushing preview OTA.

## Before next App Store build (1.0.5 submission)

- Fire the Day-15 → Day-20 Growth unlock server-side change once binary is submitted (kept in sync with client copy).
- Bundle Radiant clips (when supplied) into the native binary.
- Bundle Glasses / heart-glasses clips (from `mobile/assets/bixi/glasses/`) into the native binary + wire BixiHero + GiftDelivery to pick glasses videos when `equippedSkin === 'glasses'`.
- Home screen widget (iOS) — native SwiftUI widget via `expo-apple-targets`. Deferred to next binary.
- Baby `hug.mp4` (receive/end) + `flower.mp4` (receive/end) still missing from the 2026-08-26 clip bundle drop; old files still in place. If replacements exist somewhere, swap them.

## Before submitting to App Review (subscription-metadata checklist)

Both prior rejections (v1.0.3 review cycle) were **Guideline 3.1.2(c)** — subscription metadata missing on the App Store listing. Not a code bug either time. Full history + reply template in memory: `apple-rejection-history.md`. Verify all of these before hitting Submit:

- **App Description** contains: `Bixi Membership`, `1 month`, all 3 prices (`$1.99` / `$4.99` / `$9.99`), and BOTH links (`bixi.world/terms`, `bixi.world/privacy`).
- **App Store Connect → App Information → General**: Privacy Policy URL = `https://bixi.world/privacy`, License Agreement = **Custom EULA** `https://bixi.world/terms` applied to **all 175 countries**.
- **In-app paywall** (`Get Bixi coins` sheet): auto-renew disclosure + Terms + Privacy still pinned at the bottom.
- If a new subscription (e.g. the `3000` mega-pack, when it becomes a sub) or a new price tier is added, repeat all of the above for it — new SKUs re-trigger 3.1.2(c) if not listed in the Description.

## Open blockers (external, pending Waleed)

- **App Store Connect**: create `world.bixi.coins.3000` IAP product (mega-pack) + submit for review; then flip `coin_products.active=true`.
- **Play Console**: IAP products not created; RevenueCat Google Play API key not added; EAS Submit key for Android not configured.
- **Radiant Bixi clips**: awaiting Waleed to provide (idle + 9 care actions + flower give/accept + hug give). Same shape as Growth/Glasses bundles.
- **Heart-glasses (Growth accessory) clips**: awaiting Waleed.
- **New gift clips**: awaiting Waleed for the expanded gift catalog (teddy, cake, chocolate, etc.).

## Deferred / re-add later

- Care-swap 24h rate limit: intentionally OFF. `request_or_edit_swap` has no already-swapped-today guard. If re-enabling, add copy back too.
- Per-action mood model: reverted 2026-08-24. Migration `0047_per_action_mood.sql` kept as reference only (superseded by revert migration). Dead client exports still in `engine.ts` — safe to prune.
- Care-ready push nudge: built + pulled to avoid annoying users. DB pieces in place (`pair_members.last_care_ready_nudge_at`, `care_ready_targets()` RPC — migration 0048). To re-enable: add CARE_READY copy + `care_ready_targets` call in `supabase/functions/notify/index.ts` and redeploy.

## Key rules

- **Build cadence**: only 2 iOS builds — dev client (live-reload) + production (TestFlight/App Store review). Iterate via OTA, never spin exploratory builds.
- **OTA**: default `--channel preview`. NEVER target runtime 1.0.4. If app.json says 1.0.4, STOP and confirm.
- **Commits**: authored by WaleedZubedi, no Claude co-author trailer (Vercel deploy gate depends on this).
- **Copy**: no em-dashes in user-facing text.
- **Expo SDK 54**: read exact docs at https://docs.expo.dev/versions/v57.0.0/ before writing Expo code (per `mobile/AGENTS.md`).

## Infra / accounts

- Supabase org: `sprout pet app`, project `bixipet-db` (`mvyktmxkhwigrrftsbpn`)
- RevenueCat: coin packs 100/300/700 live; 3000 pending; monthly tiers 200/400/1200 live
- MCP servers in `.mcp.json` (Supabase, RevenueCat) — need OAuth via `/mcp` in an interactive session for full control

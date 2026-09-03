# Project rules

## UPDATES.md is mandatory

This project keeps a single top-level `UPDATES.md` as the persistent handoff doc between sessions.

**Every Claude Code session must:**
1. Read `UPDATES.md` first, before starting work — it's the fastest way to know where things stand without the user re-explaining.
2. Update it as you go (not just at the end) whenever you: find a bug/issue not yet fixed, fix something, hit a key decision or gotcha, or learn of a pending external step (App Store/Play Console config, dashboard setup, etc.).
3. Keep it CURRENT, not historical. Prune/collapse resolved or stale entries instead of letting the file grow forever — it should always answer "where do things stand today," not "everything that ever happened."

Keep entries terse and dated (YYYY-MM-DD). This file is the primary onboarding doc for a fresh session — treat it that way.

## `3d-bixi` branch is LOCAL-ONLY — a major revamp, never shipped

The `3d-bixi` branch holds a major 3D Bixi revamp. Everything on it is **local-only, dev-only work**. It must **never** be:
- Merged into `main` or any `release-*` branch
- Submitted to the Apple App Store (TestFlight or production)
- Submitted to Google Play / Android release tracks
- Included in any EAS build (dev, preview, or production) intended for distribution
- **Published via EAS Update / OTA to ANY channel that the live app could receive** — no `eas update`, no publishing to `production` or `preview` channels, nothing that could reach the 1999 live users on runtime 1.0.4. This is stricter than the general [[no-ota-to-live-104]] rule: not "default to preview channel," but *no OTA push of any kind* while working here.

Treat any request to build, submit, publish, or run `eas update` from this branch as out of scope — flag it to the user instead of proceeding. Verify/iterate locally only (simulator, dev client already installed, `expo start`, etc.).

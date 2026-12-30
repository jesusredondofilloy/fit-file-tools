# Plan: merge `.fit` files in the browser

Status: proposed, not started (2026-12-31)

## Why

The Hetzner VM that ran the backend has been decommissioned, so the app currently has no working merge. The backend's only job in the app is the merge in `backend/merger/fit_merger.py`; the frontend never calls `/api/parse`.

Garmin's official JavaScript SDK (`@garmin/fitsdk`) can both read and write `.fit` files, so the merge can run inside the PWA. That means no server to maintain, offline use, and files that never leave the phone.

## Alternatives considered

- **Native APK**: needs the same rewrite, plus signing and manual updates. The PWA can be wrapped later if an APK is still wanted.
- **Hosting the Python backend elsewhere**: least code change, but keeps a server to maintain and uploads to it.

## What has been checked

Tried with `@garmin/fitsdk` 21.225.0 in Node on two real cycling activities:

- Both decode without errors, in 30 ms or less.
- Every message re-encodes except one `training_settings` message per file.
- Not tested yet: a full merge in JavaScript, or running it on Android.

## Bug to fix in the rewrite

The current Python merge keeps only the first file's `session` and `activity` messages. The merged file has all the track points, but its total distance and elapsed time cover only the first activity. Record distances are also not offset, so they restart at the second file.

## Steps

1. **Merge in TypeScript**
   - [ ] Add `@garmin/fitsdk` and write the merge as a standalone module in `frontend/src/`
   - [ ] Order the files by start time, whatever order they were picked in
   - [ ] Continue record distance from one file to the next
   - [ ] Recalculate the `session` and `activity` summaries across all files
   - [ ] Work around or leave out `training_settings`
   - [ ] Replace the `/api/merge` call in `App.tsx`
   - [ ] Test with synthetic files, plus local real files when present (never committed)
2. **Remove the server**
   - [ ] Delete `backend/` and `deploy/` (they stay in git history)
   - [ ] Remove `VITE_API_URL` and the dev proxy
   - [ ] Update `README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `DEPLOY.md` and `ROADMAP.md`
3. **Redeploy the frontend**
   - [ ] Pick a static host: Vercel, Cloudflare Pages or GitHub Pages
   - [ ] Install on Android and check a merge in airplane mode
   - [ ] Import a merged file into Garmin Connect and check its totals
4. **Optional: Android share menu**
   - [ ] Add a `share_target` to the manifest and handle it in the service worker, so `.fit` files can be shared straight to the app

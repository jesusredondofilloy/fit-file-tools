# Plan: merge `.fit` files in the browser

Status: steps 1 and 2 done, the rest of step 3 needs a phone (2026-12-31)

## Why

The Hetzner VM that ran the backend was decommissioned, which left the app without a working merge. The backend's only job in the app was the merge; the frontend never called `/api/parse`.

Garmin's official JavaScript SDK (`@garmin/fitsdk`) can both read and write `.fit` files, so the merge can run inside the PWA. That means no server to maintain, offline use, and files that never leave the phone.

## Alternatives considered

- **Native APK**: needs the same rewrite, plus signing and manual updates. The PWA can be wrapped later if an APK is still wanted.
- **Hosting the Python backend elsewhere**: least code change, but keeps a server to maintain and uploads to it.

## What has been checked

Tried with `@garmin/fitsdk` 21.225.0 in Node on two real cycling activities:

- Both decode without errors, in 30 ms or less.
- Every message re-encodes except one `training_settings` message per file.
- Full merges work with synthetic files, and `fitparse` reads the result as a second opinion.
- Not tested yet: a full merge of real activities, or running it on Android.

## Bug fixed in the rewrite

The old Python merge kept only the first file's `session` and `activity` messages. The merged file had all the track points, but its total distance and elapsed time covered only the first activity. Record distances were also not offset, so they restarted at the second file.

## Steps

1. **Merge in TypeScript**
   - [x] Add `@garmin/fitsdk` and write the merge as a standalone module in `frontend/src/`
   - [x] Order the files by start time, whatever order they were picked in
   - [x] Continue record distance from one file to the next
   - [x] Recalculate the `session` and `activity` summaries across all files
   - [x] Work around or leave out `training_settings`: left out, see `ARCHITECTURE.md`
   - [x] Replace the `/api/merge` call in `App.tsx`
   - [x] Test with synthetic files, plus local real files when present (never committed)
2. **Remove the server**
   - [x] Delete `backend/` and `deploy/` (they stay in git history)
   - [x] Remove `VITE_API_URL` and the dev proxy
   - [x] Update `README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `DEPLOY.md` and `ROADMAP.md`
3. **Redeploy the frontend**
   - [x] Pick a static host: Vercel, with `frontend` as the root folder and production from `main`
   - [ ] Install on Android and check a merge in airplane mode
   - [ ] Import a merged file into Garmin Connect and check its totals
4. **Optional: Android share menu**
   - [ ] Add a `share_target` to the manifest and handle it in the service worker, so `.fit` files can be shared straight to the app

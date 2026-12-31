# AGENTS.md

Instructions for AI coding agents working on this repository.

## Project Summary

FIT File Tools is a PWA that merges Garmin `.fit` activities in the browser. It's a static React + Vite app on Vercel, with no server. Its main use is merging two or more files on Android from the installed app.

See `ARCHITECTURE.md` for the design and for how each FIT message type is handled.

## Directory Layout

```
frontend/
  public/manifest.json   the only PWA manifest
  src/
    fit/                 reads and merges files, no React or DOM
    engine/              runs fit/ in a Web Worker
    components/          interface
    styles/              Material 3 tokens and layout
  vite.config.ts         service worker and Content Security Policy
docs/                    plans
```

## Commands

Run these in `frontend/`:

```bash
npm install
npm run dev
npm test -- --run
npm run build
```

Tests and build must both pass before pushing. The service worker only runs in the production build, so check offline behaviour with `npm run preview`.

## Key Constraints

- **This repo is public.** Never commit real `.fit` files or any personal activity data. Tests use synthetic files from `src/fit/fixtures.ts`. Real ones can go in `frontend/local-files/`, which Git ignores.
- **Activity data never leaves the device.** No uploads, analytics, map tiles or other third-party requests. Don't loosen the Content Security Policy.
- **It must install and work offline.** Bundle fonts and icons, and keep `public/manifest.json`.
- **Never lose data silently.** A merge keeps every record and lap or fails with an error. An optional message that can't be written must not fail the merge.
- **No accounts and no server code** unless explicitly asked.

## Code Conventions

- TypeScript in strict mode, without `any`
- `src/fit/` stays free of React and the DOM
- Use `@garmin/fitsdk` from npm. Don't copy its source into the repo
- Handling of a FIT message type is documented in the header of `src/fit/merge.ts` and in `ARCHITECTURE.md`. Update both
- Only `@material/web` for components. Colours come from the tokens in `src/styles/tokens.css`: neutral, with one accent
- Touch targets of at least 48 px, WCAG AA contrast, and support for keyboard, screen readers and reduced motion
- Interface text is short and plain. Numbers and dates use the user's locale, in metric units

## Common Tasks

**Change how a message or field is merged**: edit `src/fit/merge.ts` or `src/fit/summary.ts` and add a test to `merge.test.ts` that decodes the merged file.

**Add an error**: add its code to `src/fit/errors.ts` and its text to `src/messages.ts`.

## Deployment

Vercel builds `main` for production and every other branch as a preview. See `DEPLOY.md`.

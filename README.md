# FIT File Tools

Merge Garmin `.fit` activities into one file, in your browser: https://fit-files-three.vercel.app

Useful when one ride ended up as two activities, because the battery died, the timer was stopped by mistake or a transfer split the day.

- Keeps every track point and lap, and recalculates the totals for the whole activity
- Installs on Android and works offline
- Files never leave your device. There is no server, no account and no analytics

## Use it

1. Open the app in Chrome on Android and choose **Install app** from the menu.
2. Choose two or more activity files. The order doesn't matter.
3. Check the totals and merge. The new file goes to your downloads.

Export the original file from Garmin Connect with **Export File** in the activity's menu on the website. It arrives as a ZIP file, so unzip it first. If the originals are already in Garmin Connect, it may refuse the merged file as a duplicate until you delete them there.

Activities that overlap in time can't be merged.

## Develop

Needs Node.js 22.12 or later.

```bash
cd frontend
npm install
npm run dev            # http://localhost:5173
npm test -- --run
npm run build          # production build in dist/
npm run preview        # serves dist/, with the service worker
```

To try the merge on your own activities, put them in `frontend/local-files/` and run the tests. Git ignores that folder and every `.fit` file.

[ARCHITECTURE.md](./ARCHITECTURE.md) explains how it works, and [DEPLOY.md](./DEPLOY.md) how it's published.

## License

MIT, see [LICENSE](./LICENSE). The app uses Garmin's [FIT JavaScript SDK](https://www.npmjs.com/package/@garmin/fitsdk), which has its own license.

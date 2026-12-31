# Deployment

The app is a static site on Vercel, at https://fit-files-three.vercel.app. There is no server and there are no environment variables.

| Setting | Value |
|---|---|
| Root directory | `frontend` |
| Framework | Vite |
| Build command | `npm run build` |
| Output directory | `dist` |
| Production branch | `main` |

- Pushing to `main` publishes to production.
- Pushing any other branch creates a preview with its own address. Previews ask for a Vercel login.

## Trying a preview on Android

1. Open the preview from the pull request in Chrome and log in to Vercel if asked.
2. Try it in the browser. A preview can be installed too, but it's a separate app from production and doesn't receive its updates.

## Updates

The installed app looks for a new version when it's opened and uses it the next time. To see a new version at once, close the app fully and open it again.

## Checks after a release

1. Open the installed app in airplane mode and merge two activities.
2. Import the file at https://connect.garmin.com/modern/import-data and compare the totals.

## Going back

In Vercel, open **Deployments**, choose an earlier production deployment and select **Instant Rollback**.

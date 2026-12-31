# Architecture

A static React app. Everything happens on the device: the only network requests load the app itself, and once installed it needs none.

```
 .fit files                                        merged .fit
     │                                                  ▲
     ▼                                                  │
 App.tsx ── engine/client.ts ──► engine/worker.ts ── fit/
 interface      messages          Web Worker         read, plan, merge
```

## Parts

Everything is in `frontend/src/`.

| Path | What it does |
|---|---|
| `fit/` | Reads and merges files. No React or DOM, so it runs in the worker, in Node and in tests |
| `engine/` | Runs `fit/` in a Web Worker, so long rides don't freeze the screen |
| `App.tsx` | The state of the app and its steps |
| `components/` | Interface parts. `RouteStage` draws the lines, `geometry.ts` places them |
| `messages.ts`, `format.ts` | Error texts, and numbers and dates in the user's locale |
| `styles/` | Material 3 tokens and layout |

## The merge

1. **Read** (`fit/read.ts`). Each file is checked and decoded with Garmin's SDK. ZIP files, damaged files, courses and workouts are refused with a specific error.
2. **Plan** (`fit/merge.ts`). Files are ordered by start time and checked for overlaps. The totals shown before merging come from the same code as the final ones.
3. **Merge** (`fit/merge.ts`, `fit/summary.ts`). Messages are combined in time order, with one `session` and one `activity`.
4. **Check**. The result is decoded again, and its records, laps, session and activity are counted before it's handed over.

An optional message that can't be written is left out. A record, lap, session or activity that can't be written stops the merge. When the SDK's encoder throws, part of the message is already in its output, so encoding starts again without it.

### What happens to each message type

| Messages | Handling |
|---|---|
| `session`, `activity` | Rebuilt for the whole activity |
| `file_id`, `file_creator`, `sport` | From the earliest file |
| `record` | All kept. Distance, accumulated power, total cycles and calories carry on from the previous file |
| `lap`, `length`, `split`, `segment_lap`, `set`, `exercise_title` | All kept and renumbered, with the indexes that point at them |
| `event` | Kept. Session and activity end markers stay only in the last file. The gap between files reads as a pause |
| `device_info`, `device_aux_battery_info` | Kept. Each device has one index throughout |
| `climb_pro` | Kept and renumbered, without its distance field |
| `dive_summary` | Lap summaries only |
| `time_in_zone` | Session totals are added up if every file has them with the same zone limits. Lap totals are kept |
| Connect IQ fields | Kept, with new indexes where files clash. Values are unchanged |
| HRV, weather, stress, jumps, motion sensors and other timestamped readings | Kept |
| Profile, device and zone settings | Kept if they're the same in every file |
| `split_summary`, `max_met_data`, `tank_summary`, `training_settings`, `workout`, `workout_step`, `course`, `course_point` | Left out: they describe one file |
| `hr` | Left out: its readings are already in the records |
| Anything missing from Garmin's public profile | Left out: the SDK can't read or write it |

`training_settings` often holds only undocumented fields. The SDK decodes it as an empty message and then refuses to write it.

### How the session is calculated

- Distance, timer time, moving time, calories, work, ascent, descent and cycles are added up.
- Elapsed time runs from the first start to the last end, including the gaps.
- Average speed is distance divided by timer time. Other averages are weighted by how long each file measured the value.
- Maximums and minimums cover all files.
- Normalized power is recalculated from the records. IF and TSS need power and the same threshold in every file.
- Training effect, training load, perceived effort and similar figures are left out, because they can't be worked out from separate files.

## Interface

- **Material 3** through `@material/web`, using its design tokens directly. Cards, notices and the snackbar are built from the same tokens, as the library has none.
- **Neutral colours with one accent**, blue, used for the joined line and focus. Light and dark follow the system.
- **The line is the interface**. One panel shows each route as a line, and merging joins them. Without GPS it draws elevation, heart rate, power or speed. No map tiles, as they would send the location to a server.
- **No share button**. Chrome on Android only shares common file types, such as images and PDFs. It refuses `.fit` files even though `navigator.canShare` accepts them.

## Offline and privacy

- `vite-plugin-pwa` precaches the whole app, including fonts, and updates it when a new version is published.
- `public/manifest.json` is the only manifest.
- A Content Security Policy in the production build limits connections to the app's own origin.
- Activities live in memory only. Closing the app forgets them.

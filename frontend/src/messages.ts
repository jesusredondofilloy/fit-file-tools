import type { Failure } from "./engine/protocol.ts";
import type { Totals } from "./fit/index.ts";

/** What went wrong with a file, and what to do about it. */
export const FILE_PROBLEMS: Record<Failure, { title: string; hint: string }> = {
  "not-fit": { title: "Not a FIT file", hint: "Choose the activity's original .fit file." },
  zip: { title: "This is a ZIP file", hint: "Unzip it, then choose the .fit file inside." },
  damaged: { title: "Damaged or incomplete", hint: "Download or export the activity again." },
  unsupported: { title: "Can't read this kind of FIT file", hint: "It stores its times in an older, compressed way." },
  "not-activity": { title: "Not an activity", hint: "This FIT file is something else, such as a course or a workout." },
  empty: { title: "Nothing recorded", hint: "This activity has no data to merge." },
  "too-few": { title: "Couldn't open this file", hint: "Try choosing it again." },
  overlap: { title: "Couldn't open this file", hint: "Try choosing it again." },
  "write-failed": { title: "Couldn't open this file", hint: "Try choosing it again." },
  unknown: { title: "Couldn't open this file", hint: "Try choosing it again." },
};

export const FIGURE_NAMES: Partial<Record<keyof Totals, string>> = {
  distance: "distance",
  calories: "calories",
  ascent: "ascent",
  averageHeartRate: "heart rate",
  averagePower: "power",
};

import { describe, expect, it } from "vitest";
import { mergeActivities, planMerge, readActivity } from "./index.ts";
import { MESG } from "./profile.ts";
import { decode, fieldsOf } from "./read.ts";

/**
 * Checks real activities, if there are any in `frontend/local-files/`. Git
 * ignores .fit files, so they stay on this computer.
 */
const files = Object.entries(
  import.meta.glob<string>("../../local-files/*.{fit,FIT}", { query: "?url&inline", import: "default", eager: true }),
);

const load = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer());

describe.runIf(files.length > 0)("local files", () => {
  it.each(files)("%s can be read", async (name, url) => {
    expect(readActivity(await load(url), name).messages.length).toBeGreaterThan(0);
  });

  it.runIf(files.length > 1)("keep every record and lap once merged", async () => {
    const sources = await Promise.all(files.map(async ([, url]) => load(url)));
    const activities = sources.map((bytes, index) => readActivity(bytes, files[index][0]));
    expect(planMerge(activities).overlaps, "these files overlap, so they can't be merged").toEqual([]);

    const merged = decode(mergeActivities(activities).bytes);
    const originals = sources.map(decode);
    for (const type of [MESG.RECORD, MESG.LAP]) {
      const count = originals.reduce((sum, messages) => sum + fieldsOf(messages, type).length, 0);
      expect(fieldsOf(merged, type)).toHaveLength(count);
    }
    const distances = fieldsOf(merged, MESG.RECORD).flatMap(({ distance }) =>
      typeof distance === "number" ? [distance] : [],
    );
    expect(distances.every((distance, index) => index === 0 || distance >= distances[index - 1])).toBe(true);
    expect(fieldsOf(merged, MESG.SESSION)).toHaveLength(1);
    expect(fieldsOf(merged, MESG.ACTIVITY)).toHaveLength(1);
  });
});

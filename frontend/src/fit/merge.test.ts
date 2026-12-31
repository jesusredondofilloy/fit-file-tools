import { Decoder, Encoder, Profile, Stream, type Mesg } from "@garmin/fitsdk";
import { describe, expect, it, vi } from "vitest";
import {
  buildActivity,
  rawFitFile,
  T0,
  UNDOCUMENTED_TRAINING_SETTINGS,
  withRawMessages,
  type ActivityOptions,
} from "./fixtures.ts";
import { FitError, mergeActivities, partialFigures, planMerge, readActivity, traceOf } from "./index.ts";
import { MESG, num } from "./profile.ts";
import { decode, fieldsOf } from "./read.ts";
import { normalizedPower } from "./summary.ts";
import type { FitFields } from "./types.ts";

const activity = (options: ActivityOptions = {}, name = "a.fit") => readActivity(buildActivity(options), name);

/** Merges, checks the file's integrity independently and returns its messages. */
function merge(...options: ActivityOptions[]) {
  return inspect(mergeActivities(options.map((option, index) => activity(option, `${index}.fit`))).bytes);
}

function inspect(bytes: Uint8Array) {
  const decoder = new Decoder(Stream.fromByteArray(bytes));
  expect(decoder.checkIntegrity()).toBe(true);
  expect(decoder.read().errors).toEqual([]);
  const messages = decode(bytes);
  const all = (type: number) => fieldsOf(messages, type);
  expect(all(MESG.SESSION)).toHaveLength(1);
  expect(all(MESG.ACTIVITY)).toHaveLength(1);
  return {
    all,
    session: all(MESG.SESSION)[0],
    activity: all(MESG.ACTIVITY)[0],
    records: all(MESG.RECORD),
    laps: all(MESG.LAP),
  };
}

const column = (rows: FitFields[], field: string) => rows.map((row) => row[field]);

function errorCode(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof FitError) return error.code;
    throw error;
  }
  return undefined;
}

describe("joining files", () => {
  it("keeps every record and lap from two files", () => {
    const merged = merge({ duration: 60, laps: 2 }, { start: T0 + 600, duration: 90, laps: 3 });
    expect(merged.records).toHaveLength(61 + 91);
    expect(merged.laps).toHaveLength(5);
    expect(column(merged.laps, "messageIndex")).toEqual([0, 1, 2, 3, 4]);
    expect(merged.session.numLaps).toBe(5);
    expect(merged.session.firstLapIndex).toBe(0);
  });

  it("joins three files", () => {
    const merged = merge({}, { start: T0 + 100 }, { start: T0 + 200 });
    expect(merged.records).toHaveLength(183);
    expect(merged.session.totalDistance).toBe(900);
    expect(merged.session.totalTimerTime).toBe(180);
    expect(merged.session.totalElapsedTime).toBe(260);
  });

  it("orders by start time, not by the order picked", () => {
    const early = { serialNumber: 11, speed: 3 };
    const middle = { serialNumber: 22, start: T0 + 1000, speed: 4 };
    const late = { serialNumber: 33, start: T0 + 2000, speed: 5 };
    const sorted = mergeActivities([activity(early), activity(middle), activity(late)]).bytes;
    const shuffled = mergeActivities([activity(late), activity(early), activity(middle)]).bytes;
    expect(shuffled).toEqual(sorted);
    const { all, records } = inspect(shuffled);
    const times = column(records, "timestamp") as number[];
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(all(MESG.FILE_ID)).toHaveLength(1);
    expect(all(MESG.FILE_ID)[0]).toMatchObject({ serialNumber: 11, timeCreated: T0 });
    expect(all(MESG.FILE_CREATOR)).toEqual([{ softwareVersion: 901 }]);
  });

  it("continues distance and accumulated power", () => {
    const record = (second: number) => ({ accumulatedPower: second * 200 });
    const merged = merge({ record }, { start: T0 + 600, record }, { start: T0 + 1200, record });
    const distance = column(merged.records, "distance") as number[];
    expect(distance[60]).toBe(300);
    expect(distance[61]).toBe(300);
    expect(distance[62]).toBe(305);
    expect(distance[182]).toBe(900);
    const power = column(merged.records, "accumulatedPower") as number[];
    expect([power[60], power[61], power[182]]).toEqual([12000, 12000, 36000]);
    for (const series of [distance, power]) {
      expect(series.every((value, index) => index === 0 || value >= series[index - 1])).toBe(true);
    }
  });

  it("changes nothing in the records but the cumulative fields", () => {
    const options: ActivityOptions = {
      heartRate: (second) => 100 + (second % 60),
      power: (second) => second * 3,
      cadence: 85,
      altitude: (second) => 100 + second / 5,
      record: (second) => ({ temperature: -5, leftRightBalance: 0x80 | 51, stanceTime: 240.5, grade: -second / 100 }),
    };
    const sources = [buildActivity(options), buildActivity({ ...options, start: T0 + 600 })];
    const merged = inspect(mergeActivities(sources.map((bytes) => readActivity(bytes, "x.fit"))).bytes);
    const withoutDistance = (rows: FitFields[]) => rows.map(({ distance: _distance, ...rest }) => rest);
    const original = sources.flatMap((bytes) => fieldsOf(decode(bytes), MESG.RECORD));
    expect(withoutDistance(merged.records)).toEqual(withoutDistance(original));
  });

  it("carries the distance of a file that only states it in its summary", () => {
    const merged = merge({ distance: false, session: { totalDistance: 1000 } }, { start: T0 + 600 });
    expect(merged.records[61].distance).toBe(1000);
    expect(merged.session.totalDistance).toBe(1300);
  });

  it("replaces packed distances, which would restart in the second file", () => {
    // Distance in 1/16 m: 12 bits of speed, then 12 bits of distance.
    const record = (second: number) => {
      const packed = (second * 80) & 0xfff;
      return { compressedSpeedDistance: [0xf4, 0x01 | ((packed & 0xf) << 4), packed >> 4] };
    };
    const merged = merge({ distance: false, record }, { distance: false, record, start: T0 + 600 });
    expect(merged.records[60].distance).toBe(300);
    expect(merged.records[61].distance).toBe(300);
    expect(merged.records[121].distance).toBe(600);
    expect(merged.records[0]).not.toHaveProperty("compressedSpeedDistance");
  });

  it("merges a merged file again", () => {
    const first = mergeActivities([activity(), activity({ start: T0 + 100 })]).bytes;
    const again = mergeActivities([readActivity(first, "merged.fit"), activity({ start: T0 + 200 })]);
    expect(inspect(again.bytes).session.totalDistance).toBe(900);
    expect(again.totals.lapCount).toBe(3);
  });
});

describe("the session summary", () => {
  it("adds up totals", () => {
    const merged = merge(
      { session: { totalCalories: 100, totalAscent: 50, totalDescent: 40, totalWork: 90_000, totalCycles: 70 } },
      {
        start: T0 + 600,
        duration: 120,
        session: { totalCalories: 250, totalAscent: 5, totalDescent: 10, totalWork: 10_000, totalCycles: 30 },
      },
    );
    expect(merged.session).toMatchObject({
      totalDistance: 900,
      totalTimerTime: 180,
      totalCalories: 350,
      totalAscent: 55,
      totalDescent: 50,
      totalWork: 100_000,
      totalCycles: 100,
    });
    expect(merged.activity).toMatchObject({ totalTimerTime: 180, numSessions: 1 });
  });

  it("carries fractions of ascent and cycles over", () => {
    const session = { totalAscent: 10, totalFractionalAscent: 0.6, totalCycles: 5, totalFractionalCycles: 0.75 };
    const merged = merge({ session }, { start: T0 + 600, session });
    expect(merged.session.totalAscent).toBe(21);
    expect(merged.session.totalFractionalAscent).toBeCloseTo(0.2);
    expect(merged.session.totalCycles).toBe(11);
    expect(merged.session.totalFractionalCycles).toBe(0.5);
  });

  it("counts elapsed time from first start to last end, gap included", () => {
    const merged = merge({ duration: 60 }, { start: T0 + 3600, duration: 60, session: { totalElapsedTime: 60.5 } });
    expect(merged.session.startTime).toBe(T0);
    expect(merged.session.totalElapsedTime).toBe(3660.5);
    expect(merged.session.timestamp).toBe(T0 + 3661);
    expect(merged.activity.timestamp).toBe(T0 + 3661);
    expect(merged.activity.localTimestamp).toBe(T0 + 3661 + 7200);
  });

  it("divides total distance by total timer time", () => {
    // 60 s at 2 m/s and 180 s at 10 m/s. The average of the averages is 6.
    const merged = merge({ speed: 2 }, { start: T0 + 600, duration: 180, speed: 10 });
    expect(merged.session.enhancedAvgSpeed).toBe(8);
    expect(merged.session.avgSpeed).toBe(8);
  });

  it("weights averages by time", () => {
    const merged = merge(
      { heartRate: 100, power: 100, session: { avgCadence: 60 } },
      { start: T0 + 600, duration: 180, heartRate: 160, power: 300, session: { avgCadence: 90 } },
    );
    expect(merged.session.avgHeartRate).toBe(145);
    expect(merged.session.avgPower).toBe(250);
    expect(merged.session.avgCadence).toBe(83);
  });

  it("weights by the time a sensor worked, not the whole file", () => {
    const merged = merge(
      { duration: 200, heartRate: (second) => (second < 50 ? 100 : undefined), session: { avgHeartRate: 100 } },
      { start: T0 + 600, duration: 50, heartRate: 160 },
    );
    expect(merged.session.avgHeartRate).toBe(130);
  });

  it("takes maximums and minimums across files", () => {
    const merged = merge(
      { session: { maxHeartRate: 180, minHeartRate: 90, enhancedMaxSpeed: 9, maxPower: 400, enhancedMinAltitude: 20 } },
      {
        start: T0 + 600,
        session: { maxHeartRate: 170, minHeartRate: 70, enhancedMaxSpeed: 14, maxPower: 900, enhancedMinAltitude: 35 },
      },
    );
    expect(merged.session).toMatchObject({
      maxHeartRate: 180,
      minHeartRate: 70,
      enhancedMaxSpeed: 14,
      maxPower: 900,
      enhancedMinAltitude: 20,
    });
  });

  it("recalculates normalized power from the combined records", () => {
    const options = { duration: 599, session: { normalizedPower: 999 } };
    const merged = merge({ ...options, power: 100 }, { ...options, start: T0 + 3600, power: 300 });
    const expected = normalizedPower(merged.records) ?? 0;
    expect(merged.session.normalizedPower).toBe(Math.round(expected));
    // Between the plain average (200) and the fourth-power mean (253).
    expect(expected).toBeGreaterThan(245);
    expect(expected).toBeLessThan(254);
  });

  it("gives constant power back as normalized power, also when recorded every few seconds", () => {
    const records = Array.from({ length: 100 }, (_, index) => ({ timestamp: T0 + index * 4, power: 220 }));
    expect(normalizedPower(records)).toBeCloseTo(220);
    expect(normalizedPower(records.slice(0, 5))).toBeUndefined();
  });

  it("works out intensity and stress only when one threshold applies", () => {
    const options = { duration: 1799, power: 200, session: { thresholdPower: 250 } };
    const same = merge(options, { ...options, start: T0 + 3600 });
    expect(same.session.intensityFactor).toBe(0.8);
    expect(same.session.trainingStressScore).toBeCloseTo(64, 0);
    const changed = merge(options, { ...options, start: T0 + 3600, session: { thresholdPower: 260 } });
    expect(changed.session).not.toHaveProperty("intensityFactor");
    expect(changed.session).not.toHaveProperty("thresholdPower");
  });

  it("leaves out figures that can't be combined", () => {
    const session = {
      totalTrainingEffect: 3.2,
      totalAnaerobicTrainingEffect: 1.1,
      trainingLoadPeak: 80,
      workoutRpe: 5,
      avgVam: 0.3,
      timeInHrZone: [1, 2, 3],
    };
    const merged = merge({ session }, { start: T0 + 600, session });
    for (const field of Object.keys(session)) expect(merged.session).not.toHaveProperty(field);
  });

  it("weights left/right balance by work", () => {
    const right = 0x8000;
    const merged = merge(
      { session: { leftRightBalance: right | 5000, totalWork: 1000 } },
      { start: T0 + 600, session: { leftRightBalance: right | 5400, totalWork: 3000 } },
    );
    expect(merged.session.leftRightBalance).toBe(right | 5300);
  });

  it("works without heart rate, power or GPS", () => {
    const merged = merge({ gps: false }, { start: T0 + 600, gps: false });
    for (const field of ["avgHeartRate", "avgPower", "normalizedPower", "startPositionLat", "totalWork"]) {
      expect(merged.session).not.toHaveProperty(field);
    }
    expect(merged.session.totalDistance).toBe(600);
  });

  it("averages over the files that have a value and says which are partial", () => {
    const activities = [activity({ heartRate: 150, power: 200 }), activity({ start: T0 + 600, duration: 600 })];
    const { session } = inspect(mergeActivities(activities).bytes);
    expect(session.avgHeartRate).toBe(150);
    expect(session.avgPower).toBe(200);
    expect(partialFigures(activities)).toEqual(["averageHeartRate", "averagePower"]);
  });

  it("builds a session for a file without one, not counting pauses", () => {
    const file = buildActivity({
      session: null,
      heartRate: 140,
      extra: [
        [MESG.EVENT, { timestamp: T0, event: 0, eventType: 0 }],
        [MESG.EVENT, { timestamp: T0 + 20, event: 0, eventType: 4 }],
        [MESG.EVENT, { timestamp: T0 + 35, event: 0, eventType: 0 }],
      ],
      events: false,
    });
    const recovered = readActivity(file, "no-session.fit");
    expect(recovered.totals).toMatchObject({ distance: 300, timerTime: 45, elapsedTime: 60, averageHeartRate: 140, sport: 2 });
    const merged = inspect(mergeActivities([recovered, activity({ start: T0 + 600 })]).bytes);
    expect(merged.session).toMatchObject({ totalDistance: 600, totalTimerTime: 105 });
  });

  it("folds a multisport file into one session", () => {
    const second = { startTime: T0 + 31, timestamp: T0 + 60, sport: 1, totalElapsedTime: 29, totalTimerTime: 29, totalDistance: 145 };
    const file = buildActivity({
      session: { totalElapsedTime: 31, totalTimerTime: 31, totalDistance: 155 },
      record: (at) => ({ distance: (at < 31 ? at : at - 31) * 5 }),
      extra: [[MESG.SESSION, second]],
    });
    const plan = planMerge([readActivity(file, "multi.fit"), activity({ start: T0 + 600 })]);
    expect(plan.mixedSports).toBe(true);
    const merged = inspect(mergeActivities(plan.activities).bytes);
    expect(merged.session).toMatchObject({ totalDistance: 600, totalTimerTime: 120, sport: 2 });
    const distance = column(merged.records, "distance") as number[];
    expect(distance.every((value, index) => index === 0 || value >= distance[index - 1])).toBe(true);
  });
});

describe("other messages", () => {
  it("stops the timer over the gap and marks the end only once", () => {
    const extra: ActivityOptions["extra"] = [[MESG.EVENT, { timestamp: T0 + 60, event: 8, eventType: 9 }]];
    const merged = merge({ extra }, { start: T0 + 600, events: false, extra });
    const events = merged.all(MESG.EVENT).map(({ timestamp, event, eventType }) => [Number(timestamp) - T0, event, eventType]);
    expect(events).toEqual([
      [0, 0, 0],
      [60, 0, 4],
      [600, 0, 0],
      [60, 8, 9],
      [660, 0, 4],
    ]);
  });

  it("keeps one index per physical device", () => {
    const strap = { deviceType: 120, serialNumber: 555, manufacturer: 1 };
    const meter = { deviceType: 11, serialNumber: 777, manufacturer: 1 };
    const unit = { deviceIndex: 0, serialNumber: 1234, manufacturer: 1 };
    const merged = merge(
      { extra: [[MESG.DEVICE_INFO, { timestamp: T0, ...unit }], [MESG.DEVICE_INFO, { timestamp: T0, deviceIndex: 1, ...strap }]] },
      {
        start: T0 + 600,
        extra: [
          [MESG.DEVICE_INFO, { timestamp: T0 + 600, ...unit }],
          [MESG.DEVICE_INFO, { timestamp: T0 + 600, deviceIndex: 1, ...meter }],
          [MESG.DEVICE_INFO, { timestamp: T0 + 600, deviceIndex: 2, ...strap }],
          [MESG.DEVICE_AUX_BATTERY_INFO, { timestamp: T0 + 600, deviceIndex: 1, batteryStatus: 3 }],
        ],
      },
    );
    const devices = merged.all(MESG.DEVICE_INFO).map((info) => [info.deviceIndex, info.serialNumber]);
    expect(devices).toEqual([[0, 1234], [1, 555], [0, 1234], [2, 777], [1, 555]]);
    expect(merged.all(MESG.DEVICE_AUX_BATTERY_INFO)).toMatchObject([{ deviceIndex: 2 }]);
  });

  it("renumbers splits, lengths and climbs with the laps they belong to", () => {
    const extra: ActivityOptions["extra"] = [
      [MESG.LENGTH, { messageIndex: 0, timestamp: T0 }],
      [MESG.LENGTH, { messageIndex: 1, timestamp: T0 }],
      [MESG.SPLIT, { messageIndex: 0, splitType: 3, firstLapIndex: 0, numLaps: 1 }],
      [MESG.SPLIT_SUMMARY, { messageIndex: 0, splitType: 3, totalDistance: 300 }],
      [MESG.CLIMB_PRO, { timestamp: T0, climbNumber: 1, climbProEvent: 1, currentDist: 12 }],
    ];
    const merged = merge({ extra }, { start: T0 + 600, extra });
    expect(column(merged.all(MESG.LENGTH), "messageIndex")).toEqual([0, 1, 2, 3]);
    expect(column(merged.all(MESG.SPLIT), "messageIndex")).toEqual([0, 1]);
    expect(column(merged.all(MESG.SPLIT), "firstLapIndex")).toEqual([0, 1]);
    expect(column(merged.all(MESG.CLIMB_PRO), "climbNumber")).toEqual([1, 2]);
    expect(merged.all(MESG.CLIMB_PRO)[0]).not.toHaveProperty("currentDist");
    expect(merged.all(MESG.SPLIT_SUMMARY)).toHaveLength(0);
  });

  it("adds up time in zone only when the zones match", () => {
    const zones = (limits: number[]): ActivityOptions["extra"] => [
      [MESG.TIME_IN_ZONE, { referenceMesg: 18, referenceIndex: 0, timeInHrZone: [10, 20, 30], hrZoneHighBoundary: limits }],
      [MESG.TIME_IN_ZONE, { referenceMesg: 19, referenceIndex: 0, timeInHrZone: [10, 20, 30], hrZoneHighBoundary: limits }],
    ];
    const same = merge({ extra: zones([120, 150]) }, { start: T0 + 600, extra: zones([120, 150]) }).all(MESG.TIME_IN_ZONE);
    expect(same.filter((zone) => zone.referenceMesg === 18)).toMatchObject([{ timeInHrZone: [20, 40, 60] }]);
    expect(same.filter((zone) => zone.referenceMesg === 19).map((zone) => zone.referenceIndex)).toEqual([0, 1]);
    const changed = merge({ extra: zones([120, 150]) }, { start: T0 + 600, extra: zones([125, 150]) });
    expect(changed.all(MESG.TIME_IN_ZONE).filter((zone) => zone.referenceMesg === 18)).toHaveLength(0);
  });

  it("keeps settings only when the files agree, and drops one-file summaries", () => {
    const extra = (weight: number): ActivityOptions["extra"] => [
      [MESG.USER_PROFILE, { weight }],
      [MESG.ZONES_TARGET, { maxHeartRate: 190 }],
      [MESG.MAX_MET_DATA, { vo2Max: 50 }],
      [MESG.WORKOUT, { numValidSteps: 3 }],
    ];
    const merged = merge({ extra: extra(70) }, { start: T0 + 600, extra: extra(71) });
    expect(merged.all(MESG.USER_PROFILE)).toHaveLength(0);
    expect(merged.all(MESG.ZONES_TARGET)).toHaveLength(1);
    expect(merged.all(MESG.MAX_MET_DATA)).toHaveLength(0);
    expect(merged.all(MESG.WORKOUT)).toHaveLength(0);
  });

  it("keeps Connect IQ fields apart when files number them the same way", () => {
    const file = (start: number, app: number, name: string) => {
      const dataId = { developerDataIndex: 0, applicationId: Array.from({ length: 16 }, () => app) };
      const field = { developerDataIndex: 0, fieldDefinitionNumber: 0, fitBaseTypeId: 0x88, fieldName: [name], units: ["x"] };
      const encoder = new Encoder();
      encoder.addDeveloperField(0, dataId as Mesg as never, field as Mesg as never);
      encoder.onMesg(MESG.FILE_ID, { type: 4, timeCreated: start } as Mesg);
      encoder.onMesg(MESG.DEVELOPER_DATA_ID, dataId as Mesg);
      encoder.onMesg(MESG.FIELD_DESCRIPTION, field as Mesg);
      for (let second = 0; second < 5; second++) {
        encoder.onMesg(MESG.RECORD, { timestamp: start + second, developerFields: { 0: second + app } } as Mesg);
      }
      return readActivity(encoder.close(), `${name}.fit`);
    };
    const files = [file(T0, 1, "one"), file(T0 + 100, 2, "two"), file(T0 + 200, 1, "one")];
    const merged = inspect(mergeActivities(files).bytes);
    expect(column(merged.all(MESG.DEVELOPER_DATA_ID), "developerDataIndex")).toEqual([0, 1]);
    expect(column(merged.all(MESG.FIELD_DESCRIPTION), "fieldName")).toEqual(["one", "two"]);
    expect(merged.records[1].developerFields).toEqual({ 0: 2 });
    expect(merged.records[6].developerFields).toEqual({ 1: 3 });
    expect(merged.records[11].developerFields).toEqual({ 0: 2 });
  });

  it("merges files with the training_settings message the SDK can't write", () => {
    const file = (start: number) => withRawMessages(buildActivity({ start }), UNDOCUMENTED_TRAINING_SETTINGS);
    const [settings] = fieldsOf(decode(file(T0)), MESG.TRAINING_SETTINGS);
    expect(settings).toEqual({});
    expect(() => new Encoder().onMesg(MESG.TRAINING_SETTINGS, settings as Mesg)).toThrow("Could not write Message");

    const result = mergeActivities([readActivity(file(T0), "a.fit"), readActivity(file(T0 + 600), "b.fit")]);
    expect(result.failed).toEqual([]);
    expect(inspect(result.bytes).records).toHaveLength(122);
  });

  it("leaves out an optional message the encoder rejects, and reports it", () => {
    const [a, b] = [activity({ laps: 2 }), activity({ start: T0 + 600 })];
    const bad = { num: MESG.JUMP, fields: { timestamp: T0, height: "not a number" } };
    a.messages.splice(5, 0, bad);
    const result = mergeActivities([a, b]);
    expect(result.failed).toEqual([{ type: "jump", count: 1 }]);
    const merged = inspect(result.bytes);
    expect(merged.records).toHaveLength(122);
    expect(merged.laps).toHaveLength(3);
  });

  it("fails loudly rather than dropping a record", () => {
    const [a, b] = [activity(), activity({ start: T0 + 600 })];
    a.messages.push({ num: MESG.RECORD, fields: { timestamp: "never" } });
    expect(errorCode(() => mergeActivities([a, b]))).toBe("write-failed");
  });
});

describe("files that can't be merged", () => {
  it("refuses overlapping activities and says by how much", () => {
    const activities = [activity({ duration: 600 }), activity({ start: T0 + 540, duration: 600 }, "b.fit")];
    const plan = planMerge(activities);
    expect(plan.overlaps).toHaveLength(1);
    expect(plan.overlaps[0].seconds).toBe(60);
    expect(errorCode(() => mergeActivities(activities))).toBe("overlap");
  });

  it("finds an overlap with an earlier, longer activity", () => {
    const plan = planMerge([activity({ duration: 900 }), activity({ start: T0 + 100 }), activity({ start: T0 + 500 })]);
    expect(plan.overlaps.map((overlap) => overlap.second.start)).toEqual([T0 + 100, T0 + 500]);
  });

  it("refuses the same file twice but accepts back-to-back activities", () => {
    expect(planMerge([activity(), activity()]).overlaps).toHaveLength(1);
    expect(planMerge([activity(), activity({ start: T0 + 60 })]).overlaps).toHaveLength(0);
  });

  it("warns about different sports and uses the first", () => {
    const activities = [activity({ start: T0 + 600, sport: 1 }), activity({ sport: 2 })];
    expect(planMerge(activities).mixedSports).toBe(true);
    expect(inspect(mergeActivities(activities).bytes).session.sport).toBe(2);
    expect(planMerge([activity(), activity({ start: T0 + 600 })]).mixedSports).toBe(false);
  });

  it("needs two files", () => {
    expect(errorCode(() => mergeActivities([activity()]))).toBe("too-few");
  });

  it.each<[string, () => Uint8Array, string]>([
    ["an empty file", () => new Uint8Array(), "not-fit"],
    ["a text file", () => new TextEncoder().encode("<gpx>not a fit file</gpx>"), "not-fit"],
    ["a ZIP", () => new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]), "zip"],
    ["a truncated file", () => buildActivity().slice(0, 900), "damaged"],
    ["a file with a flipped byte", () => buildActivity().map((byte, index) => (index === 700 ? byte ^ 0xff : byte)), "damaged"],
    ["a course", () => buildActivity({ fileType: 6 }), "not-activity"],
    ["an activity with nothing in it", () => rawFitFile([0x40, 0, 0, 0, 0, 1, 0, 1, 0, 0, 4]), "empty"],
    ["compressed timestamps", () => withRawMessages(buildActivity(), [0x80, 0, 0]), "unsupported"],
  ])("rejects %s", (_name, bytes, code) => {
    expect(errorCode(() => readActivity(bytes(), "x.fit"))).toBe(code);
  });
});

describe("what the interface draws", () => {
  it("returns a route and profiles, or no route without GPS", () => {
    const options = { duration: 900, heartRate: 120, altitude: (second: number) => second / 10 };
    const outside = traceOf(activity(options));
    expect(outside.route).toHaveLength(300);
    expect(outside.profiles.elevation).toHaveLength(120);
    const inside = traceOf(activity({ ...options, gps: false }));
    expect(inside.route).toBeUndefined();
    expect(inside.profiles.heartRate).toHaveLength(120);
  });
});

it("writes nothing to the console or the network", () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const log = vi.spyOn(console, "log");
  merge({}, { start: T0 + 600 });
  expect(fetch).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
  expect(num({ a: NaN }, "a")).toBeUndefined();
  expect(Profile.version.major).toBeGreaterThanOrEqual(21);
});

/**
 * Rebuilds one session summary from every session in the source files.
 *
 * Only fields listed here reach the merged session. Anything else (training
 * effect, training load, perceived effort, swim stroke averages, ...) can't be
 * worked out from separate summaries, so it's left out rather than guessed.
 */
import { EVENT, EVENT_TYPE, MESG, num, sameValue, storable } from "./profile.ts";
import type { Activity, FitFields, Leg, Totals } from "./types.ts";

/** A record holds until the next one, unless recording clearly stopped. */
const MAX_HOLD_SECONDS = 10;
const NORMALIZED_POWER_WINDOW_SECONDS = 30;

const SUMS = [
  "totalDistance",
  "totalTimerTime",
  "totalMovingTime",
  "activeTime",
  "timeStanding",
  "totalCalories",
  "totalFatCalories",
  "metabolicCalories",
  "totalWork",
  "standCount",
  "jumpCount",
  "frontGearShiftCount",
  "rearGearShiftCount",
  "numLengths",
  "numActiveLengths",
];

/** Totals split over a whole-number field and a fractional one. */
const SPLIT_SUMS = [
  ["totalAscent", "totalFractionalAscent"],
  ["totalDescent", "totalFractionalDescent"],
  ["totalCycles", "totalFractionalCycles"],
] as const;

const MAXIMUMS = [
  "maxSpeed",
  "enhancedMaxSpeed",
  "maxHeartRate",
  "maxPower",
  "maxAltitude",
  "enhancedMaxAltitude",
  "maxPosGrade",
  "maxPosVerticalSpeed",
  "maxTemperature",
  "enhancedMaxTemperature",
  "maxCoreTemperature",
  "maxRespirationRate",
  "enhancedMaxRespirationRate",
  "maxDepth",
  "maxLevMotorPower",
];

/** The "negative" maximums are the most negative value, so they're minimums. */
const MINIMUMS = [
  "minHeartRate",
  "minAltitude",
  "enhancedMinAltitude",
  "maxNegGrade",
  "maxNegVerticalSpeed",
  "minTemperature",
  "enhancedMinTemperature",
  "minCoreTemperature",
  "minRespirationRate",
  "enhancedMinRespirationRate",
];

/** Averages over time, weighted by how long each file measured the value. */
const AVERAGES = [
  "avgHeartRate",
  "avgPower",
  "avgAltitude",
  "enhancedAvgAltitude",
  "avgTemperature",
  "enhancedAvgTemperature",
  "avgCoreTemperature",
  "avgRespirationRate",
  "enhancedAvgRespirationRate",
  "avgVerticalOscillation",
  "avgVerticalRatio",
  "avgStanceTime",
  "avgStanceTimePercent",
  "avgStanceTimeBalance",
  "avgStepLength",
  "avgLeftTorqueEffectiveness",
  "avgRightTorqueEffectiveness",
  "avgLeftPedalSmoothness",
  "avgRightPedalSmoothness",
  "avgCombinedPedalSmoothness",
  "avgLeftPco",
  "avgRightPco",
  "avgLevMotorPower",
];

/** Kept only when every file agrees. */
const SHARED = ["poolLength", "poolLengthUnit", "thresholdPower"];

/** Where a session figure comes from when a file's own summary lacks it. */
const RECORD_FIELD: Record<string, string> = {
  avgHeartRate: "heartRate",
  maxHeartRate: "heartRate",
  minHeartRate: "heartRate",
  avgPower: "power",
  maxPower: "power",
  maxSpeed: "enhancedSpeed",
  enhancedMaxSpeed: "enhancedSpeed",
  avgAltitude: "enhancedAltitude",
  maxAltitude: "enhancedAltitude",
  minAltitude: "enhancedAltitude",
  enhancedAvgAltitude: "enhancedAltitude",
  enhancedMaxAltitude: "enhancedAltitude",
  enhancedMinAltitude: "enhancedAltitude",
  avgTemperature: "temperature",
  maxTemperature: "temperature",
  minTemperature: "temperature",
  enhancedAvgTemperature: "enhancedTemperature",
  enhancedMaxTemperature: "enhancedTemperature",
  enhancedMinTemperature: "enhancedTemperature",
  avgRespirationRate: "enhancedRespirationRate",
  maxRespirationRate: "enhancedRespirationRate",
  minRespirationRate: "enhancedRespirationRate",
  enhancedAvgRespirationRate: "enhancedRespirationRate",
  enhancedMaxRespirationRate: "enhancedRespirationRate",
  enhancedMinRespirationRate: "enhancedRespirationRate",
  avgCoreTemperature: "coreTemperature",
  maxCoreTemperature: "coreTemperature",
  minCoreTemperature: "coreTemperature",
  avgVerticalOscillation: "verticalOscillation",
  avgVerticalRatio: "verticalRatio",
  avgStanceTime: "stanceTime",
  avgStanceTimePercent: "stanceTimePercent",
  avgStanceTimeBalance: "stanceTimeBalance",
  avgStepLength: "stepLength",
  avgLeftTorqueEffectiveness: "leftTorqueEffectiveness",
  avgRightTorqueEffectiveness: "rightTorqueEffectiveness",
  avgLeftPedalSmoothness: "leftPedalSmoothness",
  avgRightPedalSmoothness: "rightPedalSmoothness",
  avgCombinedPedalSmoothness: "combinedPedalSmoothness",
  avgLeftPco: "leftPco",
  avgRightPco: "rightPco",
};

/** Everything a file without a session message can still tell us. */
const DERIVABLE_FROM_RECORDS = [
  "avgHeartRate",
  "maxHeartRate",
  "avgPower",
  "maxPower",
  "maxSpeed",
  "enhancedMaxSpeed",
  "enhancedAvgAltitude",
  "enhancedMaxAltitude",
  "enhancedMinAltitude",
  "avgTemperature",
  "maxTemperature",
];

interface Sample {
  value: number;
  seconds: number;
}

/** A record field as values with the time each one was in effect. */
function samples(records: FitFields[], field: string): Sample[] {
  const result: Sample[] = [];
  records.forEach((record, index) => {
    const value = num(record, field);
    if (value === undefined) return;
    result.push({ value, seconds: holdSeconds(records, index) });
  });
  return result;
}

function holdSeconds(records: FitFields[], index: number): number {
  const from = num(records[index], "timestamp");
  const to = index + 1 < records.length ? num(records[index + 1], "timestamp") : undefined;
  if (from === undefined || to === undefined) return 1;
  const seconds = to - from;
  return seconds > MAX_HOLD_SECONDS || seconds < 0 ? 1 : seconds;
}

function weightedMean(items: { value: number; seconds: number }[]): number | undefined {
  const time = items.reduce((sum, item) => sum + item.seconds, 0);
  if (time <= 0) return undefined;
  return items.reduce((sum, item) => sum + item.value * item.seconds, 0) / time;
}

/** Largest or smallest value, without spreading long arrays into arguments. */
function extreme(values: number[], pick: (a: number, b: number) => number): number | undefined {
  return values.length === 0 ? undefined : values.reduce((a, b) => pick(a, b));
}

/** The share of a leg's recorded time that has a value for this field. */
function coverage(leg: Leg, recordField: string | undefined): number {
  if (!recordField || leg.records.length === 0) return 1;
  let measured = 0;
  let total = 0;
  leg.records.forEach((record, index) => {
    const seconds = holdSeconds(leg.records, index);
    total += seconds;
    if (num(record, recordField) !== undefined) measured += seconds;
  });
  // Some devices only store a value in the summary. Trust it for the whole leg.
  return measured === 0 || total === 0 ? 1 : measured / total;
}

function legFigure(leg: Leg, field: string): number | undefined {
  const stated = num(leg.session, field);
  if (stated !== undefined) return stated;
  const recordField = RECORD_FIELD[field];
  if (!recordField) return undefined;
  const measured = samples(leg.records, recordField);
  if (/^(enhancedA|a)vg/.test(field)) return weightedMean(measured);
  const values = measured.map((sample) => sample.value);
  return extreme(values, /^(enhancedM|m)ax/.test(field) ? Math.max : Math.min);
}

export function legStart(leg: Leg): number {
  return num(leg.session, "startTime") ?? num(leg.records[0] ?? {}, "timestamp") ?? 0;
}

export function legEnd(leg: Leg): number {
  const start = legStart(leg);
  const lastRecord = extreme(leg.records.map((record) => num(record, "timestamp") ?? start), Math.max);
  return Math.max(start + (num(leg.session, "totalElapsedTime") ?? 0), lastRecord ?? start);
}

/**
 * Fills the basics a session needs but a file might lack, from its records.
 * `laps` and `events` only matter for files with no session at all.
 */
export function completeSession(
  session: FitFields,
  records: FitFields[],
  laps: FitFields[],
  events: FitFields[],
  onlyLeg: boolean,
): FitFields {
  const result: FitFields = { ...session };
  const missing = Object.keys(session).length === 0;
  const start = legStart({ session, records });
  const fill = (field: string, value: number | undefined) => {
    if (result[field] === undefined && value !== undefined) result[field] = value;
  };

  fill("startTime", start);
  const elapsed = legEnd({ session, records }) - start;
  fill("totalElapsedTime", elapsed);
  if (missing) {
    fill("sport", num(laps.find((lap) => num(lap, "sport") !== undefined) ?? {}, "sport"));
    fill("subSport", num(laps.find((lap) => num(lap, "subSport") !== undefined) ?? {}, "subSport"));
    for (const field of ["totalCalories", "totalAscent", "totalDescent"]) {
      if (laps.length > 0 && laps.every((lap) => num(lap, field) !== undefined)) {
        fill(field, laps.reduce((sum, lap) => sum + (num(lap, field) ?? 0), 0));
      }
    }
    fill("totalTimerTime", Math.max(0, elapsed - pausedSeconds(events, start, start + elapsed)));
    for (const field of DERIVABLE_FROM_RECORDS) fill(field, legFigure({ session: {}, records }, field));
    fill("avgCadence", averageCadence({ session: {}, records }));
  }
  fill("totalTimerTime", num(result, "totalElapsedTime"));
  fill("sport", 0);

  const distances = samples(records, "distance").map((sample) => sample.value);
  if (distances.length > 0) fill("totalDistance", distances[distances.length - 1] - (onlyLeg ? 0 : distances[0]));

  const power = samples(records, "power");
  if (power.length > 0) fill("totalWork", power.reduce((sum, sample) => sum + sample.value * sample.seconds, 0));

  const located = records.filter(
    (record) => num(record, "positionLat") !== undefined && num(record, "positionLong") !== undefined,
  );
  if (located.length > 0) {
    const latitudes = located.map((record) => num(record, "positionLat") ?? 0);
    const longitudes = located.map((record) => num(record, "positionLong") ?? 0);
    fill("startPositionLat", latitudes[0]);
    fill("startPositionLong", longitudes[0]);
    fill("endPositionLat", latitudes[latitudes.length - 1]);
    fill("endPositionLong", longitudes[longitudes.length - 1]);
    fill("necLat", extreme(latitudes, Math.max));
    fill("necLong", extreme(longitudes, Math.max));
    fill("swcLat", extreme(latitudes, Math.min));
    fill("swcLong", extreme(longitudes, Math.min));
  }
  return result;
}

function pausedSeconds(events: FitFields[], start: number, end: number): number {
  let paused = 0;
  let stoppedAt: number | undefined;
  for (const event of events) {
    const time = num(event, "timestamp");
    if (event.event !== EVENT.timer || time === undefined) continue;
    if (event.eventType === EVENT_TYPE.start) {
      if (stoppedAt !== undefined) paused += Math.max(0, time - stoppedAt);
      stoppedAt = undefined;
    } else {
      stoppedAt ??= Math.max(start, time);
    }
  }
  return paused + (stoppedAt === undefined ? 0 : Math.max(0, end - stoppedAt));
}

/** Cadence averages skip zeros (coasting, standing), as devices do. */
function averageCadence(leg: Leg): number | undefined {
  const stated = num(leg.session, "avgCadence");
  if (stated !== undefined) return stated + (num(leg.session, "avgFractionalCadence") ?? 0);
  return weightedMean(samples(leg.records, "cadence").filter((sample) => sample.value > 0));
}

function maximumCadence(leg: Leg): number | undefined {
  const stated = num(leg.session, "maxCadence");
  if (stated !== undefined) return stated + (num(leg.session, "maxFractionalCadence") ?? 0);
  return extreme(samples(leg.records, "cadence").map((sample) => sample.value), Math.max);
}

/**
 * Normalized power: a 30-second rolling average of power over recorded time,
 * then the fourth root of the mean fourth power. Pauses and the gap between
 * files aren't recorded time, so the files follow on from each other directly.
 */
export function normalizedPower(records: FitFields[]): number | undefined {
  const everySecond: number[] = [];
  for (const { value, seconds } of samples(records, "power")) {
    for (let second = 0; second < Math.round(seconds); second++) everySecond.push(value);
  }
  const size = NORMALIZED_POWER_WINDOW_SECONDS;
  if (everySecond.length < size) return undefined;
  let windowSum = 0;
  let fourthPowers = 0;
  everySecond.forEach((power, index) => {
    windowSum += power;
    if (index >= size) windowSum -= everySecond[index - size];
    if (index >= size - 1) fourthPowers += (windowSum / size) ** 4;
  });
  return (fourthPowers / (everySecond.length - size + 1)) ** 0.25;
}

/** Builds the session fields for all legs together. */
export function mergeSessions(legs: Leg[]): FitFields {
  const first = legs[0].session;
  const last = legs[legs.length - 1].session;
  const start = legStart(legs[0]);
  const end = legs.reduce((latest, leg) => Math.max(latest, legEnd(leg)), start);
  const merged: FitFields = {
    timestamp: Math.ceil(end),
    startTime: start,
    event: first.event ?? EVENT.lap,
    eventType: first.eventType ?? EVENT_TYPE.stop,
    trigger: 0,
    sport: first.sport,
    subSport: first.subSport,
    sportProfileName: first.sportProfileName,
    totalElapsedTime: end - start,
    startPositionLat: legs.find((leg) => num(leg.session, "startPositionLat") !== undefined)?.session.startPositionLat,
    startPositionLong: legs.find((leg) => num(leg.session, "startPositionLong") !== undefined)?.session.startPositionLong,
    endPositionLat: last.endPositionLat,
    endPositionLong: last.endPositionLong,
    messageIndex: 0,
    firstLapIndex: 0,
  };
  const all = (field: string) => legs.map((leg) => num(leg.session, field)).filter((value) => value !== undefined);

  for (const field of SUMS) {
    const values = all(field);
    if (values.length > 0) merged[field] = values.reduce((a, b) => a + b, 0);
  }
  for (const [whole, fraction] of SPLIT_SUMS) {
    const values = all(whole);
    if (values.length === 0) continue;
    const fractions = all(fraction);
    const total = [...values, ...fractions].reduce((a, b) => a + b, 0);
    merged[whole] = fractions.length > 0 ? Math.floor(total) : total;
    if (fractions.length > 0) merged[fraction] = total - Math.floor(total);
  }

  // Fall back to a file's records only for figures another file does state.
  const known = (field: string) => (all(field).length > 0 ? legs.map((leg) => legFigure(leg, field)) : []);
  for (const field of MAXIMUMS) {
    merged[field] = extreme(known(field).filter((value) => value !== undefined), Math.max);
  }
  for (const field of MINIMUMS) {
    merged[field] = extreme(known(field).filter((value) => value !== undefined), Math.min);
  }
  const averageOver = (values: (number | undefined)[], recordField: string | undefined) =>
    weightedMean(
      legs.flatMap((leg, index) => {
        const value = values[index];
        const seconds = (num(leg.session, "totalTimerTime") ?? 0) * coverage(leg, recordField);
        return value === undefined ? [] : [{ value, seconds }];
      }),
    );
  for (const field of AVERAGES) merged[field] = averageOver(known(field), RECORD_FIELD[field]);

  const cadence = averageOver(legs.map(averageCadence), "cadence");
  const topCadence = extreme(legs.map(maximumCadence).filter((value) => value !== undefined), Math.max);
  if (all("avgFractionalCadence").length > 0) {
    if (cadence !== undefined) {
      merged.avgCadence = Math.floor(cadence);
      merged.avgFractionalCadence = cadence - Math.floor(cadence);
    }
    if (topCadence !== undefined) {
      merged.maxCadence = Math.floor(topCadence);
      merged.maxFractionalCadence = topCadence - Math.floor(topCadence);
    }
  } else {
    merged.avgCadence = cadence;
    merged.maxCadence = topCadence;
  }

  for (const [field, pick] of [
    ["necLat", Math.max],
    ["necLong", Math.max],
    ["swcLat", Math.min],
    ["swcLong", Math.min],
  ] as const) {
    merged[field] = extreme(all(field), pick);
  }
  for (const field of SHARED) {
    if (legs.every((leg) => sameValue(leg.session[field], first[field]))) merged[field] = first[field];
  }

  const distance = num(merged, "totalDistance");
  const timer = num(merged, "totalTimerTime");
  if (distance !== undefined && timer) {
    merged.avgSpeed = distance / timer;
    merged.enhancedAvgSpeed = distance / timer;
  }
  merged.leftRightBalance = leftRightBalance(legs);
  merged.normalizedPower = normalizedPower(legs.flatMap((leg) => leg.records));

  // Both follow by definition from normalized power, threshold and time, as
  // long as one threshold applies and power covers every file.
  const threshold = num(merged, "thresholdPower");
  const normalized = num(merged, "normalizedPower");
  if (threshold && normalized !== undefined && timer && legs.every((leg) => samples(leg.records, "power").length > 0)) {
    const intensity = normalized / threshold;
    merged.intensityFactor = intensity;
    merged.trainingStressScore = (timer / 3600) * intensity ** 2 * 100;
  }
  return storable(MESG.SESSION, merged);
}

/** Percentage from the right leg, weighted by work. The top bit marks "right". */
function leftRightBalance(legs: Leg[]): number | undefined {
  const RIGHT = 0x8000;
  const PERCENT = 0x3fff;
  const items: Sample[] = [];
  for (const leg of legs) {
    const balance = num(leg.session, "leftRightBalance");
    const work = num(leg.session, "totalWork");
    if (balance === undefined) continue;
    if (!(balance & RIGHT) || !work) return undefined;
    items.push({ value: balance & PERCENT, seconds: work });
  }
  const mean = weightedMean(items);
  return mean === undefined ? undefined : Math.round(mean) | RIGHT;
}

export function totalsOf(session: FitFields, recordCount: number, lapCount: number, toDate: (time: number) => Date): Totals {
  const start = num(session, "startTime") ?? 0;
  const elapsedTime = num(session, "totalElapsedTime") ?? 0;
  const cadence = num(session, "avgCadence");
  return {
    start: toDate(start),
    end: toDate(start + elapsedTime),
    sport: num(session, "sport") ?? 0,
    subSport: num(session, "subSport"),
    distance: num(session, "totalDistance"),
    timerTime: num(session, "totalTimerTime") ?? 0,
    elapsedTime,
    averageSpeed: num(session, "enhancedAvgSpeed"),
    calories: num(session, "totalCalories"),
    ascent: num(session, "totalAscent"),
    descent: num(session, "totalDescent"),
    averageHeartRate: num(session, "avgHeartRate"),
    maxHeartRate: num(session, "maxHeartRate"),
    averagePower: num(session, "avgPower"),
    normalizedPower: num(session, "normalizedPower"),
    averageCadence: cadence === undefined ? undefined : cadence + (num(session, "avgFractionalCadence") ?? 0),
    recordCount,
    lapCount,
  };
}

/** Figures that some files have and others lack, so the total is partial. */
export function partialFigures(activities: Activity[]): (keyof Totals)[] {
  const figures = ["distance", "calories", "ascent", "averageHeartRate", "averagePower"] as const;
  return figures.filter((figure) => {
    const present = activities.filter((activity) => activity.totals[figure] !== undefined).length;
    return present > 0 && present < activities.length;
  });
}

import { num } from "./profile.ts";
import type { Activity, FitFields } from "./types.ts";

export type ProfileKind = "elevation" | "heartRate" | "power" | "speed";

/** What the interface draws for an activity. Small enough to pass around. */
export interface Trace {
  /** Degrees, in recorded order. Undefined without usable GPS data. */
  route: { latitude: number; longitude: number }[] | undefined;
  /** Values at even steps in time. */
  profiles: Partial<Record<ProfileKind, number[]>>;
}

const MAX_ROUTE_POINTS = 300;
const PROFILE_POINTS = 120;
/** Below this a route is GPS drift around one spot, not a line worth drawing. */
const MIN_ROUTE_METRES = 50;
const DEGREES_PER_SEMICIRCLE = 180 / 2 ** 31;
const METRES_PER_DEGREE = 111_320;

const PROFILE_FIELDS: Record<ProfileKind, string> = {
  elevation: "enhancedAltitude",
  heartRate: "heartRate",
  power: "power",
  speed: "enhancedSpeed",
};

export function traceOf(activity: Activity): Trace {
  const records = activity.legs.flatMap((leg) => leg.records);
  const profiles: Trace["profiles"] = {};
  for (const [kind, field] of Object.entries(PROFILE_FIELDS) as [ProfileKind, string][]) {
    const values = profile(records, field);
    if (values) profiles[kind] = values;
  }
  return { route: route(records), profiles };
}

function route(records: FitFields[]): Trace["route"] {
  const points: { latitude: number; longitude: number }[] = [];
  for (const record of records) {
    const latitude = num(record, "positionLat");
    const longitude = num(record, "positionLong");
    // Some devices write 0,0 until they have a fix.
    if (latitude === undefined || longitude === undefined || (latitude === 0 && longitude === 0)) continue;
    points.push({ latitude: latitude * DEGREES_PER_SEMICIRCLE, longitude: longitude * DEGREES_PER_SEMICIRCLE });
  }
  if (points.length < 2) return undefined;

  let [south, north, west, east] = [90, -90, 180, -180];
  for (const { latitude, longitude } of points) {
    south = Math.min(south, latitude);
    north = Math.max(north, latitude);
    west = Math.min(west, longitude);
    east = Math.max(east, longitude);
  }
  const width = (east - west) * Math.cos((((north + south) / 2) * Math.PI) / 180);
  if (Math.hypot(width, north - south) * METRES_PER_DEGREE < MIN_ROUTE_METRES) return undefined;

  if (points.length <= MAX_ROUTE_POINTS) return points;
  const step = (points.length - 1) / (MAX_ROUTE_POINTS - 1);
  return Array.from({ length: MAX_ROUTE_POINTS }, (_, index) => points[Math.round(index * step)]);
}

/** Averages a field over even time steps, carrying values over short gaps. */
function profile(records: FitFields[], field: string): number[] | undefined {
  const measured = records.flatMap((record) => {
    const value = num(record, field);
    const time = num(record, "timestamp");
    return value === undefined || time === undefined ? [] : [{ value, time }];
  });
  if (measured.length < 2) return undefined;
  const start = measured[0].time;
  const length = Math.max(1, measured[measured.length - 1].time - start);
  const steps = Math.min(PROFILE_POINTS, measured.length);
  const sums = new Array<number>(steps).fill(0);
  const counts = new Array<number>(steps).fill(0);
  for (const { value, time } of measured) {
    const step = Math.min(steps - 1, Math.floor(((time - start) / length) * steps));
    sums[step] += value;
    counts[step] += 1;
  }
  let previous = measured[0].value;
  return sums.map((total, step) => {
    if (counts[step] > 0) previous = total / counts[step];
    return previous;
  });
}

/**
 * Works out where each activity's line goes: side by side while they're
 * separate, and end to end once merged. No map tiles, only the shapes.
 */
import type { ActivityInfo } from "../engine/protocol.ts";
import type { ProfileKind } from "../fit/trace.ts";

export interface Point {
  x: number;
  y: number;
}

/** A line centred on its own origin, in metres or in profile units. */
export interface Line {
  id: string;
  points: Point[];
  width: number;
  height: number;
  /** Where the line's centre really is, in metres. */
  origin: Point;
}

export interface Placement {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
}

export interface Drawing {
  kind: "route" | ProfileKind | "mixed";
  lines: Line[];
}

const METRES_PER_DEGREE = 111_320;
const PROFILE_ORDER: ProfileKind[] = ["elevation", "heartRate", "power", "speed"];
/** Less climb than this makes a dull and mostly meaningless elevation line. */
const MIN_ELEVATION_RANGE = 10;
/** Longest gap drawn between routes, relative to their size. */
const MAX_JUMP = 0.18;
const PROFILE_GAP = 0.04;

function range(values: number[]): [min: number, max: number] {
  return values.reduce<[number, number]>(([min, max], value) => [Math.min(min, value), Math.max(max, value)], [
    Infinity,
    -Infinity,
  ]);
}

export function drawingFor(activities: ActivityInfo[]): Drawing {
  if (activities.every((activity) => activity.trace.route)) return { kind: "route", lines: routes(activities) };

  const kind = PROFILE_ORDER.find((candidate) => {
    const all = activities.map((activity) => activity.trace.profiles[candidate]);
    if (all.some((values) => !values)) return false;
    const [min, max] = range(all.flatMap((values) => values ?? []));
    return candidate === "elevation" ? max - min >= MIN_ELEVATION_RANGE : max > min;
  });
  const values = activities.map((activity) => {
    const { profiles } = activity.trace;
    return (kind ? profiles[kind] : PROFILE_ORDER.map((candidate) => profiles[candidate]).find(Boolean)) ?? [0, 0];
  });
  // One scale for all lines when they show the same thing.
  const shared = kind ? range(values.flat()) : undefined;
  return {
    kind: kind ?? "mixed",
    lines: activities.map(({ id, totals }, index) => {
      const [min, max] = shared ?? range(values[index]);
      const width = Math.max(1, totals.timerTime);
      const points = values[index].map((value, step) => ({
        x: (step / Math.max(1, values[index].length - 1) - 0.5) * width,
        y: max > min ? 0.5 - (value - min) / (max - min) : 0,
      }));
      return { id, points, width, height: 1, origin: { x: 0, y: 0 } };
    }),
  };
}

function routes(activities: ActivityInfo[]): Line[] {
  const latitude = activities[0]?.trace.route?.[0].latitude ?? 0;
  const shrink = Math.cos((latitude * Math.PI) / 180);
  return activities.map(({ id, trace }) => {
    const points = (trace.route ?? []).map((point) => ({
      x: point.longitude * shrink * METRES_PER_DEGREE,
      y: -point.latitude * METRES_PER_DEGREE,
    }));
    const [left, right] = range(points.map((point) => point.x));
    const [top, bottom] = range(points.map((point) => point.y));
    const [centreX, centreY] = [(left + right) / 2, (top + bottom) / 2];
    return {
      id,
      points: points.map(({ x, y }) => ({ x: x - centreX, y: y - centreY })),
      width: right - left,
      height: bottom - top,
      origin: { x: centreX, y: centreY },
    };
  });
}

/** One cell per activity, in rows that suit the shape of the space. */
export function separate(drawing: Drawing, width: number, height: number, padding: number): Placement[] {
  const { lines, kind } = drawing;
  const columns =
    lines.length <= 3 ? lines.length : Math.min(lines.length, Math.ceil(Math.sqrt((lines.length * width) / height)));
  const rows = Math.ceil(lines.length / columns);
  const [innerWidth, innerHeight] = [width - padding, height - padding];
  return lines.map((line, index) => {
    const row = Math.floor(index / columns);
    const inRow = row === rows - 1 ? lines.length - row * columns : columns;
    const [cellWidth, cellHeight] = [innerWidth / inRow, innerHeight / rows];
    const centre = {
      x: padding / 2 + cellWidth * ((index % columns) + 0.5),
      y: padding / 2 + cellHeight * (row + 0.5),
    };
    return { ...centre, ...fit(line, cellWidth - padding, cellHeight - padding, kind === "route") };
  });
}

function fit(size: { width: number; height: number }, width: number, height: number, keepShape: boolean) {
  const scaleX = Math.max(1, width) / Math.max(size.width, 1e-6);
  const scaleY = Math.max(1, height) / Math.max(size.height, 1e-6);
  return keepShape
    ? { scaleX: Math.min(scaleX, scaleY), scaleY: Math.min(scaleX, scaleY) }
    : { scaleX, scaleY: scaleY * 0.8 };
}

/** All lines as one, each starting where the last one ended. */
export function joined(drawing: Drawing, width: number, height: number, padding: number): Placement[] {
  const { lines, kind } = drawing;
  const isRoute = kind === "route";
  const centres = isRoute ? joinRoutes(lines) : joinProfiles(lines);
  const [left, right] = range(lines.flatMap((line, i) => [centres[i].x - line.width / 2, centres[i].x + line.width / 2]));
  const [top, bottom] = range(lines.flatMap((line, i) => [centres[i].y - line.height / 2, centres[i].y + line.height / 2]));
  const scale = fit({ width: right - left, height: bottom - top }, width - 2 * padding, height - 2 * padding, isRoute);
  return centres.map((centre) => ({
    x: width / 2 + (centre.x - (left + right) / 2) * scale.scaleX,
    y: height / 2 + (centre.y - (top + bottom) / 2) * scale.scaleY,
    ...scale,
  }));
}

function joinProfiles(lines: Line[]): Point[] {
  const gap = lines.reduce((total, line) => total + line.width, 0) * PROFILE_GAP;
  let edge = 0;
  return lines.map((line) => {
    const x = edge + line.width / 2;
    edge += line.width + gap;
    return { x, y: 0 };
  });
}

/**
 * Routes keep their true positions, except that a long transfer between two of
 * them is shortened. Otherwise a drive between rides would leave both as dots.
 */
function joinRoutes(lines: Line[]): Point[] {
  const origins = lines.map((line) => line.origin);
  const centres: Point[] = [origins[0]];
  for (let index = 1; index < lines.length; index++) {
    const [before, after] = [lines[index - 1], lines[index]];
    const end = before.points[before.points.length - 1];
    const start = after.points[0];
    const jump = {
      x: origins[index].x + start.x - origins[index - 1].x - end.x,
      y: origins[index].y + start.y - origins[index - 1].y - end.y,
    };
    const length = Math.hypot(jump.x, jump.y);
    const limit = Math.max(before.width, before.height, after.width, after.height) * MAX_JUMP;
    const shorten = length > limit ? limit / length : 1;
    centres.push({
      x: centres[index - 1].x + end.x + jump.x * shorten - start.x,
      y: centres[index - 1].y + end.y + jump.y * shorten - start.y,
    });
  }
  return centres;
}

export function place(point: Point, placement: Placement): Point {
  return { x: placement.x + point.x * placement.scaleX, y: placement.y + point.y * placement.scaleY };
}

export function pathData(points: Point[], share = 1): string {
  const count = share >= 1 ? points.length : Math.max(1, Math.ceil(points.length * share));
  let data = "";
  for (let index = 0; index < count; index++) {
    data += `${index === 0 ? "M" : "L"}${points[index].x.toFixed(1)} ${points[index].y.toFixed(1)}`;
  }
  return data;
}

import { describe, expect, it } from "vitest";
import type { ActivityInfo } from "../engine/protocol.ts";
import type { Trace } from "../fit/index.ts";
import { drawingFor, joined, pathData, place, separate } from "./geometry.ts";

const [WIDTH, HEIGHT, PADDING] = [360, 208, 20];

function info(id: string, trace: Partial<Trace>, timerTime = 600): ActivityInfo {
  return {
    id,
    fileName: `${id}.fit`,
    start: 0,
    end: 0,
    sport: "cycling",
    totals: { timerTime } as ActivityInfo["totals"],
    trace: { route: undefined, profiles: {}, ...trace },
  };
}

/** A straight line east along the 45th parallel. */
const route = (from: number, to: number) => ({
  route: Array.from({ length: 11 }, (_, step) => ({ latitude: 45, longitude: from + ((to - from) * step) / 10 })),
});

function draw(activities: ActivityInfo[], arrange: typeof joined) {
  const drawing = drawingFor(activities);
  const placements = arrange(drawing, WIDTH, HEIGHT, PADDING);
  return drawing.lines.map((line, index) => line.points.map((point) => place(point, placements[index])));
}

describe("routes", () => {
  it("meet where one ends and the next starts", () => {
    const [a, b] = draw([info("a", route(5, 5.1)), info("b", route(5.1, 5.3))], joined);
    expect(a[10].x).toBeCloseTo(b[0].x);
    expect(a[10].y).toBeCloseTo(b[0].y);
    expect(b[10].x - b[0].x).toBeCloseTo(2 * (a[10].x - a[0].x));
  });

  it("don't shrink to dots after a long transfer", () => {
    const [a, b] = draw([info("a", route(5, 5.1)), info("b", route(50, 50.1))], joined);
    expect(a[10].x - a[0].x).toBeGreaterThan(WIDTH / 3);
    expect(b[0].x - a[10].x).toBeGreaterThan(10);
  });

  it("stay inside the panel, apart from each other, for any number of files", () => {
    for (let count = 1; count <= 9; count++) {
      const activities = Array.from({ length: count }, (_, index) => info(`${index}`, route(index, index + 0.1)));
      for (const arrange of [separate, joined]) {
        for (const point of draw(activities, arrange).flat()) {
          expect(point.x).toBeGreaterThanOrEqual(0);
          expect(point.x).toBeLessThanOrEqual(WIDTH);
          expect(point.y).toBeGreaterThanOrEqual(0);
          expect(point.y).toBeLessThanOrEqual(HEIGHT);
        }
      }
    }
  });
});

describe("profiles", () => {
  it("replace routes when an activity has no GPS", () => {
    const activities = [
      info("outside", { ...route(5, 5.1), profiles: { elevation: [10, 90], heartRate: [100, 150] } }),
      info("inside", { profiles: { heartRate: [90, 160] } }),
    ];
    expect(drawingFor(activities).kind).toBe("heartRate");
  });

  it("skip a flat elevation", () => {
    const flat = { profiles: { elevation: [10, 12, 11], power: [100, 200, 150] } };
    expect(drawingFor([info("a", flat)]).kind).toBe("power");
  });

  it("cope with files that have nothing to draw in common", () => {
    const drawing = drawingFor([info("a", { profiles: { power: [1, 2] } }), info("b", {})]);
    expect(drawing.kind).toBe("mixed");
    expect(drawing.lines.flatMap((line) => line.points).every(({ x, y }) => Number.isFinite(x + y))).toBe(true);
  });

  it("take width in proportion to time once joined", () => {
    const profiles = { heartRate: [100, 120, 110] };
    const [a, b] = draw([info("a", { profiles }, 600), info("b", { profiles }, 1800)], joined);
    expect((b[2].x - b[0].x) / (a[2].x - a[0].x)).toBeCloseTo(3);
    expect(b[0].x).toBeGreaterThan(a[2].x);
  });
});

it("draws part of a line", () => {
  const points = [0, 1, 2, 3].map((x) => ({ x, y: 0 }));
  expect(pathData(points, 0.5)).toBe("M0.0 0.0L1.0 0.0");
  expect(pathData(points)).toMatch(/L3\.0 0\.0$/);
});

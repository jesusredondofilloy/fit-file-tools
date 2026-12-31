import { expect, it } from "vitest";
import { clock, distance, mergedFileName, span, speed, sportLabel } from "./format.ts";

it("formats durations", () => {
  expect(clock(59.6)).toBe("1:00");
  expect(clock(5045)).toBe("1:24:05");
  expect(clock(90_000)).toBe("25:00:00");
  expect(span(20)).toMatch(/^20/);
  expect(span(2 * 3600 + 5 * 60)).toMatch(/^2\D+5\D+$/);
  expect(span(3 * 86_400)).toMatch(/^3\D+$/);
});

it("switches to kilometres and to pace on foot", () => {
  expect(distance(950)).toEqual({ value: "950", unit: "m" });
  expect(distance(51_800).unit).toBe("km");
  expect(speed(1000 / 300, "running")).toEqual({ label: "Avg pace", value: "5:00", unit: "/km" });
  expect(speed(10, "cycling").unit).toBe("km/h");
});

it("names sports and files", () => {
  expect(sportLabel("crossCountrySkiing")).toBe("Cross country skiing");
  expect(mergedFileName(new Date(2026, 1, 7, 9).getTime(), "eBiking")).toBe("2026-02-07-e-biking-merged.fit");
});

import { Profile } from "@garmin/fitsdk";
import type { FitFields, FitValue } from "./types.ts";

export const MESG = Profile.MesgNum;

/** Values from `Profile.types`, which the module compares as numbers. */
export const FILE_TYPE_ACTIVITY = 4;
export const EVENT = { timer: 0, session: 8, lap: 9, activity: 26 } as const;
export const EVENT_TYPE = { start: 0, stop: 1, stopAll: 4, stopDisable: 8, stopDisableAll: 9 } as const;

const INTEGER_RANGE: Record<string, readonly [min: number, max: number]> = {
  // The largest value of each type means "no value" in FIT, so it's excluded.
  enum: [0, 0xfe],
  uint8: [0, 0xfe],
  sint8: [-0x80, 0x7e],
  uint16: [0, 0xfffe],
  sint16: [-0x8000, 0x7ffe],
  uint32: [0, 0xfffffffe],
  sint32: [-0x80000000, 0x7ffffffe],
};

export function messageName(num: number): string {
  return Profile.messages[num]?.name ?? `message ${num}`;
}

/**
 * Rounds computed values to what each field can hold, and leaves out any that
 * don't fit. The SDK's encoder truncates and wraps instead of complaining.
 */
export function storable(num: number, fields: FitFields): FitFields {
  const profile = new Map(Object.values(Profile.messages[num].fields).map((field) => [field.name, field]));
  const result: FitFields = {};
  for (const [name, value] of Object.entries(fields)) {
    const field = profile.get(name);
    if (!field || value === undefined || value === null) continue;
    const range = INTEGER_RANGE[field.baseType];
    if (typeof value !== "number" || !range) {
      result[name] = value;
      continue;
    }
    const scale = Array.isArray(field.scale) ? field.scale[0] : field.scale;
    const offset = Array.isArray(field.offset) ? field.offset[0] : field.offset;
    const raw = Math.round((value + offset) * scale);
    if (raw >= range[0] && raw <= range[1]) result[name] = raw / scale - offset;
  }
  return result;
}

/** Removes values the encoder rejects: NaN and infinities from float fields. */
export function withoutInvalidNumbers(fields: FitFields): FitFields {
  const result: FitFields = {};
  for (const [name, value] of Object.entries(fields)) {
    const cleaned = cleanValue(value);
    if (cleaned !== undefined && cleaned !== null) result[name] = cleaned;
  }
  return result;
}

function cleanValue(value: FitValue | undefined): FitValue | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (Array.isArray(value)) return value.map((item) => cleanValue(item) ?? null);
  if (value !== null && typeof value === "object") {
    const cleaned = withoutInvalidNumbers(value);
    return Object.keys(cleaned).length > 0 ? cleaned : undefined;
  }
  return value;
}

export function num(fields: FitFields, name: string): number | undefined {
  const value = fields[name];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function sameValue(a: unknown, b: unknown): boolean {
  return serialise(a) === serialise(b);
}

function serialise(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => (typeof item === "bigint" ? `${item}n` : item)) ?? "";
}

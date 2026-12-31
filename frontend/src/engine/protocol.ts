import type { FitErrorCode, Totals, Trace } from "../fit/index.ts";

/** One added file, as the interface sees it. The records stay in the worker. */
export interface ActivityInfo {
  id: string;
  fileName: string;
  /** Milliseconds since the Unix epoch. */
  start: number;
  end: number;
  /** The profile's name for the sport, such as `crossCountrySkiing`. */
  sport: string;
  totals: Totals;
  trace: Trace;
}

export interface Review {
  /** Activity ids in recorded order. */
  order: string[];
  overlaps: { first: string; second: string; seconds: number }[];
  mixedSports: boolean;
  /** Figures that only some of the activities have. */
  partial: (keyof Totals)[];
  sport: string;
  totals: Totals;
}

export interface Merged {
  bytes: Uint8Array<ArrayBuffer>;
  /** Optional messages left out because they couldn't be written. */
  leftOut: number;
}

export type Failure = FitErrorCode | "unknown";

export interface Calls {
  read: { input: { id: string; fileName: string; bytes: ArrayBuffer }; output: ActivityInfo };
  review: { input: { ids: string[] }; output: Review };
  merge: { input: { ids: string[] }; output: Merged };
  clear: { input: Record<string, never>; output: null };
}

export type Request = { [K in keyof Calls]: { call: number; type: K; input: Calls[K]["input"] } }[keyof Calls];
export type Response = { call: number; output: unknown } | { call: number; failure: Failure };

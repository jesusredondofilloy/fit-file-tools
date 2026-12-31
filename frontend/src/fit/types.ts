/** One field value as the Garmin SDK decodes it. Dates stay as FIT seconds. */
export type FitValue =
  | number
  | bigint
  | string
  | boolean
  | null
  | FitValue[]
  | { [developerFieldKey: string]: FitValue | undefined };

export type FitFields = { [field: string]: FitValue | undefined };

/** A decoded message, in the order it appeared in its file. */
export interface FitMessage {
  num: number;
  fields: FitFields;
}

/** One session of a source file together with the records recorded during it. */
export interface Leg {
  session: FitFields;
  records: FitFields[];
}

export interface Activity {
  fileName: string;
  /** Seconds since the FIT epoch. `end` can carry a fraction. */
  start: number;
  end: number;
  messages: FitMessage[];
  legs: Leg[];
  /** The figures for this file alone, using the same rules as a merge. */
  totals: Totals;
}

/** Figures shown in the interface. Undefined means the files don't say. */
export interface Totals {
  start: Date;
  end: Date;
  /** FIT sport number, see `Profile.types.sport`. */
  sport: number;
  subSport: number | undefined;
  /** Metres. */
  distance: number | undefined;
  /** Seconds. */
  timerTime: number;
  elapsedTime: number;
  /** Metres per second. */
  averageSpeed: number | undefined;
  calories: number | undefined;
  ascent: number | undefined;
  descent: number | undefined;
  averageHeartRate: number | undefined;
  maxHeartRate: number | undefined;
  averagePower: number | undefined;
  normalizedPower: number | undefined;
  averageCadence: number | undefined;
  recordCount: number;
  lapCount: number;
}

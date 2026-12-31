/**
 * Synthetic activities for tests. All of it is made up: this repository is
 * public, so real rides never belong here.
 */
import { CrcCalculator, Encoder, type Mesg } from "@garmin/fitsdk";
import { MESG } from "./profile.ts";
import type { FitFields } from "./types.ts";

/** FIT seconds, some time in 2026. */
export const T0 = 1_140_000_000;

export interface ActivityOptions {
  start?: number;
  /** Seconds, one record per second including both ends. */
  duration?: number;
  /** Metres per second. */
  speed?: number;
  sport?: number;
  serialNumber?: number;
  heartRate?: number | ((second: number) => number | undefined);
  power?: number | ((second: number) => number | undefined);
  cadence?: number;
  altitude?: (second: number) => number;
  gps?: boolean;
  distance?: boolean;
  laps?: number;
  /** Extra or replacement session fields. `null` writes no session at all. */
  session?: FitFields | null;
  record?: (second: number) => FitFields;
  /** Written after the header messages. */
  extra?: [num: number, fields: FitFields][];
  events?: boolean;
  fileType?: number;
}

export function buildActivity(options: ActivityOptions = {}): Uint8Array {
  const {
    start = T0,
    duration = 60,
    speed = 5,
    sport = 2,
    serialNumber = 1234,
    cadence = 80,
    gps = true,
    distance = true,
    laps = 1,
    session = {},
    events = true,
    fileType = 4,
  } = options;
  const at = (value: ActivityOptions["heartRate"], second: number) =>
    typeof value === "function" ? value(second) : value;
  const encoder = new Encoder();
  const write = (num: number, fields: FitFields) => encoder.onMesg(num, fields as Mesg);

  write(MESG.FILE_ID, { type: fileType, manufacturer: 1, product: 3121, serialNumber, timeCreated: start });
  write(MESG.FILE_CREATOR, { softwareVersion: 900 + (serialNumber % 10) });
  for (const [num, fields] of options.extra ?? []) write(num, fields);
  if (events) write(MESG.EVENT, { timestamp: start, event: 0, eventType: 0 });

  for (let second = 0; second <= duration; second++) {
    const heartRate = at(options.heartRate, second);
    const power = at(options.power, second);
    write(MESG.RECORD, {
      timestamp: start + second,
      ...(distance && { distance: second * speed, enhancedSpeed: speed }),
      ...(gps && { positionLat: 500_000_000 + (start - T0 + second) * 400, positionLong: -40_000_000 + second * 300 }),
      ...(heartRate !== undefined && { heartRate }),
      ...(power !== undefined && { power }),
      ...(options.cadence !== undefined && { cadence }),
      ...(options.altitude && { enhancedAltitude: options.altitude(second) }),
      ...options.record?.(second),
    });
  }

  if (events) write(MESG.EVENT, { timestamp: start + duration, event: 0, eventType: 9 });
  for (let lap = 0; lap < laps; lap++) {
    write(MESG.LAP, {
      messageIndex: lap,
      timestamp: start + (duration * (lap + 1)) / laps,
      startTime: start + (duration * lap) / laps,
      totalElapsedTime: duration / laps,
      totalTimerTime: duration / laps,
      ...(distance && { totalDistance: (duration * speed) / laps }),
      sport,
    });
  }
  if (session) {
    write(MESG.SESSION, {
      messageIndex: 0,
      timestamp: start + duration,
      startTime: start,
      sport,
      subSport: 0,
      event: 9,
      eventType: 1,
      totalElapsedTime: duration,
      totalTimerTime: duration,
      ...(distance && { totalDistance: duration * speed }),
      ...(typeof options.heartRate === "number" && { avgHeartRate: options.heartRate, maxHeartRate: options.heartRate }),
      ...(typeof options.power === "number" && { avgPower: options.power, maxPower: options.power }),
      firstLapIndex: 0,
      numLaps: laps,
      ...session,
    });
  }
  write(MESG.ACTIVITY, {
    timestamp: start + duration,
    localTimestamp: start + duration + 7200,
    totalTimerTime: duration,
    numSessions: 1,
    type: 0,
    event: 26,
    eventType: 1,
  });
  return encoder.close();
}

/** Wraps raw message bytes in a FIT header and checksum. */
export function rawFitFile(body: number[]): Uint8Array {
  const size = [0, 8, 16, 24].map((shift) => (body.length >> shift) & 0xff);
  const bytes = [14, 0x20, 0x08, 0x52, ...size, 0x2e, 0x46, 0x49, 0x54, 0, 0, ...body];
  const crc = CrcCalculator.calculateCRC(new Uint8Array(bytes), 0, bytes.length);
  return new Uint8Array([...bytes, crc & 0xff, crc >> 8]);
}

/** Adds raw message bytes to the end of an existing file. */
export function withRawMessages(file: Uint8Array, extra: number[]): Uint8Array {
  return rawFitFile([...file.slice(14, -2), ...extra]);
}

/**
 * A training_settings message whose only fields aren't in Garmin's public
 * profile, as real devices write it. The SDK can't encode one of these.
 */
export const UNDOCUMENTED_TRAINING_SETTINGS = [0x4f, 0, 0, 13, 0, 2, 200, 1, 0x02, 201, 2, 0x84, 0x0f, 1, 5, 0];

/**
 * Merges Garmin activity files into one. Runs anywhere JavaScript does: it has
 * no React or DOM dependencies.
 *
 * What happens to each message type
 * ---------------------------------
 * Rebuilt for the whole activity:
 *   session, activity      One of each. See summary.ts for the rules.
 *   time_in_zone           Session totals are added up when the zone limits
 *                          match; otherwise left out. Lap totals are kept.
 *
 * Taken from the earliest file:
 *   file_id, file_creator, sport
 *
 * Kept from every file, in time order:
 *   record                 Distance, accumulated power, total cycles and
 *                          calories carry on from the previous file.
 *   lap, length, split, segment_lap, set, exercise_title
 *                          Renumbered, along with the indexes pointing at them.
 *   event                  The end-of-session and end-of-activity markers stay
 *                          only in the last file. Each file ends with the timer
 *                          stopped, so the gap reads as a pause.
 *   device_info, device_aux_battery_info
 *                          Device indexes are reassigned so that each one means
 *                          the same device throughout. Battery readings keep
 *                          their own timestamps.
 *   climb_pro              Climbs are renumbered. The distance field is left
 *                          out because the profile doesn't say where it counts
 *                          from.
 *   dive_summary           Lap summaries only.
 *   field_description, developer_data_id and Connect IQ fields
 *                          Kept, with indexes reassigned where files clash.
 *                          Values are untouched: FIT doesn't say whether a
 *                          custom field is cumulative.
 *   Timestamped readings (HRV, weather, stress, jumps, motion sensors, ...)
 *                          See TIMED.
 *
 * Kept only if every file has exactly the same ones:
 *   Profile, device and zone settings. See SETTINGS.
 *
 * Left out, because it describes one file or nothing that can be combined:
 *   split_summary, max_met_data, tank_summary, training_settings, workout,
 *   workout_step, course, course_point, hr (already merged into the records)
 *   and any type not listed here. Also messages and fields missing from
 *   Garmin's public profile, which the SDK can neither read nor write.
 *
 * About training_settings: on Garmin devices it often holds only undocumented
 * fields. The SDK then decodes it as an empty message, and its encoder refuses
 * to write a message with no fields. The documented fields are the target of
 * one workout, so the whole type is left out.
 */
import { Decoder, Encoder, Stream } from "@garmin/fitsdk";
import type { DeveloperDataIdMesg, FieldDescriptionMesg, Mesg } from "@garmin/fitsdk";
import { FitError } from "./errors.ts";
import { EVENT, EVENT_TYPE, MESG, messageName, num, sameValue, withoutInvalidNumbers } from "./profile.ts";
import { fieldsOf, toDate } from "./read.ts";
import { mergeSessions, totalsOf } from "./summary.ts";
import type { Activity, FitFields, FitMessage, FitValue, Totals } from "./types.ts";

const SETTINGS = new Set<number>([
  MESG.DEVICE_SETTINGS,
  MESG.USER_PROFILE,
  MESG.HRM_PROFILE,
  MESG.SDM_PROFILE,
  MESG.BIKE_PROFILE,
  MESG.ZONES_TARGET,
  MESG.HR_ZONE,
  MESG.POWER_ZONE,
  MESG.SPEED_ZONE,
  MESG.CADENCE_ZONE,
  MESG.MET_ZONE,
  MESG.DIVE_SETTINGS,
  MESG.DIVE_GAS,
]);

const TIMED = new Set<number>([
  MESG.HRV,
  MESG.BEAT_INTERVALS,
  MESG.RAW_BBI,
  MESG.RESPIRATION_RATE,
  MESG.STRESS_LEVEL,
  MESG.SPO2_DATA,
  MESG.WEATHER_CONDITIONS,
  MESG.WEATHER_ALERT,
  MESG.GPS_METADATA,
  MESG.TIMESTAMP_CORRELATION,
  MESG.GYROSCOPE_DATA,
  MESG.ACCELEROMETER_DATA,
  MESG.MAGNETOMETER_DATA,
  MESG.BAROMETER_DATA,
  MESG.THREE_D_SENSOR_CALIBRATION,
  MESG.ONE_D_SENSOR_CALIBRATION,
  MESG.AVIATION_ATTITUDE,
  MESG.OBDII_DATA,
  MESG.NMEA_SENTENCE,
  MESG.TANK_UPDATE,
  MESG.JUMP,
]);

/** Kept once per distinct content, or once per file, and renumbered. */
const NUMBERED = new Set<number>([
  MESG.LAP,
  MESG.LENGTH,
  MESG.SPLIT,
  MESG.SEGMENT_LAP,
  MESG.SET,
  MESG.EXERCISE_TITLE,
]);

const REQUIRED = new Set<number>([MESG.FILE_ID, MESG.RECORD, MESG.LAP, MESG.SESSION, MESG.ACTIVITY]);

/** The low 12 bits of a message index are the index, the rest are flags. */
const INDEX_MASK = 0x0fff;

export interface Overlap {
  first: Activity;
  second: Activity;
  /** Seconds both activities cover. */
  seconds: number;
}

export interface MergePlan {
  /** The activities in the order they were recorded. */
  activities: Activity[];
  overlaps: Overlap[];
  /** True when the files have more than one sport between them. */
  mixedSports: boolean;
  /** What the merged activity will show. */
  totals: Totals;
}

export interface MergeResult {
  bytes: Uint8Array;
  totals: Totals;
  /** Optional messages that could not be written, by message type. */
  failed: { type: string; count: number }[];
}

export function planMerge(activities: Activity[]): MergePlan {
  const ordered = [...activities].sort((a, b) => a.start - b.start || a.end - b.end);
  const overlaps: Overlap[] = [];
  let longest = ordered[0];
  for (const activity of ordered.slice(1)) {
    // Start times are whole seconds, so ignore a fraction of one.
    const seconds = Math.min(Math.floor(longest.end), activity.end) - activity.start;
    if (Math.floor(longest.end) > activity.start || activity.start === longest.start) {
      overlaps.push({ first: longest, second: activity, seconds });
    }
    if (activity.end > longest.end) longest = activity;
  }
  const legs = ordered.flatMap((activity) => activity.legs);
  return {
    activities: ordered,
    overlaps,
    mixedSports: new Set(legs.map((leg) => leg.session.sport)).size > 1,
    totals: totalsOf(
      mergeSessions(legs),
      sum(ordered, (activity) => activity.totals.recordCount),
      sum(ordered, (activity) => activity.totals.lapCount),
      toDate,
    ),
  };
}

export function mergeActivities(activities: Activity[]): MergeResult {
  if (activities.length < 2) throw new FitError("too-few", "Merging needs at least two activities.");
  const plan = planMerge(activities);
  if (plan.overlaps.length > 0) {
    const { first, second } = plan.overlaps[0];
    throw new FitError("overlap", `${first.fileName} and ${second.fileName} overlap in time.`);
  }

  const { messages, developerFields } = combine(plan.activities);
  const { bytes, failed } = encode(messages, developerFields);
  verify(bytes, plan.totals);
  return { bytes, totals: plan.totals, failed };
}

interface DeveloperField {
  key: number;
  dataId: FitFields;
  description: FitFields;
}

function combine(activities: Activity[]): { messages: FitMessage[]; developerFields: DeveloperField[] } {
  const [first] = activities;
  const last = activities[activities.length - 1];
  const header: FitMessage[] = [MESG.FILE_ID, MESG.FILE_CREATOR, MESG.SPORT].flatMap((type) =>
    first.messages.filter((message) => message.num === type).slice(0, 1),
  );
  for (const type of SETTINGS) {
    const settings = first.messages.filter((message) => message.num === type);
    const shared = activities.every((activity) =>
      sameValue(fieldsOf(activity.messages, type), settings.map((message) => message.fields)),
    );
    if (shared) header.push(...settings);
  }

  const developer = new DeveloperFieldRegistry();
  const devices = new DeviceRegistry();
  const counters = new Map<number, number>();
  const exerciseTitles = new Set<string>();
  const carried = { distance: 0, accumulatedPower: 0, totalCycles: 0, calories: 0 };
  const caloriesAccumulate = activities.every((activity) => neverDecreases(activity, "calories"));
  let climbs = 0;

  const body: FitMessage[] = [];
  for (const activity of activities) {
    const developerKeys = developer.add(activity.messages);
    const deviceIndexes = devices.add(activity.messages);
    const indexes = numberMessages(activity.messages, counters, exerciseTitles);
    const offsets = { ...carried };
    if (!caloriesAccumulate) offsets.calories = 0;
    const restarts = distanceRestarts(activity);
    const messages: FitMessage[] = [];

    for (const message of activity.messages) {
      const { num: type } = message;
      const fields: FitFields = { ...message.fields };
      if (Object.keys(fields).length === 0 && !REQUIRED.has(type)) continue;

      if (type === MESG.RECORD) {
        const time = num(fields, "timestamp") ?? 0;
        const withinFile = restarts.reduce((base, restart) => (time >= restart.from ? restart.base : base), 0);
        const distance = num(fields, "distance");
        if (distance !== undefined) fields.distance = distance + withinFile + offsets.distance;
        for (const field of ["accumulatedPower", "totalCycles", "calories"] as const) {
          const value = num(fields, field);
          if (value !== undefined) fields[field] = value + offsets[field];
        }
        for (const field of ["distance", "accumulatedPower", "totalCycles", "calories"] as const) {
          carried[field] = Math.max(carried[field], num(fields, field) ?? 0);
        }
      } else if (NUMBERED.has(type)) {
        const index = indexes.get(message);
        if (index === undefined) continue;
        fields.messageIndex = index;
        // Workouts are left out, so a link to one of their steps leads nowhere.
        delete fields.wktStepIndex;
        relink(fields, "firstLengthIndex", MESG.LENGTH, indexes);
        relink(fields, "firstLapIndex", MESG.LAP, indexes);
      } else if (type === MESG.TIME_IN_ZONE || type === MESG.DIVE_SUMMARY) {
        if (fields.referenceMesg !== MESG.LAP) continue;
        relink(fields, "referenceIndex", MESG.LAP, indexes);
        if (fields.referenceIndex === undefined) continue;
      } else if (type === MESG.EVENT) {
        const marksEnd = fields.event === EVENT.session || fields.event === EVENT.activity;
        if (marksEnd && activity !== last) continue;
        if (fields.eventType === EVENT_TYPE.stopDisableAll && activity !== last) fields.eventType = EVENT_TYPE.stopAll;
      } else if (type === MESG.CLIMB_PRO) {
        const climb = num(fields, "climbNumber");
        if (climb !== undefined) fields.climbNumber = climb + climbs;
        delete fields.currentDist;
      } else if (type !== MESG.DEVICE_INFO && type !== MESG.DEVICE_AUX_BATTERY_INFO && !TIMED.has(type)) {
        continue;
      }

      const deviceIndex = num(fields, "deviceIndex");
      if (deviceIndex !== undefined) fields.deviceIndex = deviceIndexes.get(deviceIndex) ?? deviceIndex;
      remapDeveloperFields(fields, developerKeys);
      messages.push({ num: type, fields });
    }

    // A file with a distance in its summary only, such as an indoor session.
    if (!activity.legs.some((leg) => leg.records.some((record) => num(record, "distance") !== undefined))) {
      carried.distance += activity.totals.distance ?? 0;
    }
    climbs += Math.max(0, ...fieldsOf(activity.messages, MESG.CLIMB_PRO).map((climb) => num(climb, "climbNumber") ?? 0));
    appendAll(body, withTimerEvents(messages, activity));
  }

  const session = mergeSessions(activities.flatMap((activity) => activity.legs));
  session.numLaps = counters.get(MESG.LAP) ?? 0;
  const summary: FitMessage[] = [
    ...zoneTotals(activities, num(session, "timestamp") ?? 0),
    { num: MESG.SESSION, fields: session },
    { num: MESG.ACTIVITY, fields: activityMessage(activities, session) },
  ];
  return {
    messages: [...header, ...developer.messages(), ...body, ...summary],
    developerFields: developer.fields,
  };
}

/** Gives numbered messages new indexes that continue from file to file. */
function numberMessages(
  messages: FitMessage[],
  counters: Map<number, number>,
  exerciseTitles: Set<string>,
): Map<FitMessage | string, number> {
  const indexes = new Map<FitMessage | string, number>();
  const seen = new Map<number, number>();
  for (const message of messages) {
    const type = message.num;
    if (!NUMBERED.has(type)) continue;
    if (type === MESG.EXERCISE_TITLE) {
      const { exerciseCategory, exerciseName, wktStepName } = message.fields;
      const content = JSON.stringify([exerciseCategory, exerciseName, wktStepName]);
      if (exerciseTitles.has(content)) continue;
      exerciseTitles.add(content);
    }
    const position = seen.get(type) ?? 0;
    seen.set(type, position + 1);
    const next = counters.get(type) ?? 0;
    counters.set(type, next + 1);
    indexes.set(message, next);
    indexes.set(indexKey(type, (num(message.fields, "messageIndex") ?? position) & INDEX_MASK), next);
  }
  return indexes;
}

function indexKey(type: number, index: number): string {
  return `${type}:${index}`;
}

/** Points an index field at the same message under its new number. */
function relink(fields: FitFields, field: string, type: number, indexes: Map<FitMessage | string, number>): void {
  const index = num(fields, field);
  if (index === undefined) return;
  fields[field] = indexes.get(indexKey(type, index & INDEX_MASK));
}

/**
 * In a multisport file the distance can restart with each session. Returns
 * what to add from each restart on.
 */
function distanceRestarts(activity: Activity): { from: number; base: number }[] {
  const restarts: { from: number; base: number }[] = [];
  let base = 0;
  let previous = 0;
  for (const leg of activity.legs) {
    const distances = leg.records.map((record) => num(record, "distance")).filter((value) => value !== undefined);
    if (distances.length === 0) continue;
    if (distances[0] + base < previous) {
      base = previous;
      restarts.push({ from: num(leg.session, "startTime") ?? 0, base });
    }
    previous = distances[distances.length - 1] + base;
  }
  return restarts;
}

/** Record calories count up on most devices, but the profile doesn't say so. */
function neverDecreases(activity: Activity, field: string): boolean {
  let previous = -Infinity;
  for (const record of fieldsOf(activity.messages, MESG.RECORD)) {
    const value = num(record, field);
    if (value === undefined) continue;
    if (value < previous) return false;
    previous = value;
  }
  return true;
}

/** Makes sure the timer starts and stops with the file, adding events if not. */
function withTimerEvents(messages: FitMessage[], activity: Activity): FitMessage[] {
  const timer = messages.filter(({ num: type, fields }) => type === MESG.EVENT && fields.event === EVENT.timer);
  const result = [...messages];
  const event = (eventType: number, timestamp: number): FitMessage => ({
    num: MESG.EVENT,
    fields: { timestamp, event: EVENT.timer, eventType, eventGroup: 0 },
  });
  if (timer[0]?.fields.eventType !== EVENT_TYPE.start) result.unshift(event(EVENT_TYPE.start, activity.start));
  const lastEvent = timer[timer.length - 1]?.fields.eventType;
  if (lastEvent === undefined || lastEvent === EVENT_TYPE.start) {
    result.push(event(EVENT_TYPE.stopAll, Math.floor(activity.end)));
  }
  return result;
}

function activityMessage(activities: Activity[], session: FitFields): FitFields {
  const source = (activity: Activity) => fieldsOf(activity.messages, MESG.ACTIVITY)[0] ?? {};
  const timestamp = num(session, "timestamp") ?? 0;
  const latest = source(activities[activities.length - 1]);
  const localTime = num(latest, "localTimestamp");
  const time = num(latest, "timestamp");
  return {
    timestamp,
    totalTimerTime: session.totalTimerTime,
    localTimestamp: localTime !== undefined && time !== undefined ? timestamp + localTime - time : undefined,
    numSessions: 1,
    type: 0,
    event: EVENT.activity,
    eventType: EVENT_TYPE.stop,
  };
}

const ZONES = [
  { time: "timeInHrZone", limits: ["hrZoneHighBoundary", "hrCalcType", "maxHeartRate", "restingHeartRate", "thresholdHeartRate"] },
  { time: "timeInPowerZone", limits: ["powerZoneHighBoundary", "pwrCalcType", "functionalThresholdPower"] },
  { time: "timeInSpeedZone", limits: ["speedZoneHighBoundary"] },
  { time: "timeInCadenceZone", limits: ["cadenceZoneHighBondary"] },
];

/** Adds up the time spent in each zone, if the files agree on the zones. */
function zoneTotals(activities: Activity[], timestamp: number): FitMessage[] {
  const sources = activities.map((activity) =>
    fieldsOf(activity.messages, MESG.TIME_IN_ZONE).filter((zones) => zones.referenceMesg === MESG.SESSION),
  );
  const fields: FitFields = {};
  for (const { time, limits } of ZONES) {
    const withZone = sources.flat().filter((zones) => Array.isArray(zones[time]));
    // One missing file would make this look complete when it isn't.
    if (withZone.length === 0 || sources.some((zones) => !zones.some((zone) => Array.isArray(zone[time])))) continue;
    const [reference] = withZone;
    const times = withZone.map((zones) => zones[time] as FitValue[]);
    const comparable =
      Array.isArray(reference[limits[0]]) &&
      withZone.every((zones) => limits.every((limit) => sameValue(zones[limit], reference[limit]))) &&
      times.every((values) => values.length === times[0].length);
    if (!comparable) continue;
    fields[time] = times[0].map((_, zone) => sum(times, (values) => Number(values[zone] ?? 0)));
    for (const limit of limits) fields[limit] = reference[limit];
  }
  if (Object.keys(fields).length === 0) return [];
  return [{ num: MESG.TIME_IN_ZONE, fields: { timestamp, referenceMesg: MESG.SESSION, referenceIndex: 0, ...fields } }];
}

/** Gives each physical device one index across all files. */
class DeviceRegistry {
  private readonly byIdentity = new Map<string, number>();
  private readonly used = new Set<number>();

  /** Returns this file's device indexes mapped to the merged ones. */
  add(messages: FitMessage[]): Map<number, number> {
    const devices = new Map<number, FitFields>();
    for (const info of fieldsOf(messages, MESG.DEVICE_INFO)) {
      const index = num(info, "deviceIndex");
      if (index !== undefined) devices.set(index, { ...info, ...devices.get(index) });
    }
    const mapping = new Map<number, number>();
    for (const [index, info] of devices) {
      const identity = JSON.stringify(
        info.serialNumber
          ? [info.manufacturer, info.serialNumber, info.deviceType]
          : [info.manufacturer, info.product, info.deviceType, info.antDeviceNumber, info.sourceType, index],
      );
      let assigned = this.byIdentity.get(identity);
      if (assigned === undefined) {
        assigned = index;
        for (let candidate = 1; this.used.has(assigned); candidate++) assigned = candidate;
        this.byIdentity.set(identity, assigned);
        this.used.add(assigned);
      }
      mapping.set(index, assigned);
    }
    return mapping;
  }
}

/** Combines the Connect IQ field definitions of all files. */
class DeveloperFieldRegistry {
  readonly fields: DeveloperField[] = [];
  private readonly dataIds: FitFields[] = [];

  /** Returns this file's developer field keys mapped to the merged ones. */
  add(messages: FitMessage[]): Map<string, number> {
    const mapping = new Map<string, number>();
    const dataIds = new Map<number, FitFields>();
    for (const { num: type, fields } of messages) {
      const sourceIndex = num(fields, "developerDataIndex");
      if (sourceIndex === undefined) continue;
      if (type === MESG.DEVELOPER_DATA_ID) dataIds.set(sourceIndex, fields);
      if (type !== MESG.FIELD_DESCRIPTION) continue;
      const source = dataIds.get(sourceIndex);
      const { key, ...description } = fields;
      if (source) mapping.set(String(key), this.register(source, description));
    }
    return mapping;
  }

  messages(): FitMessage[] {
    return [
      ...this.dataIds.map((fields) => ({ num: MESG.DEVELOPER_DATA_ID, fields })),
      ...this.fields.map(({ description }) => ({ num: MESG.FIELD_DESCRIPTION, fields: description })),
    ];
  }

  private register(source: FitFields, description: FitFields): number {
    // The same app keeps its index unless it now uses a field number for
    // something else, in which case it's registered a second time.
    const candidates = this.dataIds.filter((dataId) =>
      sameValue({ ...dataId, developerDataIndex: 0 }, { ...source, developerDataIndex: 0 }),
    );
    for (const dataId of candidates) {
      const wanted: FitFields = { ...description, developerDataIndex: dataId.developerDataIndex };
      const existing = this.fields.find(
        (field) =>
          field.dataId === dataId && field.description.fieldDefinitionNumber === description.fieldDefinitionNumber,
      );
      if (!existing) return this.create(dataId, wanted);
      if (sameValue(sorted(existing.description), sorted(wanted))) return existing.key;
    }
    const dataId: FitFields = { ...source, developerDataIndex: this.dataIds.length };
    this.dataIds.push(dataId);
    return this.create(dataId, { ...description, developerDataIndex: dataId.developerDataIndex });
  }

  private create(dataId: FitFields, description: FitFields): number {
    const key = this.fields.length;
    this.fields.push({ key, dataId, description });
    return key;
  }
}

function sorted(fields: FitFields): [string, FitValue | undefined][] {
  return Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1));
}

function remapDeveloperFields(fields: FitFields, keys: Map<string, number>): void {
  const source = fields.developerFields;
  if (source === null || typeof source !== "object" || Array.isArray(source)) return;
  const remapped: { [key: string]: FitValue | undefined } = {};
  for (const [key, value] of Object.entries(source)) {
    const target = keys.get(key);
    if (target !== undefined) remapped[target] = value;
  }
  fields.developerFields = remapped;
}

/**
 * Writes the messages. When the SDK's encoder rejects one, part of it is
 * already in the output, so the file is started again without it.
 */
function encode(messages: FitMessage[], developerFields: DeveloperField[]): Pick<MergeResult, "bytes" | "failed"> {
  const rejected = new Set<FitMessage>();
  for (;;) {
    const encoder = new Encoder();
    for (const { key, dataId, description } of developerFields) {
      encoder.addDeveloperField(
        key,
        dataId as unknown as DeveloperDataIdMesg,
        description as unknown as FieldDescriptionMesg,
      );
    }
    const before = rejected.size;
    for (const message of messages) {
      if (rejected.has(message)) continue;
      try {
        encoder.onMesg(message.num, withoutInvalidNumbers(message.fields) as Mesg);
      } catch (error) {
        if (REQUIRED.has(message.num)) {
          throw new FitError("write-failed", `Couldn't write a ${messageName(message.num)} message.`, error);
        }
        rejected.add(message);
      }
    }
    if (rejected.size === before) {
      const counts = new Map<string, number>();
      for (const { num: type } of rejected) counts.set(messageName(type), (counts.get(messageName(type)) ?? 0) + 1);
      return { bytes: encoder.close(), failed: [...counts].map(([type, count]) => ({ type, count })) };
    }
  }
}

/** Reads the result back and checks that nothing essential went missing. */
function verify(bytes: Uint8Array, expected: Totals): void {
  const counts = new Map<number, number>();
  const decoder = new Decoder(Stream.fromByteArray(bytes));
  const intact = decoder.checkIntegrity();
  const { errors } = decoder.read({
    mesgListener: (type) => counts.set(type, (counts.get(type) ?? 0) + 1),
    mergeHeartRates: false,
  });
  const complete =
    (counts.get(MESG.RECORD) ?? 0) === expected.recordCount &&
    (counts.get(MESG.LAP) ?? 0) === expected.lapCount &&
    counts.get(MESG.FILE_ID) === 1 &&
    counts.get(MESG.SESSION) === 1 &&
    counts.get(MESG.ACTIVITY) === 1;
  if (!intact || errors.length > 0 || !complete) {
    throw new FitError("write-failed", "The merged file failed its check.", errors[0]);
  }
}

function sum<T>(items: T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

/** `push(...items)` overflows the stack with a long ride's worth of records. */
function appendAll<T>(target: T[], items: T[]): void {
  for (const item of items) target.push(item);
}

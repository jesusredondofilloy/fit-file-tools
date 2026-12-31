import { Decoder, Stream, Utils } from "@garmin/fitsdk";
import { FitError } from "./errors.ts";
import { FILE_TYPE_ACTIVITY, MESG, num } from "./profile.ts";
import { completeSession, legEnd, legStart, mergeSessions, totalsOf } from "./summary.ts";
import type { Activity, FitFields, FitMessage, Leg } from "./types.ts";

export function toDate(fitSeconds: number): Date {
  return new Date(fitSeconds * 1000 + Utils.FIT_EPOCH_MS);
}

export function fieldsOf(messages: FitMessage[], num: number): FitFields[] {
  return messages.filter((message) => message.num === num).map((message) => message.fields);
}

/** Decodes and checks one file. Throws a FitError if it isn't a usable activity. */
export function readActivity(bytes: Uint8Array, fileName: string): Activity {
  const messages = decode(bytes);

  const fileType = num(fieldsOf(messages, MESG.FILE_ID)[0] ?? {}, "type");
  if (fileType !== FILE_TYPE_ACTIVITY) {
    throw new FitError("not-activity", `${fileName} is a FIT file, but not an activity (type ${fileType ?? "missing"}).`);
  }

  const records = fieldsOf(messages, MESG.RECORD);
  const sessions = fieldsOf(messages, MESG.SESSION).filter((session) => Object.keys(session).length > 0);
  const laps = fieldsOf(messages, MESG.LAP);
  if (records.length === 0 && sessions.length === 0) {
    throw new FitError("empty", `${fileName} has no recorded data.`);
  }

  const legs = splitIntoLegs(sessions, records, laps, fieldsOf(messages, MESG.EVENT));
  const start = Math.min(legStart(legs[0]), num(records[0] ?? {}, "timestamp") ?? Infinity);
  const end = legs.reduce((latest, leg) => Math.max(latest, legEnd(leg)), start);
  if (start <= 0) throw new FitError("damaged", `${fileName} has no start time.`);

  return {
    fileName,
    start,
    end,
    messages,
    legs,
    totals: totalsOf(mergeSessions(legs), records.length, laps.length, toDate),
  };
}

/** Reads every message in file order. */
export function decode(bytes: Uint8Array): FitMessage[] {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) throw new FitError("zip", "This is a ZIP file.");

  const stream = Stream.fromByteArray(bytes);
  if (!Decoder.isFIT(stream)) throw new FitError("not-fit", "This isn't a FIT file.");

  let { messages, errors } = readMessages(bytes, true);
  // A faulty `hr` message only affects heart rate. Read the rest without it.
  if (errors.length > 0) ({ messages, errors } = readMessages(bytes, false));
  if (errors.length > 0) {
    if (errors[0].message.includes("compressed timestamp")) {
      throw new FitError("unsupported", "This file uses compressed timestamps.", errors[0]);
    }
    throw new FitError("damaged", "This file is damaged or incomplete.", errors[0]);
  }

  for (const { num, fields } of messages) {
    if (num === MESG.RECORD) useExpandedFields(fields);
  }
  return messages;
}

function readMessages(bytes: Uint8Array, mergeHeartRates: boolean): { messages: FitMessage[]; errors: Error[] } {
  const messages: FitMessage[] = [];
  const { errors } = new Decoder(Stream.fromByteArray(bytes)).read({
    mergeHeartRates,
    // Numbers instead of names and Dates, so nothing is lost on the way back
    // through the encoder. This collects the SDK's own objects because it adds
    // heart rate from `hr` messages (chest straps used for swimming) to the
    // records after the last message.
    convertTypesToStrings: false,
    convertDateTimesToDates: false,
    mesgListener: (num, message) => messages.push({ num, fields: message as unknown as FitFields }),
  });
  return { messages, errors };
}

/**
 * Drops packed fields whose values the SDK has already unpacked. They count up
 * and wrap within one file, so a reader would misread them after a merge.
 */
function useExpandedFields(record: FitFields): void {
  delete record.compressedSpeedDistance;
  delete record.compressedAccumulatedPower;
  if (record.totalCycles !== undefined) delete record.cycles;
}

function splitIntoLegs(sessions: FitFields[], records: FitFields[], laps: FitFields[], events: FitFields[]): Leg[] {
  if (sessions.length <= 1) {
    return [{ session: completeSession(sessions[0] ?? {}, records, laps, events, true), records }];
  }
  const ordered = [...sessions].sort((a, b) => (num(a, "startTime") ?? 0) - (num(b, "startTime") ?? 0));
  return ordered.map((session, index) => {
    const from = index === 0 ? -Infinity : (num(session, "startTime") ?? -Infinity);
    const next = ordered[index + 1];
    const to = next ? (num(next, "startTime") ?? Infinity) : Infinity;
    const own = records.filter((record) => {
      const time = num(record, "timestamp") ?? 0;
      return time >= from && time < to;
    });
    return { session: completeSession(session, own, laps, events, false), records: own };
  });
}

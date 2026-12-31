export type FitErrorCode =
  /** Not a FIT file at all. */
  | "not-fit"
  /** A ZIP, which is what Garmin Connect's "Export original" downloads. */
  | "zip"
  /** FIT, but truncated, failing its checksum or otherwise undecodable. */
  | "damaged"
  /** Valid FIT using compressed timestamps, which the SDK can't decode. */
  | "unsupported"
  /** Valid FIT, but a course, workout, settings file and so on. */
  | "not-activity"
  /** An activity with no records and no session. */
  | "empty"
  | "too-few"
  | "overlap"
  /** The merged file could not be written or failed its own check. */
  | "write-failed";

export class FitError extends Error {
  readonly code: FitErrorCode;

  constructor(code: FitErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "FitError";
    this.code = code;
  }
}

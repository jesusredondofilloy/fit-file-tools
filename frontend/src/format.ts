/** Formatting in the device's own locale and time zone, always metric. */

const formatters = new Map<string, Intl.NumberFormat>();

function number(value: number, digits = 0, unit?: string): string {
  const key = `${digits}:${unit ?? ""}`;
  let formatter = formatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      ...(unit && { style: "unit", unit, unitDisplay: "short" }),
    });
    formatters.set(key, formatter);
  }
  return formatter.format(value);
}

/** A figure with its unit apart, so the unit can be set smaller. */
export interface Figure {
  value: string;
  unit: string;
}

export function distance(metres: number): Figure {
  if (metres < 1000) return { value: number(metres), unit: "m" };
  return { value: number(metres / 1000, metres < 100_000 ? 2 : 1), unit: "km" };
}

export function whole(value: number, unit: string): Figure {
  return { value: number(value), unit };
}

const PACE_SPORTS = new Set(["running", "walking", "hiking"]);

export function speed(metresPerSecond: number, sport: string): Figure & { label: string } {
  if (PACE_SPORTS.has(sport) && metresPerSecond > 0) {
    return { label: "Avg pace", value: clock(1000 / metresPerSecond), unit: "/km" };
  }
  return { label: "Avg speed", value: number(metresPerSecond * 3.6, 1), unit: "km/h" };
}

/** 1:24:05, or 24:05 under an hour. */
export function clock(seconds: number): string {
  const total = Math.round(seconds);
  const [hours, minutes, rest] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  const pad = (part: number) => String(part).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${minutes}:${pad(rest)}`;
}

/** A length of time in its two largest units: "2 hr 5 min", "3 days 4 hr". */
export function span(seconds: number): string {
  if (seconds < 60) return number(Math.max(1, Math.round(seconds)), 0, "second");
  const total = Math.round(seconds / 60);
  const [days, hours, minutes] = [Math.floor(total / 1440), Math.floor(total / 60) % 24, total % 60];
  const parts: [number, string][] = days > 0 ? [[days, "day"], [hours, "hour"]] : [[hours, "hour"], [minutes, "minute"]];
  return parts
    .filter(([value]) => value > 0)
    .map(([value, unit]) => number(value, 0, unit))
    .join(" ");
}

export function dateTime(time: number): string {
  const sameYear = new Date(time).getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(!sameYear && { year: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  }).format(time);
}

/** `crossCountrySkiing` becomes "Cross country skiing". */
export function sportLabel(sport: string): string {
  if (sport === "generic") return "Activity";
  if (sport === "hiit") return "HIIT";
  if (sport === "eBiking") return "E-biking";
  const words = sport.replace(/([A-Z])/g, " $1").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function list(items: string[], type: "conjunction" | "disjunction" = "conjunction"): string {
  // Joined in English, like the sentences around it.
  return new Intl.ListFormat("en", { type }).format(items);
}

export function mergedFileName(start: number, sport: string): string {
  const date = new Date(start);
  const pad = (part: number) => String(part).padStart(2, "0");
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day}-${sportLabel(sport).toLowerCase().replace(/\s+/g, "-")}-merged.fit`;
}

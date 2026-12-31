import type { Totals } from "../fit/index.ts";
import { clock, distance, speed, whole, type Figure } from "../format.ts";

interface Props {
  totals: Totals;
  sport: string;
  /** Before the merge, only the figures worth checking. */
  brief: boolean;
}

/** The figures the merged activity will have, or has. */
export function Summary({ totals, sport, brief }: Props) {
  const main: [string, Figure][] = [["Time", { value: clock(totals.timerTime), unit: "" }]];
  if (totals.distance) main.unshift(["Distance", distance(totals.distance)]);

  const details: [string, Figure][] = [["Elapsed", { value: clock(totals.elapsedTime), unit: "" }]];
  const add = (label: string, value: number | undefined, unit: string, extra = false) => {
    if (value !== undefined && !(brief && extra)) details.push([label, whole(value, unit)]);
  };
  if (totals.averageSpeed) {
    const { label, ...figure } = speed(totals.averageSpeed, sport);
    details.push([label, figure]);
  }
  add("Calories", totals.calories, "kcal");
  add("Ascent", totals.ascent, "m");
  add("Descent", totals.descent, "m", true);
  add("Avg heart rate", totals.averageHeartRate, "bpm");
  add("Max heart rate", totals.maxHeartRate, "bpm", true);
  add("Avg power", totals.averagePower, "W");
  add("Norm. power", totals.normalizedPower, "W", true);

  return (
    <section className="summary" aria-labelledby="summary-title">
      <h2 id="summary-title" className={brief ? undefined : "visually-hidden"}>Merged activity</h2>
      <dl className="summary-main">{main.map(figure)}</dl>
      <dl className="summary-details">{details.map(figure)}</dl>
    </section>
  );
}

function figure([label, { value, unit }]: [string, Figure]) {
  return (
    <div key={label}>
      <dt>{label}</dt>
      <dd>
        {value}
        {unit && <span className="unit"> {unit}</span>}
      </dd>
    </div>
  );
}

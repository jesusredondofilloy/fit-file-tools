import add from "@material-symbols/svg-400/rounded/add.svg?raw";
import check from "@material-symbols/svg-400/rounded/check_circle.svg?raw";
import close from "@material-symbols/svg-400/rounded/close.svg?raw";
import bike from "@material-symbols/svg-400/rounded/directions_bike.svg?raw";
import run from "@material-symbols/svg-400/rounded/directions_run.svg?raw";
import walk from "@material-symbols/svg-400/rounded/directions_walk.svg?raw";
import ski from "@material-symbols/svg-400/rounded/downhill_skiing.svg?raw";
import download from "@material-symbols/svg-400/rounded/download.svg?raw";
import ebike from "@material-symbols/svg-400/rounded/electric_bike.svg?raw";
import error from "@material-symbols/svg-400/rounded/error.svg?raw";
import exercise from "@material-symbols/svg-400/rounded/exercise.svg?raw";
import gym from "@material-symbols/svg-400/rounded/fitness_center.svg?raw";
import hike from "@material-symbols/svg-400/rounded/hiking.svg?raw";
import info from "@material-symbols/svg-400/rounded/info.svg?raw";
import kayak from "@material-symbols/svg-400/rounded/kayaking.svg?raw";
import lock from "@material-symbols/svg-400/rounded/lock.svg?raw";
import more from "@material-symbols/svg-400/rounded/more_vert.svg?raw";
import swim from "@material-symbols/svg-400/rounded/pool.svg?raw";
import row from "@material-symbols/svg-400/rounded/rowing.svg?raw";
import warning from "@material-symbols/svg-400/rounded/warning.svg?raw";

const GITHUB = `<svg viewBox="0 0 24 24"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55 0-.27-.01-1.18-.02-2.14-3.2.7-3.88-1.36-3.88-1.36-.52-1.32-1.28-1.67-1.28-1.67-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.71 1.26 3.37.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.04 11.04 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.42-2.69 5.39-5.26 5.68.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.67.8.55 4.56-1.52 7.85-5.83 7.85-10.91C23.5 5.65 18.35.5 12 .5z"/></svg>`;

const ICONS = { add, check, close, download, error, info, lock, more, warning, github: GITHUB };

const SPORTS: Record<string, string> = {
  cycling: bike,
  eBiking: ebike,
  running: run,
  walking: walk,
  hiking: hike,
  mountaineering: hike,
  swimming: swim,
  rowing: row,
  kayaking: kayak,
  paddling: kayak,
  canoeing: kayak,
  alpineSkiing: ski,
  crossCountrySkiing: ski,
  snowboarding: ski,
  training: gym,
  fitnessEquipment: gym,
};

/** Decorative: the text or label next to it carries the meaning. */
export function Icon({ name, slot }: { name: keyof typeof ICONS; slot?: string }) {
  return <Svg markup={ICONS[name]} slot={slot} />;
}

export function SportIcon({ sport }: { sport: string }) {
  return <Svg markup={SPORTS[sport] ?? exercise} />;
}

function Svg({ markup, slot }: { markup: string; slot?: string }) {
  return <span className="icon" slot={slot} aria-hidden="true" dangerouslySetInnerHTML={{ __html: markup }} />;
}

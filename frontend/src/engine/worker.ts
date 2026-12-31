/** Runs the FIT work off the main thread, so long rides don't freeze the app. */
import { Profile } from "@garmin/fitsdk";
import { FitError, mergeActivities, partialFigures, planMerge, readActivity, traceOf, type Activity } from "../fit/index.ts";
import type { ActivityInfo, Merged, Request, Response, Review } from "./protocol.ts";

const activities = new Map<string, Activity>();

function find(ids: string[]): Activity[] {
  return ids.map((id) => activities.get(id)).filter((activity) => activity !== undefined);
}

function sportName(sport: number): string {
  return Profile.types.sport[sport] ?? "generic";
}

function handle(request: Request): ActivityInfo | Review | Merged | null {
  switch (request.type) {
    case "read": {
      const { id, fileName, bytes } = request.input;
      const activity = readActivity(new Uint8Array(bytes), fileName);
      activities.set(id, activity);
      const { totals } = activity;
      return {
        id,
        fileName,
        start: totals.start.getTime(),
        end: totals.end.getTime(),
        sport: sportName(totals.sport),
        totals,
        trace: traceOf(activity),
      };
    }
    case "review": {
      const plan = planMerge(find(request.input.ids));
      const idOf = new Map([...activities].map(([id, activity]) => [activity, id]));
      const id = (activity: Activity) => idOf.get(activity) ?? "";
      return {
        order: plan.activities.map(id),
        overlaps: plan.overlaps.map(({ first, second, seconds }) => ({ first: id(first), second: id(second), seconds })),
        mixedSports: plan.mixedSports,
        partial: partialFigures(plan.activities),
        sport: sportName(plan.totals.sport),
        totals: plan.totals,
      };
    }
    case "merge": {
      const { bytes, failed } = mergeActivities(find(request.input.ids));
      return { bytes: new Uint8Array(bytes), leftOut: failed.reduce((total, { count }) => total + count, 0) };
    }
    case "clear":
      activities.clear();
      return null;
  }
}

self.addEventListener("message", (event: MessageEvent<Request>) => {
  const { call } = event.data;
  let response: Response;
  try {
    response = { call, output: handle(event.data) };
  } catch (error) {
    response = { call, failure: error instanceof FitError ? error.code : "unknown" };
  }
  self.postMessage(response);
});

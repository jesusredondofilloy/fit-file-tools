import { Fragment } from "react";
import type { ActivityInfo, Review } from "../engine/protocol.ts";
import { clock, dateTime, distance, span, sportLabel } from "../format.ts";
import { Icon, SportIcon } from "./Icon.tsx";

interface Props {
  activities: ActivityInfo[];
  review: Review | undefined;
  busy: boolean;
  onRemove: (id: string) => void;
}

/** The activities in recorded order, with the time between them. */
export function ActivityList({ activities, review, busy, onRemove }: Props) {
  return (
    <ol className="activities" aria-label="Activities, earliest first">
      {activities.map((activity, index) => {
        const overlap = review?.overlaps.find(({ second }) => second === activity.id);
        const previousEnd = Math.max(...activities.slice(0, index).map(({ end }) => end));
        const gap = (activity.start - previousEnd) / 1000;
        const length = activity.totals.distance;
        const name = `${sportLabel(activity.sport)}, ${dateTime(activity.start)}`;
        return (
          <Fragment key={activity.id}>
            {index > 0 && (
              <li
                className="gap"
                data-overlap={overlap ? "" : undefined}
                style={{ viewTransitionName: `gap-${activity.id}` }}
              >
                {overlap ? `Overlap of ${span(overlap.seconds)}` : gap < 1 ? "No gap" : `${span(gap)} apart`}
              </li>
            )}
            <li
              className="activity"
              data-overlap={overlap ? "" : undefined}
              style={{ viewTransitionName: `activity-${activity.id}` }}
            >
              <span className="activity-icon">
                <SportIcon sport={activity.sport} />
              </span>
              <div className="activity-text">
                <h3>{sportLabel(activity.sport)}</h3>
                <p>{dateTime(activity.start)}</p>
                <p className="activity-figures">
                  {length !== undefined && length > 0 && (
                    <span>
                      {distance(length).value} {distance(length).unit}
                    </span>
                  )}
                  <span>{clock(activity.totals.timerTime)}</span>
                </p>
              </div>
              <md-icon-button
                aria-label={`Remove ${name}`}
                disabled={busy}
                data-remove={activity.id}
                onClick={() => onRemove(activity.id)}
              >
                <Icon name="close" />
              </md-icon-button>
            </li>
          </Fragment>
        );
      })}
    </ol>
  );
}

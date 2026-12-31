import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActivityList } from "./components/ActivityList.tsx";
import { Icon } from "./components/Icon.tsx";
import { Notice } from "./components/Notice.tsx";
import { RouteStage } from "./components/RouteStage.tsx";
import { Snackbar, type SnackbarMessage } from "./components/Snackbar.tsx";
import { Summary } from "./components/Summary.tsx";
import { callEngine, EngineError } from "./engine/client.ts";
import type { ActivityInfo, Failure, Review } from "./engine/protocol.ts";
import { list, mergedFileName, span, sportLabel } from "./format.ts";
import { FIGURE_NAMES, FILE_PROBLEMS } from "./messages.ts";
import { useFileDrop } from "./useFileDrop.ts";

interface Problem {
  id: string;
  fileName: string;
  failure: Failure;
}

interface State {
  /** In recorded order. */
  activities: ActivityInfo[];
  review: Review | undefined;
  problems: Problem[];
  merged: { file: File; leftOut: number } | undefined;
  mergeFailed: boolean;
}

const EMPTY: State = { activities: [], review: undefined, problems: [], merged: undefined, mergeFailed: false };

const plural = (count: number, noun: string, many = `${noun}s`) => `${count} ${count === 1 ? noun : many}`;

/**
 * Updates the page inside a view transition, where the browser and user allow
 * it. Resolves once the page has changed, before the animation ends.
 */
async function animate(update: () => void): Promise<void> {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || !document.startViewTransition) flushSync(update);
  else await document.startViewTransition(() => flushSync(update)).updateCallbackDone;
}

function save(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.click();
  // The download reads the URL after the click, so it can't go right away.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function isSame(a: ActivityInfo, b: ActivityInfo): boolean {
  return a.start === b.start && a.end === b.end && a.totals.recordCount === b.totals.recordCount;
}

// Android's file picker can't filter by .fit and may grey the files out.
const ACCEPT = window.matchMedia("(pointer: fine)").matches ? ".fit" : undefined;

export default function App() {
  const [state, setState] = useState<State>(EMPTY);
  const [busy, setBusy] = useState<"reading" | "merging">();
  const [snackbar, setSnackbar] = useState<SnackbarMessage>();
  const [announcement, setAnnouncement] = useState("");
  const [cantShare, setCantShare] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const doneTitle = useRef<HTMLHeadingElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  }, [state]);

  const notify = (text: string, action?: SnackbarMessage["action"]) => setSnackbar({ id: Date.now(), text, action });
  const closeSnackbar = useCallback(() => setSnackbar(undefined), []);

  /** Shows a new set of activities, with the merge worked out for it. */
  async function show(activities: ActivityInfo[], problems: Problem[]): Promise<void> {
    const review = activities.length > 0 ? await callEngine("review", { ids: activities.map(({ id }) => id) }) : undefined;
    const byId = new Map(activities.map((activity) => [activity.id, activity]));
    const ordered = (review?.order ?? []).map((id) => byId.get(id)).filter((activity) => activity !== undefined);
    await animate(() => setState({ ...EMPTY, activities: ordered, review, problems }));
  }

  async function addFiles(files: File[]): Promise<void> {
    if (files.length === 0 || busy) return;
    setBusy("reading");
    const current = state.merged ? EMPTY : state;
    const activities = [...current.activities];
    const problems: Problem[] = [];
    let duplicates = 0;
    for (const file of files) {
      const id = crypto.randomUUID();
      try {
        const bytes = await file.arrayBuffer();
        const activity = await callEngine("read", { id, fileName: file.name, bytes }, [bytes]);
        if (activities.some((other) => isSame(other, activity))) duplicates++;
        else activities.push(activity);
      } catch (error) {
        problems.push({ id, fileName: file.name, failure: error instanceof EngineError ? error.failure : "unknown" });
      }
    }
    const added = activities.length - current.activities.length;
    try {
      await show(activities, problems);
      setAnnouncement(added > 0 ? `${plural(added, "activity", "activities")} added` : "");
      if (duplicates > 0) notify(duplicates === 1 ? "That activity is already here" : "Those activities are already here");
      else setSnackbar(undefined);
    } catch {
      notify("Something went wrong. Reload the app and try again.");
    } finally {
      setBusy(undefined);
    }
  }

  async function remove(id: string): Promise<void> {
    const removed = state.activities.find((activity) => activity.id === id);
    if (!removed) return;
    const rest = state.activities.filter((activity) => activity !== removed);
    await show(rest, state.problems);
    notify(`${sportLabel(removed.sport)} removed`, {
      label: "Undo",
      run: () => {
        setSnackbar(undefined);
        void show([...latest.current.activities, removed], latest.current.problems);
      },
    });
    // The button that had focus is gone, so move on to a sensible neighbour.
    const position = state.activities.indexOf(removed);
    const neighbour = rest[Math.min(position, rest.length - 1)];
    const target = neighbour
      ? document.querySelector<HTMLElement>(`[data-remove="${neighbour.id}"]`)
      : actions.current?.querySelector<HTMLElement>("md-filled-button");
    target?.focus();
  }

  async function merge(): Promise<void> {
    if (busy) return;
    setBusy("merging");
    setSnackbar(undefined);
    setAnnouncement("Merging");
    try {
      const { bytes, leftOut } = await callEngine("merge", { ids: state.activities.map(({ id }) => id) });
      const name = mergedFileName(state.activities[0].start, state.review?.sport ?? "generic");
      const file = new File([bytes], name, { type: "application/octet-stream" });
      save(file);
      await animate(() => setState({ ...state, problems: [], mergeFailed: false, merged: { file, leftOut } }));
      window.scrollTo({ top: 0 });
      doneTitle.current?.focus({ preventScroll: true });
      setAnnouncement("");
    } catch {
      await animate(() => setState({ ...state, mergeFailed: true }));
      setAnnouncement("");
    } finally {
      setBusy(undefined);
    }
  }

  async function share(file: File): Promise<void> {
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      // Some phones say yes to canShare and still refuse the file type.
      setCantShare(true);
      notify("This device can't share .fit files. The saved copy is in your downloads.");
    }
  }

  async function startOver(): Promise<void> {
    setSnackbar(undefined);
    await animate(() => setState(EMPTY));
    void callEngine("clear", {});
    actions.current?.querySelector<HTMLElement>("md-filled-button")?.focus();
  }

  const dragging = useFileDrop((files) => void addFiles(files), busy === undefined);
  const chooseFiles = () => input.current?.click();

  const { activities, review, problems, merged, mergeFailed } = state;
  const overlaps = review?.overlaps ?? [];
  const phase = merged ? "done" : activities.length > 0 ? "files" : "empty";
  const canShare = !cantShare && merged !== undefined && (navigator.canShare?.({ files: [merged.file] }) ?? false);
  const partial = (review?.partial ?? []).map((figure) => FIGURE_NAMES[figure]).filter((name) => name !== undefined);

  return (
    <div className="app" data-phase={phase}>
      <header className="top-bar">
        <h1>FIT File Tools</h1>
        <md-icon-button href="https://github.com/jesusredondofilloy" target="_blank" aria-label="GitHub, opens in a new tab">
          <Icon name="github" />
        </md-icon-button>
      </header>

      <main>
        <RouteStage activities={activities} merged={merged !== undefined} dragging={dragging}>
          {phase === "empty" && (
            <div className="welcome">
              <h2>Join activities into one file</h2>
              <p>
                Choose two or more .fit files<span className="fine-pointer"> or drop them here</span>.
              </p>
            </div>
          )}
        </RouteStage>

        <div className="result">
          {merged && (
            <div className="done">
              <Icon name="check" />
              <div>
                <h2 ref={doneTitle} tabIndex={-1}>
                  {plural(activities.length, "activity", "activities")} merged
                </h2>
                <p>
                  Look for <span className="file-name">{merged.file.name}</span> in your downloads.
                </p>
              </div>
            </div>
          )}

          <div className="notices" role="alert">
            {problems.map(({ id, fileName, failure }) => (
              <Notice
                key={id}
                tone="error"
                title={FILE_PROBLEMS[failure].title}
                dismissLabel={`Dismiss the message about ${fileName}`}
                onDismiss={() => void animate(() => setState({ ...state, problems: problems.filter((problem) => problem.id !== id) }))}
              >
                <span className="file-name">{fileName}</span>
                <br />
                {FILE_PROBLEMS[failure].hint}
              </Notice>
            ))}
            {mergeFailed && (
              <Notice tone="error" title="Couldn't merge these activities">
                Nothing was saved, and your original files are unchanged. If it happens again, one of them may have data this
                app can't write.
              </Notice>
            )}
            {overlaps.length > 0 && (
              <Notice tone="error" title="These activities overlap" id="cant-merge">
                {overlaps.length === 1
                  ? `Two of them cover the same ${span(overlaps[0].seconds)}, so they can't follow one another in one file. Remove one to continue.`
                  : "Some of them cover the same time, so they can't follow one another in one file. Remove the ones marked below."}
              </Notice>
            )}
          </div>

          {review && activities.length > 1 && overlaps.length === 0 && (
            <Summary totals={review.totals} sport={review.sport} brief={!merged} />
          )}
          {review && overlaps.length === 0 && (
            <div className="notices">
              {review.mixedSports && !merged && (
                <Notice tone="warning" title="Different sports">
                  The merged activity will be saved as {sportLabel(review.sport).toLowerCase()}, like the first one.
                </Notice>
              )}
              {partial.length > 0 && (
                <Notice tone="info">
                  Not every activity has {list(partial, "disjunction")}. {partial.length === 1 ? "That figure covers" : "Those figures cover"}{" "}
                  only the ones that do.
                </Notice>
              )}
              {merged && merged.leftOut > 0 && (
                <Notice tone="info">
                  {plural(merged.leftOut, "optional entry", "optional entries")} couldn't be written. All recorded data and laps are
                  in the file.
                </Notice>
              )}
              {merged && (
                <Notice tone="info">
                  If the originals are already in Garmin Connect, delete them there before importing this file. It may be refused as
                  a duplicate otherwise.
                </Notice>
              )}
            </div>
          )}
        </div>

        {phase === "files" && (
          <section className="sources" aria-labelledby="sources-title">
            <h2 id="sources-title">{plural(activities.length, "activity", "activities")}</h2>
            <ActivityList activities={activities} review={review} busy={busy !== undefined} onRemove={(id) => void remove(id)} />
            {activities.length === 1 && <p className="hint">Add at least one more to merge.</p>}
          </section>
        )}

        <div className="actions" ref={actions}>
          {busy && (
            <md-linear-progress indeterminate aria-label={busy === "reading" ? "Reading files" : "Merging activities"} />
          )}
          {phase === "empty" && (
            <>
              <p className="privacy">
                <Icon name="lock" /> Files stay on this device.
              </p>
              <md-filled-button softDisabled={busy !== undefined} onClick={chooseFiles}>
                {busy ? "Reading files…" : "Choose files"}
              </md-filled-button>
            </>
          )}
          {phase === "files" && activities.length === 1 && (
            <md-filled-button softDisabled={busy !== undefined} onClick={chooseFiles}>
              <Icon name="add" slot="icon" />
              {busy ? "Reading files…" : "Add activity"}
            </md-filled-button>
          )}
          {phase === "files" && activities.length > 1 && (
            <>
              <md-filled-tonal-icon-button aria-label="Add activity" disabled={busy !== undefined} onClick={chooseFiles}>
                <Icon name="add" />
              </md-filled-tonal-icon-button>
              <md-filled-button
                softDisabled={busy !== undefined || overlaps.length > 0}
                aria-describedby={overlaps.length > 0 ? "cant-merge" : undefined}
                onClick={() => void merge()}
              >
                {busy === "merging" ? "Merging…" : busy ? "Reading files…" : `Merge ${activities.length} activities`}
              </md-filled-button>
            </>
          )}
          {merged && (
            <>
              {canShare && (
                <md-filled-tonal-icon-button aria-label="Share" onClick={() => void share(merged.file)}>
                  <Icon name="share" />
                </md-filled-tonal-icon-button>
              )}
              <md-filled-tonal-button onClick={() => save(merged.file)}>Save again</md-filled-tonal-button>
              <md-filled-button onClick={() => void startOver()}>Start over</md-filled-button>
            </>
          )}
        </div>
      </main>

      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={ACCEPT}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          void addFiles(files);
        }}
      />
      <Snackbar message={snackbar} onClose={closeSnackbar} />
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
    </div>
  );
}

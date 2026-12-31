import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ActivityInfo } from "../engine/protocol.ts";
import { drawingFor, joined, pathData, place, separate, type Drawing, type Placement, type Point } from "./geometry.ts";

const DRAW_MS = 900;
const MOVE_MS = 700;
const SWEEP_MS = 1000;

/** Material's emphasized easing, close enough for a value set every frame. */
const emphasized = (t: number) => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2) * 0.35 + (1 - (1 - t) ** 4) * 0.65;
const between = (from: number, to: number, share: number) => from + (to - from) * share;
const share = (now: number, start: number, length: number) => (length === 0 ? 1 : Math.min(1, Math.max(0, (now - start) / length)));

const CAPTIONS: Record<Drawing["kind"], string> = {
  route: "Route",
  elevation: "Elevation",
  heartRate: "Heart rate",
  power: "Power",
  speed: "Speed",
  mixed: "Activity",
};

interface Motion {
  scene: string;
  kind: Drawing["kind"] | undefined;
  movedAt: number;
  from: Map<string, Placement>;
  current: Map<string, Placement>;
  addedAt: Map<string, number>;
}

interface Props {
  activities: ActivityInfo[];
  merged: boolean;
  dragging: boolean;
  children?: ReactNode;
}

/**
 * The panel that draws each activity and joins the lines after a merge.
 * Without activities it holds the welcome text passed as children.
 */
export function RouteStage({ activities, merged, dragging, children }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const lineRefs = useRef(new Map<string, SVGPathElement>());
  const dotRefs = useRef(new Map<string, SVGCircleElement>());
  const sweep = useRef<SVGPathElement>(null);
  const gaps = useRef<SVGPathElement>(null);
  const finish = useRef<SVGCircleElement>(null);
  const motion = useRef<Motion>({
    scene: "",
    kind: undefined,
    movedAt: 0,
    from: new Map(),
    current: new Map(),
    addedAt: new Map(),
  });

  const drawing = useMemo(() => (activities.length > 0 ? drawingFor(activities) : undefined), [activities]);

  useEffect(() => {
    if (!stage.current) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!drawing || size.width === 0) return;
    const { lines, kind } = drawing;
    const padding = Math.min(40, size.width * 0.07);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const [drawMs, moveMs, sweepMs] = still ? [0, 0, 0] : [DRAW_MS, MOVE_MS, SWEEP_MS];
    const targets = (merged ? joined : separate)(drawing, size.width, size.height, padding);

    const state = motion.current;
    const scene = `${merged}:${kind}:${lines.map((line) => line.id).join()}`;
    if (scene !== state.scene) {
      const now = performance.now();
      if (state.kind !== kind) {
        state.addedAt.clear();
        state.current.clear();
      }
      lines.forEach(({ id }, index) => {
        if (!state.addedAt.has(id)) state.addedAt.set(id, now + (state.addedAt.size > 0 ? moveMs / 3 : 0) + index * 120);
      });
      for (const id of state.addedAt.keys()) if (!lines.some((line) => line.id === id)) state.addedAt.delete(id);
      state.from = new Map(state.current);
      state.movedAt = now;
      state.scene = scene;
      state.kind = kind;
    }

    let frame = 0;
    const draw = (now: number) => {
      const moved = share(now, state.movedAt, moveMs);
      const swept = merged ? emphasized(share(now, state.movedAt + moveMs * 0.8, sweepMs)) : 0;
      let busy = moved < 1 || (merged && swept < 1);

      const placed = lines.map(({ id, points }, index) => {
        const to = targets[index];
        const from = state.from.get(id) ?? to;
        const eased = emphasized(moved);
        const placement: Placement = {
          x: between(from.x, to.x, eased),
          y: between(from.y, to.y, eased),
          scaleX: between(from.scaleX, to.scaleX, eased),
          scaleY: between(from.scaleY, to.scaleY, eased),
        };
        state.current.set(id, placement);
        const drawn = share(now, state.addedAt.get(id) ?? 0, drawMs);
        busy ||= drawn < 1;
        const line = points.map((point) => place(point, placement));
        lineRefs.current.get(id)?.setAttribute("d", drawn > 0 ? pathData(line, emphasized(drawn)) : "");
        const dot = dotRefs.current.get(id);
        dot?.setAttribute("cx", line[0].x.toFixed(1));
        dot?.setAttribute("cy", line[0].y.toFixed(1));
        dot?.setAttribute("opacity", drawn > 0 ? "1" : "0");
        return line;
      });

      drawSweep(placed, swept);
      if (busy) frame = requestAnimationFrame(draw);
    };

    /** The accent line runs through every activity from first start to last end. */
    const drawSweep = (placed: Point[][], swept: number) => {
      const total = placed.reduce((sum, line) => sum + line.length, 0);
      let left = swept * total;
      let route = "";
      let links = "";
      placed.forEach((line, index) => {
        if (left <= 0) return;
        route += pathData(line, Math.min(1, left / line.length));
        const previous = placed[index - 1]?.at(-1);
        if (previous && Math.hypot(line[0].x - previous.x, line[0].y - previous.y) > 6) links += pathData([previous, line[0]]);
        dotRefs.current.get(lines[index].id)?.setAttribute("data-joined", "");
        left -= line.length;
      });
      if (!merged) for (const dot of dotRefs.current.values()) dot.removeAttribute("data-joined");
      sweep.current?.setAttribute("d", route);
      gaps.current?.setAttribute("d", links);
      const end = placed.at(-1)?.at(-1);
      finish.current?.setAttribute("opacity", swept >= 1 ? "1" : "0");
      if (end) {
        finish.current?.setAttribute("cx", end.x.toFixed(1));
        finish.current?.setAttribute("cy", end.y.toFixed(1));
      }
    };

    draw(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [drawing, merged, size]);

  const caption = drawing && CAPTIONS[drawing.kind];
  const label =
    activities.length === 0
      ? undefined
      : merged
        ? `${caption} of the merged activity as one line`
        : `${caption} of ${activities.length === 1 ? "1 activity" : `${activities.length} activities`}`;

  return (
    <div ref={stage} className="stage" data-empty={activities.length === 0 || undefined} data-dragging={dragging || undefined}>
      {children}
      {drawing && (
        <svg className="stage-lines" width={size.width} height={size.height} role="img" aria-label={label}>
          {drawing.lines.map(({ id }) => (
            <path
              key={id}
              className="line"
              ref={(element) => {
                if (element) lineRefs.current.set(id, element);
                else lineRefs.current.delete(id);
              }}
            />
          ))}
          <path ref={gaps} className="line-gap" />
          <path ref={sweep} className="line line-joined" />
          {drawing.lines.map(({ id }) => (
            <circle
              key={id}
              className="line-dot"
              r="5"
              ref={(element) => {
                if (element) dotRefs.current.set(id, element);
                else dotRefs.current.delete(id);
              }}
            />
          ))}
          <circle ref={finish} className="line-dot" data-joined="" r="5" opacity="0" />
        </svg>
      )}
      {drawing && drawing.kind !== "route" && drawing.kind !== "mixed" && <p className="stage-caption">{caption}</p>}
      {dragging && <p className="stage-drop">Drop to add</p>}
    </div>
  );
}

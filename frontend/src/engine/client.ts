import type { Calls, Failure, Request, Response } from "./protocol.ts";

export class EngineError extends Error {
  readonly failure: Failure;

  constructor(failure: Failure) {
    super(failure);
    this.failure = failure;
  }
}

interface Pending {
  resolve: (output: unknown) => void;
  reject: (error: EngineError) => void;
}

// Started with the app, so it's loaded before an update can replace its file.
const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
const pending = new Map<number, Pending>();
let calls = 0;

worker.addEventListener("message", ({ data }: MessageEvent<Response>) => {
  const request = pending.get(data.call);
  pending.delete(data.call);
  if ("failure" in data) request?.reject(new EngineError(data.failure));
  else request?.resolve(data.output);
});

worker.addEventListener("error", () => {
  for (const { reject } of pending.values()) reject(new EngineError("unknown"));
  pending.clear();
});

export function callEngine<K extends keyof Calls>(
  type: K,
  input: Calls[K]["input"],
  transfer: Transferable[] = [],
): Promise<Calls[K]["output"]> {
  return new Promise((resolve, reject) => {
    const call = calls++;
    pending.set(call, { resolve: (output) => resolve(output as Calls[K]["output"]), reject });
    worker.postMessage({ call, type, input } as Request, transfer);
  });
}

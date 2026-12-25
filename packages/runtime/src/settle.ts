import { sleep } from "./core/effects.ts";

/** Waits `ms`, or throws the reason of `signal` as soon as it is aborted. */
export async function settle(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (!(await sleep(ms, signal))) throw signal?.reason;
}

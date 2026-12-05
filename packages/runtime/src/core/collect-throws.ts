import { panicInfo } from "./panic.ts";

/**
 * What is thrown when several steps that each run whatever the ones before them threw did throw:
 * the steps after a reducer's batch or of disposing the app, the lifecycle reducers one event, one
 * render or one navigation fires, or the cancels the dispatcher records as the app is disposed.
 * `what` says what the count counts, such as `throws after reducer "go"`, and the message names
 * each throw, because what reads a throw reads its message. {@link collectThrows} takes the throws
 * one holds one by one, so one never holds another; an `AggregateError` the app's own code threw
 * is a throw like any other.
 */
class StepsThrew extends AggregateError {
  constructor(what: string, errors: unknown[]) {
    const each = errors.map((e) => panicInfo(e).message).join("; ");
    super(errors, `${errors.length} ${what}: ${each}`);
  }
}

/** Run `run`, adding to `failed` each throw a {@link StepsThrew} it threw holds, or what it threw. */
export function collectThrows(failed: unknown[], run: () => void): void {
  try {
    run();
  } catch (e) {
    if (e instanceof StepsThrew) failed.push(...e.errors);
    else failed.push(e);
  }
}

/** Throw what `failed` holds: its one throw, or a {@link StepsThrew} of `what` holding each. */
export function rethrowCollected(what: string, failed: unknown[]): void {
  if (failed.length === 0) return;
  throw failed.length === 1 ? failed[0] : new StepsThrew(what, failed);
}

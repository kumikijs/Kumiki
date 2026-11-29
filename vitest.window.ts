import { afterAll } from "vitest";
import { builtinEnvironments } from "vitest/runtime";

// A setup file for a suite that runs many files on one worker (isolate: false) under the node
// environment. Each file sets up a happy-dom window of its own, as vitest's happy-dom environment
// does for a file of its own: no file sees the history, storage, listeners or timers another left,
// and the worker loads happy-dom once instead of once per file. List it first, so the setup files
// after it import their modules with the window already up.
const window = await builtinEnvironments["happy-dom"].setup(globalThis, {});

// Node's timers are not the window's, so closing the window leaves them pending; with a worker per
// file they died with the worker. A file's timers are cleared when it ends, so none fires under the
// next file's window, or between two files under none.
const stops: Array<() => void> = [];
const tracked = <F extends (...args: never[]) => unknown>(
  start: F,
  stop: (timer: ReturnType<F>) => void,
): F =>
  new Proxy(start, {
    apply(target, self, args) {
      const timer = Reflect.apply(target, self, args);
      stops.push(() => stop(timer));
      return timer;
    },
  });
const { setTimeout, setInterval, setImmediate } = globalThis;
globalThis.setTimeout = tracked(setTimeout, clearTimeout);
globalThis.setInterval = tracked(setInterval, clearInterval);
globalThis.setImmediate = tracked(setImmediate, clearImmediate);

afterAll(async () => {
  for (const stop of stops.splice(0)) stop();
  Object.assign(globalThis, { setTimeout, setInterval, setImmediate });
  await window.teardown(globalThis);
});

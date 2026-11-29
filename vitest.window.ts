import { afterAll, vi } from "vitest";
import { builtinEnvironments } from "vitest/runtime";

// A setup file for a suite that runs many files on one worker (isolate: false) under the node
// environment. Each file gets what a worker of its own gave it — a happy-dom window, no timers
// another file left, and modules evaluated afresh — so no file sees the history, storage,
// listeners, timers or module state another left, and the worker loads happy-dom once instead of
// once per file. List it first, so the setup files after it import their modules with the window
// already up.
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
  // isolate: true resets the module registry before each file and isolate: false never does, so a
  // module's state (a warn-once flag, a counter) would carry into the next file. Only the modules
  // vitest evaluates are reset; what Node loads itself, such as happy-dom, stays loaded.
  vi.resetModules();
});

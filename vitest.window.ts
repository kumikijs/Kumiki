import { afterAll, vi } from "vitest";
import { builtinEnvironments } from "vitest/runtime";

// A setup file for a suite that runs many files on one worker (isolate: false) under the node
// environment. Each file gets a happy-dom window of its own, no timer another file left pending,
// and the modules vitest evaluates evaluated afresh, while the worker loads happy-dom once. What
// Node loads itself, such as externals and happy-dom, stays loaded from one file to the next. List
// it first, so the setup files after it import their modules with the window already up.
const window = await builtinEnvironments["happy-dom"].setup(globalThis, {});

// Node's timers are not the window's and outlive it, so a file's timers are cleared when it ends:
// none fires under the next file's window, or between two files under none. Only a timer still
// pending is kept, so one that has fired or been cleared holds nothing it closed over.
const pending = new Map<unknown, () => void>();
const { setTimeout, setInterval, setImmediate, clearTimeout, clearInterval, clearImmediate } =
  globalThis;

/** `start`, keeping each timer it starts until `stop` would have nothing left to stop. */
function tracked<F extends (...args: never[]) => unknown>(
  start: F,
  stop: (timer: ReturnType<F>) => void,
  firesOnce: boolean,
): F {
  return new Proxy(start, {
    apply(target, self, [callback, ...rest]: unknown[]) {
      const fire =
        firesOnce && typeof callback === "function"
          ? function (this: unknown, ...args: unknown[]) {
              pending.delete(timer);
              return Reflect.apply(callback, this, args);
            }
          : callback;
      const timer = Reflect.apply(target, self, [fire, ...rest]) as ReturnType<F>;
      pending.set(timer, () => stop(timer));
      return timer;
    },
  });
}

/** `clear`, forgetting the timer it clears. */
function forgetting<F extends (timer: never) => void>(clear: F): F {
  return new Proxy(clear, {
    apply(target, self, args: unknown[]) {
      pending.delete(args[0]);
      return Reflect.apply(target, self, args);
    },
  });
}

globalThis.setTimeout = tracked(setTimeout, clearTimeout, true);
globalThis.setInterval = tracked(setInterval, clearInterval, false);
globalThis.setImmediate = tracked(setImmediate, clearImmediate, true);
globalThis.clearTimeout = forgetting(clearTimeout);
globalThis.clearInterval = forgetting(clearInterval);
globalThis.clearImmediate = forgetting(clearImmediate);

afterAll(async () => {
  try {
    for (const stop of pending.values()) stop();
    pending.clear();
    Object.assign(globalThis, {
      setTimeout,
      setInterval,
      setImmediate,
      clearTimeout,
      clearInterval,
      clearImmediate,
    });
    await window.teardown(globalThis);
  } finally {
    // isolate: false never resets the module registry, so a module's state (a warn-once flag, a
    // counter) would carry into the next file. Only the modules vitest evaluates are reset.
    vi.resetModules();
  }
});

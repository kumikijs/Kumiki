type Timers = Pick<
  typeof globalThis,
  "setTimeout" | "clearTimeout" | "setInterval" | "clearInterval"
>;

export type StandingClock = {
  /** The timers of the page, which go on by themselves. */
  readonly real: Timers;
  /**
   * Moves the time on by `ms`. Each timer that falls due runs at its time, once what the ones
   * before it started has had a turn to answer. Throws the reason of `signal` once it is aborted.
   */
  readonly advance: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
  /** Puts back the clock of the page, with what is left of each timer still to run. */
  readonly release: () => void;
};

/** What `setTimeout` gives back here: as Node's, it can be told not to keep the process. */
class Timer {
  readonly run: () => void;
  readonly every: number | undefined;
  at: number;
  constructor(run: () => void, at: number, every?: number) {
    this.run = run;
    this.at = at;
    this.every = every;
  }
  ref(): this {
    return this;
  }
  unref(): this {
    return this;
  }
}

/**
 * Puts a clock that stands at `now` in place of the page's: `Date`, and every timer set for later
 * than the next turn, which is no matter of time.
 */
export function standStill(now: number): StandingClock {
  const page = globalThis;
  const PageDate = page.Date;
  const { setTimeout, clearTimeout, setInterval, clearInterval } = page;
  const real = {
    setTimeout: setTimeout.bind(page),
    clearTimeout: clearTimeout.bind(page),
    setInterval: setInterval.bind(page),
    clearInterval: clearInterval.bind(page),
  } as Timers;
  // Node's, which a turn takes no time with; a browser has none.
  const { setImmediate: soon } = page as { setImmediate?: (run: () => void) => unknown };
  const waiting = new Set<Timer>();
  const nextTurn = new Set<unknown>();

  const set = (repeats: boolean) => {
    return (run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]): unknown => {
      if (!repeats && !(ms > 0)) {
        const timer = real.setTimeout(() => {
          nextTurn.delete(timer);
          run(...args);
        });
        nextTurn.add(timer);
        return timer;
      }
      const wait = Math.max(ms, 1);
      const timer = new Timer(() => run(...args), now + wait, repeats ? wait : undefined);
      waiting.add(timer);
      return timer;
    };
  };
  const clear = (timer: unknown): void => {
    if (waiting.delete(timer as Timer)) return;
    nextTurn.delete(timer);
    real.clearTimeout(timer as number);
  };
  Object.assign(page, {
    setTimeout: set(false),
    setInterval: set(true),
    clearTimeout: clear,
    clearInterval: clear,
    Date: new Proxy(PageDate, {
      construct: (target, args, asked) =>
        Reflect.construct(target, args.length > 0 ? args : [now], asked),
      get: (target, key) => (key === "now" ? () => now : Reflect.get(target, key)),
    }),
  });

  const turn = (): Promise<void> =>
    new Promise((resolve) =>
      soon && nextTurn.size === 0 ? soon(resolve) : real.setTimeout(resolve),
    );
  const dueBy = (until: number): Timer | undefined => {
    let first: Timer | undefined;
    for (const timer of waiting) {
      if (timer.at <= until && !(first && first.at <= timer.at)) first = timer;
    }
    return first;
  };

  return {
    real,
    async advance(ms, signal) {
      const until = now + ms;
      for (;;) {
        await turn();
        signal?.throwIfAborted();
        const timer = dueBy(until);
        if (!timer) break;
        now = timer.at;
        if (timer.every === undefined) waiting.delete(timer);
        else timer.at += timer.every;
        try {
          timer.run();
        } catch (e) {
          real.setTimeout(() => {
            throw e;
          });
        }
      }
      now = until;
    },
    release() {
      Object.assign(page, { setTimeout, clearTimeout, setInterval, clearInterval, Date: PageDate });
      for (const { run, at, every } of waiting) {
        if (every === undefined) real.setTimeout(run, at - now);
        else real.setInterval(run, every);
      }
    },
  };
}

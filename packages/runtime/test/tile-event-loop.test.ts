import type { AppShape, ReducerSpec, TileNode } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bareApp, lifecycleReducer, userTile } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { recordDriven } from "./helpers/episode-apps.ts";

/** A reducer on `event` that runs `effect` and changes no slot; its render reads what it changed. */
const onEvent = (event: string, effect: () => void): ReducerSpec =>
  lifecycleReducer(event, (s) => {
    effect();
    return { slots: s, emits: [] };
  });

const column = (children: TileNode[]): TileNode => ({ kind: "column", children });

const report = (chain: string[], notRun: string): string =>
  `[kumiki] tile.mount and tile.unmount reducers would start more than 20 renders in a row: ${[...chain, notRun].join(" -> ")} — stopped, ${notRun} not run`;

/**
 * The 20 events whose reducers start the renders of a tile hidden on mount and shown on unmount,
 * when `first` starts the chain.
 */
const flicker = (tile: string, first: "mount" | "unmount" = "mount"): string[] => {
  const second = first === "mount" ? "unmount" : "mount";
  return Array.from({ length: 20 }, (_, i) => `tile.${i % 2 === 0 ? first : second}(${tile})`);
};

/**
 * `tile`, on screen while `visible`, with `copies` reducers on `tile.mount` that hide it and as
 * many on `tile.unmount` that show it again. Each run is pushed to `runs`, and a reducer toggles
 * only while `toggles(run)` holds, `run` counting this tile's runs alone. `set` moves the tile
 * from outside, as a reducer of another event would.
 */
function toggling(
  tile: string,
  runs: string[],
  toggles: (run: number) => boolean = () => true,
  copies = 1,
) {
  let visible = true;
  let ran = 0;
  const toggle = (event: "mount" | "unmount", shown: boolean): ReducerSpec =>
    onEvent(`tile.${event}(${JSON.stringify(tile)})`, () => {
      runs.push(`tile.${event}(${tile})`);
      ran += 1;
      if (toggles(ran)) visible = shown;
    });
  const reducers = Array.from({ length: copies }, () => [
    toggle("mount", false),
    toggle("unmount", true),
  ]).flat();
  return {
    reducers,
    node: (): TileNode[] => (visible ? [userTile(tile)] : []),
    set: (shown: boolean): void => {
      visible = shown;
    },
  };
}

describe("runtime: tile.mount and tile.unmount reducers that keep re-rendering", () => {
  let root: HTMLElement;
  beforeEach(() => {
    root = freshRoot();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    root.remove();
  });

  it.each([
    { when: "in the first render", armedAtMount: true },
    { when: "in a later render", armedAtMount: false },
  ])("stops a tile hidden on mount and shown on unmount after 20 renders, $when, and reports the chain", ({
    armedAtMount,
  }) => {
    const errors = captureConsole("error");
    const runs: string[] = [];
    let armed = armedAtMount;
    const flick = toggling("Flicker", runs);
    // `Shadow` comes and goes with `Flicker`, ahead of it, so the 20th render owes its
    // `tile.mount` too. It has no reducer, so there is nothing of it to skip or report.
    const withShadow = (nodes: TileNode[]): TileNode[] =>
      nodes.length > 0 ? [userTile("Shadow"), ...nodes] : nodes;
    const app: AppShape = bareApp({
      reducers: flick.reducers,
      root: () => column(armed ? withShadow(flick.node()) : []),
    });
    const { dispose } = mount(app, root);
    armed = true;
    app._rerender?.();
    expect(runs).toEqual(flicker("Flicker"));
    expect(errors).toEqual([report(flicker("Flicker"), "tile.mount(Flicker)")]);
    expect(root.textContent).toBe("ShadowFlicker");
    dispose();
  });

  it("reports each event the 20th render skips, and runs none of their reducers", () => {
    const errors = captureConsole("error");
    const runs: string[] = [];
    const flick = toggling("Flicker", runs);
    // `Shadow` comes and goes with `Flicker`, ahead of it, so each render of the chain that shows
    // `Flicker` owes `tile.mount(Shadow)` first.
    const shadow = onEvent(`tile.mount(${JSON.stringify("Shadow")})`, () =>
      runs.push("tile.mount(Shadow)"),
    );
    const app: AppShape = bareApp({
      reducers: [...flick.reducers, shadow],
      root: () => {
        const nodes = flick.node();
        return column(nodes.length > 0 ? [userTile("Shadow"), ...nodes] : nodes);
      },
    });
    const { dispose } = mount(app, root);
    const beforeTheStop = Array.from({ length: 10 }, () => [
      "tile.mount(Shadow)",
      "tile.mount(Flicker)",
      "tile.unmount(Flicker)",
    ]).flat();
    expect(runs).toEqual(beforeTheStop);
    expect(errors).toEqual([
      report(flicker("Flicker"), "tile.mount(Shadow)"),
      report(flicker("Flicker"), "tile.mount(Flicker)"),
    ]);
    expect(root.textContent).toBe("ShadowFlicker");
    dispose();
  });

  it("reports only the events the 20th render skips, not those of renders the chain's other reducers start", () => {
    const errors = captureConsole("error");
    const runs: string[] = [];
    const flick = toggling("Flicker", runs);
    // `Echo` has reducers of its own, and a second `tile.unmount(Flicker)` reducer moves it, so
    // that reducer's renders owe its events, the one on the 20th event's level included.
    const echo = toggling("Echo", runs, () => false);
    let echoShown = false;
    echo.set(echoShown);
    const moveEcho = onEvent(`tile.unmount(${JSON.stringify("Flicker")})`, () => {
      echoShown = !echoShown;
      echo.set(echoShown);
    });
    const app: AppShape = bareApp({
      reducers: [...flick.reducers, moveEcho, ...echo.reducers],
      root: () => column([...flick.node(), ...echo.node()]),
    });
    const { dispose } = mount(app, root);
    expect(runs).toEqual(flicker("Flicker"));
    expect(errors).toEqual([report(flicker("Flicker"), "tile.mount(Flicker)")]);
    expect(root.textContent).toBe("Flicker");
    dispose();
  });

  it("counts a tile the stop took off the screen as unmounted: showing it later fires tile.mount", () => {
    const errors = captureConsole("error");
    const runs: string[] = [];
    let toggles = false;
    const flick = toggling("Flicker", runs, () => toggles);
    const app: AppShape = bareApp({
      reducers: flick.reducers,
      root: () => column(flick.node()),
    });
    const { dispose } = mount(app, root);
    expect(runs).toEqual(["tile.mount(Flicker)"]);
    runs.length = 0;
    toggles = true;
    flick.set(false);
    app._rerender?.();
    expect(runs).toEqual(flicker("Flicker", "unmount"));
    expect(errors).toEqual([report(flicker("Flicker", "unmount"), "tile.unmount(Flicker)")]);
    expect(root.textContent).toBe("");
    toggles = false;
    flick.set(true);
    app._rerender?.();
    expect(runs).toEqual([...flicker("Flicker", "unmount"), "tile.mount(Flicker)"]);
    expect(errors).toHaveLength(1);
    dispose();
  });

  it.each([
    { copies: 2, ran: 40 },
    { copies: 3, ran: 60 },
  ])("stops a chain whose events have $copies reducers each after $ran reducer runs, reporting once", ({
    copies,
    ran,
  }) => {
    const errors = captureConsole("error");
    const runs: string[] = [];
    const flick = toggling("Flicker", runs, () => true, copies);
    const app: AppShape = bareApp({
      reducers: flick.reducers,
      root: () => column(flick.node()),
    });
    const { dispose } = mount(app, root);
    // Each event's first reducer starts the next render; the others run as the chain unwinds, and
    // the renders they start run no reducer.
    const unwinding = flicker("Flicker")
      .reverse()
      .flatMap((event) => Array.from({ length: copies - 1 }, () => event));
    expect(runs).toEqual([...flicker("Flicker"), ...unwinding]);
    expect(runs).toHaveLength(ran);
    expect(errors).toEqual([report(flicker("Flicker"), "tile.mount(Flicker)")]);
    expect(root.textContent).toBe("");
    dispose();
  });

  it("counts the stopped tile as mounted: a later render fires nothing while it stays, and tile.unmount when it leaves", () => {
    const errors = captureConsole("error");
    const runs: string[] = [];
    const flick = toggling("Flicker", runs);
    let label = "a";
    let removed = false;
    const app: AppShape = bareApp({
      reducers: flick.reducers,
      root: () => column([...(removed ? [] : flick.node()), { kind: "text", text: label }]),
    });
    const { dispose } = mount(app, root);
    label = "b";
    app._rerender?.();
    expect(runs).toEqual(flicker("Flicker"));
    expect(errors).toHaveLength(1);
    expect(root.textContent).toBe("Flickerb");
    removed = true;
    app._rerender?.();
    expect(runs).toEqual([...flicker("Flicker"), "tile.unmount(Flicker)"]);
    expect(errors).toHaveLength(1);
    dispose();
  });

  it("reports the stop as no panic: no app.error reducer runs and no episode records a panic step", () => {
    const errors = captureConsole("error");
    const runs: string[] = [];
    const flick = toggling("Flicker", runs);
    const appErrors: unknown[] = [];
    const app: AppShape = bareApp({
      reducers: [...flick.reducers, onEvent("app.error", () => appErrors.push("app.error"))],
      root: () => column(flick.node()),
    });
    const episodes = recordDriven(app, () => {});
    expect(errors).toHaveLength(1);
    expect(appErrors).toEqual([]);
    expect(episodes.flatMap((e) => e.steps.map((s) => s.kind))).not.toContain("panic");
  });

  it("gives a later chain its own 20 renders", () => {
    const errors = captureConsole("error");
    const runs: string[] = [];
    const flick = toggling("Flicker", runs);
    const blink = toggling("Blink", runs);
    let showBlink = false;
    const app: AppShape = bareApp({
      reducers: [...flick.reducers, ...blink.reducers],
      root: () => column([...flick.node(), ...(showBlink ? blink.node() : [])]),
    });
    const { dispose } = mount(app, root);
    showBlink = true;
    app._rerender?.();
    expect(runs).toEqual([...flicker("Flicker"), ...flicker("Blink")]);
    expect(errors).toEqual([
      report(flicker("Flicker"), "tile.mount(Flicker)"),
      report(flicker("Blink"), "tile.mount(Blink)"),
    ]);
    dispose();
  });

  it.each([
    { runsItTakes: 2, ran: 2, reported: 0 },
    { runsItTakes: 19, ran: 19, reported: 0 },
    { runsItTakes: 20, ran: 20, reported: 0 },
    { runsItTakes: 21, ran: 20, reported: 1 },
    { runsItTakes: 40, ran: 20, reported: 1 },
  ])("runs a chain that settles after $runsItTakes reducer runs as far as $ran, reporting $reported time(s)", ({
    runsItTakes,
    ran,
    reported,
  }) => {
    const errors = captureConsole("error");
    const runs: string[] = [];
    const flick = toggling("Flicker", runs, (run) => run < runsItTakes);
    const app: AppShape = bareApp({
      reducers: flick.reducers,
      root: () => column(flick.node()),
    });
    const { dispose } = mount(app, root);
    expect(runs).toHaveLength(ran);
    expect(errors).toHaveLength(reported);
    dispose();
  });

  it("counts renders in a row, not the reducers one render runs side by side", () => {
    const errors = captureConsole("error");
    const tiles = Array.from({ length: 25 }, (_, i) => `T${i}`);
    const ran: string[] = [];
    let label = 0;
    const app: AppShape = bareApp({
      reducers: tiles.map((t) =>
        onEvent(`tile.mount(${JSON.stringify(t)})`, () => {
          ran.push(t);
          label += 1;
        }),
      ),
      root: () => column([...tiles.map(userTile), { kind: "text", text: String(label) }]),
    });
    const { dispose } = mount(app, root);
    expect(ran).toEqual(tiles);
    expect(errors).toEqual([]);
    dispose();
  });
});

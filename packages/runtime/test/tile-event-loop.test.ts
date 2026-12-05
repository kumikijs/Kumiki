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
  `[kumiki] tile.mount and tile.unmount reducers started more than 20 renders in a row: ${[...chain, notRun].join(" -> ")} — stopped, ${notRun} not run`;

/** The 20 events whose reducers start the renders of a tile hidden on mount and shown on unmount. */
const flicker = (tile: string): string[] =>
  Array.from({ length: 20 }, (_, i) => `tile.${i % 2 === 0 ? "mount" : "unmount"}(${tile})`);

/**
 * `tile` on screen while `shown()`, with a `tile.mount` reducer that hides it and a `tile.unmount`
 * reducer that shows it again, while `toggles(run)` holds for the run they are on.
 */
function toggling(tile: string, runs: string[], toggles: (run: number) => boolean = () => true) {
  let visible = true;
  const reducers = [
    onEvent(`tile.mount(${JSON.stringify(tile)})`, () => {
      runs.push(`tile.mount(${tile})`);
      if (toggles(runs.length)) visible = false;
    }),
    onEvent(`tile.unmount(${JSON.stringify(tile)})`, () => {
      runs.push(`tile.unmount(${tile})`);
      if (toggles(runs.length)) visible = true;
    }),
  ];
  return { reducers, node: (): TileNode[] => (visible ? [userTile(tile)] : []) };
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
    // `Shadow` comes and goes with `Flicker` and has no reducer, so the stop skips nothing of it.
    const withShadow = (nodes: TileNode[]): TileNode[] =>
      nodes.length > 0 ? [...nodes, userTile("Shadow")] : nodes;
    const app: AppShape = bareApp({
      reducers: flick.reducers,
      root: () => column(armed ? withShadow(flick.node()) : []),
    });
    const { dispose } = mount(app, root);
    armed = true;
    app._rerender?.();
    expect(runs).toEqual(flicker("Flicker"));
    expect(errors).toEqual([report(flicker("Flicker"), "tile.mount(Flicker)")]);
    expect(root.textContent).toBe("FlickerShadow");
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

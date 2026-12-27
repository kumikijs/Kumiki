import type { AppShape, EpisodeLogEntry, SlotMeta } from "@kumikijs/runtime";
import {
  _stdlibTest,
  hydrate,
  mount,
  renderToString,
  replayEpisodes,
  runScenario,
} from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import * as _stdlibCore from "../src/stdlib.ts";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

/** Values a slot named `__proto__` starts at and is written to. */
type Values = { of: string; start: unknown; next: unknown };

const VALUES: Values[] = [
  { of: "an Int", start: 7, next: 8 },
  // An object, unlike an `Int`, is one a plain `__proto__` assignment would make the prototype.
  { of: "a Map", start: { a: 1 }, next: { a: 1, b: 2 } },
];

/** A table whose only own entry is `__proto__`, holding `value`. */
const holding = <T>(value: T): Record<string, T> => Object.fromEntries([["__proto__", value]]);

/** `table`'s own `__proto__` entry, or a note that it has none. */
const ownProto = (table: Record<string, unknown> | undefined): unknown =>
  table && Object.hasOwn(table, "__proto__") ? table.__proto__ : "no own entry";

/**
 * An app with one slot, named `__proto__`, starting at `start`; a reducer `bump` that writes
 * `wrote` to it; and a root that shows the slot's own entry.
 */
function protoApp(start: unknown, wrote: unknown): AppShape {
  const app: AppShape = bareApp({
    slots: holding<SlotMeta>({ value: start }),
    reducers: [
      {
        name: "bump",
        event: { kind: "ui", ev: "click" },
        apply: () => ({ slots: holding(wrote), emits: [] }),
      },
    ],
  });
  app.root = () => ({ kind: "text", text: `proto: ${JSON.stringify(ownProto(app.live))}` });
  return app;
}

/** One click on `bump`, whose log says it wrote `after` over `before`. */
const bumpEpisode = (before: unknown, after: unknown): EpisodeLogEntry => ({
  id: "ep_bump",
  trigger: { kind: "ui.click", target: "Bump" },
  status: "completed",
  steps: [
    {
      kind: "reducer",
      name: "bump",
      "slot-diffs": [{ name: "__proto__", before, after }],
      emits: [],
    },
    { kind: "signal-update", "dirty-slots": ["__proto__"] },
  ],
});

describe.each(VALUES)("a slot named __proto__ holding $of is a slot", ({ start, next }) => {
  it("in the live table a mount builds", () => {
    const app = protoApp(start, next);
    const root = freshRoot();
    mount(app, root);
    expect([ownProto(app.live), root.textContent]).toEqual([
      start,
      `proto: ${JSON.stringify(start)}`,
    ]);
  });

  it("in a server render and the snapshot it hands the client", async () => {
    const app = protoApp(start, next);
    const { html, snapshot } = await renderToString(app);
    expect([ownProto(snapshot.slots), html.includes(`proto: ${JSON.stringify(start)}`)]).toEqual([
      start,
      true,
    ]);
  });

  it.each([
    ["its default", {}, start],
    ["the seed a test gives", holding(next), next],
  ])("in the live table a test resets, at %s", (_, given, held) => {
    const app = protoApp(start, next);
    const live: Record<string, unknown> = {};
    _stdlibTest.resetLive(live, app.slots, given);
    expect(ownProto(live)).toEqual(held);
  });

  it("in what a `run-reducer` step answers, and in the live table it hands back", () => {
    const app = protoApp(start, next);
    const live = holding(start);
    const answer = _stdlibTest.runReducerStep({ ...app, live }, undefined, "bump", {});
    expect([ownProto(answer.slots), ownProto(live)]).toEqual([next, start]);
  });

  it("in what a reducer-test reports", () => {
    const app = protoApp(start, next);
    const result = _stdlibTest.runReducerTest({
      name: "bumps",
      target: "bump",
      givenSlots: holding(start),
      slotMetas: app.slots,
      result: { slots: holding(next), emits: [] },
      panic: null,
      expect: { kind: "state", slots: holding(next), effects: [] },
    });
    expect([result.pass, result.actual]).toEqual([
      true,
      `slots={"__proto__":${JSON.stringify(next)}} effects=[]`,
    ]);
  });

  it.each([
    ["the value it logged", next, true],
    ["another value", start, false],
  ])("in an episode-test's from-log check, when the replay writes %s", (_, wrote, pass) => {
    const result = _stdlibTest.runEpisodeTest({
      name: "replays",
      app: { ...protoApp(start, wrote), live: {}, http: undefined },
      episodes: [bumpEpisode(start, next)],
      mocks: {},
      expect: { slotsEqual: "from-log", noPanics: true },
    });
    expect([result.pass, result.diffAt]).toEqual([pass, pass ? undefined : "slots.__proto__"]);
  });

  it("in the final slots a replay reports", () => {
    const report = replayEpisodes({
      app: { ...protoApp(start, next), live: {}, http: undefined },
      episodes: [bumpEpisode(start, next)],
      mocks: {},
      observer: () => "continue",
    });
    expect(ownProto(report.finalSlots)).toEqual(next);
  });

  it("in the state a scenario reads", async () => {
    // JSON.parse makes "__proto__" an own key, as a scenario file read from disk has it.
    const state = JSON.parse(`{"__proto__": ${JSON.stringify(start)}}`);
    const report = await runScenario(protoApp(start, next), freshRoot(), {
      steps: [{ expect: { state } }],
    });
    expect(report.steps.map((s) => [s.ok, s.errors, ownProto(s.state)])).toEqual([
      [true, [], start],
    ]);
  });

  it("in the live table a hydrate starts from the snapshot, when the client's initial value threw", async () => {
    const rendered = await renderToString(protoApp(start, next));
    // A `live` with no entry for the slot, as the compiled module leaves one whose initial value threw.
    const client = bareApp({
      slots: holding(_stdlibCore.slotInitial("__proto__", () => _stdlibCore.index([1, 2], 5))),
      live: {},
    });
    client.root = () => ({ kind: "text", text: `proto: ${JSON.stringify(ownProto(client.live))}` });
    const root = freshRoot();
    root.innerHTML = rendered.html;
    hydrate(client, root, rendered);
    expect([ownProto(client.live), root.textContent]).toEqual([
      start,
      `proto: ${JSON.stringify(start)}`,
    ]);
  });
});

describe("a snapshot entry named __proto__ for a slot the client does not declare", () => {
  it("is dropped, so it does not become the prototype of the client's live table", async () => {
    const server = bareApp({
      slots: { ...holding<SlotMeta>({ value: { route: "polluted", n: 9 } }), n: { value: 1 } },
    });
    server.root = () => ({ kind: "text", text: "page" });
    const rendered = await renderToString(server);
    const client = bareApp({ slots: { n: { value: 1 } }, live: { n: 1 } });
    client.root = () => ({ kind: "text", text: "page" });
    const root = freshRoot();
    root.innerHTML = rendered.html;
    hydrate(client, root, rendered);
    const live = client.live ?? {};
    expect([Object.getPrototypeOf(live) === Object.prototype, ownProto(live), live.route]).toEqual([
      true,
      "no own entry",
      expect.objectContaining({ path: expect.any(String) }),
    ]);
  });
});

describe("an app theme naming a slot", () => {
  it.each(["n", "__proto__"])("follows the value of the slot %s", (slot) => {
    const app = bareApp({
      slots: Object.fromEntries([[slot, { value: "Dark" }]]),
      themes: {
        Light: { colors: { surface: "rgb(1, 1, 1)" } },
        Dark: { colors: { surface: "rgb(2, 2, 2)" } },
      },
      themeName: slot,
      root: () => ({
        kind: "box",
        children: [],
        props: { style: { background: _stdlibCore.token("colors", ["surface"]) } },
      }),
    });
    const root = freshRoot();
    mount(app, root);
    const box = root.querySelector<HTMLElement>('[data-kumiki-tile="box"]');
    expect(box?.style.background).toBe("rgb(2, 2, 2)");
  });
});

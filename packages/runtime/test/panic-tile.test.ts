import type { AppShape, CaughtPanic, EpisodeStep, PanicStep, TileNode } from "@kumikijs/runtime";
import { _stdlib, mount } from "@kumikijs/runtime";
import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { bareApp, boundaryAround, lifecycleReducer } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountLogged } from "./helpers/episode-apps.ts";

const boom = (): TileNode => {
  _stdlib.panic("no secret");
  return { kind: "text", text: "unreachable" };
};

const text = (s: string): TileNode => ({ kind: "text", text: s });

/** `/` renders `Page`, whose body is `body` once `reveal` has written `shown`. */
function routedTo(body: () => TileNode, reducers: AppShape["reducers"] = []): AppShape {
  const app: AppShape = bareApp({
    slots: { shown: { value: false } },
    reducers: [
      {
        name: "reveal",
        event: { kind: "ui", ev: "click" },
        apply: () => ({ slots: { shown: true }, emits: [] }),
      },
      {
        name: "breaks",
        event: { kind: "ui", ev: "click" },
        apply: () => {
          _stdlib.panic("boom in reducer");
          return { slots: {}, emits: [] };
        },
      },
      ...reducers,
    ],
    routes: [{ pattern: "/", name: "Page", tile: () => (app.live?.shown ? body() : text("calm")) }],
  });
  return app;
}

const panicsIn = (steps: readonly EpisodeStep[] = []): PanicStep[] =>
  steps.filter((s): s is PanicStep => s.kind === "panic");

function panicsAfter(app: AppShape, reducer: string): PanicStep[] {
  const mounted = mountLogged(app);
  onTestFinished(mounted.dispose);
  mounted.dispatch(reducer, {});
  return panicsIn(mounted.logger.list().at(-1)?.steps);
}

beforeEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("a panic step names the tile a render panic is attributed to", () => {
  it("is the route target for one no boundary caught, beside the phase in location", () => {
    captureConsole();
    const panics = panicsAfter(routedTo(boom), "reveal");
    expect(panics).toMatchObject([{ location: "render", tile: "Page" }]);
  });

  it("is on both steps when the render after a route.error reducer panics as well", () => {
    captureConsole();
    const still = lifecycleReducer('route.error("/")', () => ({ slots: {}, emits: [] }));
    const panics = panicsAfter(routedTo(boom, [still]), "reveal");
    expect(panics).toMatchObject([
      { location: "render", tile: "Page" },
      { location: "render", tile: "Page" },
    ]);
  });

  it("is the location the fallback was given for one a boundary caught", () => {
    const panics = panicsAfter(
      routedTo(() => boundaryAround("Risky", boom)),
      "reveal",
    );
    expect(panics).toMatchObject([{ location: "Risky", tile: "Risky", handled: true }]);
  });

  it.each([
    { name: "a reducer panic", app: () => routedTo(boom), reducer: "breaks" },
    {
      name: "a render panic that escaped no route target",
      app: () => {
        const app: AppShape = routedTo(boom);
        delete app.routes;
        app.root = () => (app.live?.shown ? boom() : text("calm"));
        return app;
      },
      reducer: "reveal",
    },
  ])("is absent for $name", ({ app, reducer }) => {
    captureConsole();
    const panics = panicsAfter(app(), reducer);
    expect(panics).toHaveLength(1);
    expect(panics[0]).not.toHaveProperty("tile");
  });
});

describe("onCaughtPanic", () => {
  const alwaysBroken = (): AppShape => bareApp({ root: () => boundaryAround("Risky", boom) });

  it("is told of a panic a boundary caught in the first render, with no episode logger", () => {
    const root = freshRoot();
    const caught: CaughtPanic[] = [];
    const { dispose } = mount(alwaysBroken(), root, { onCaughtPanic: (p) => caught.push(p) });
    onTestFinished(dispose);
    expect(caught).toEqual([{ message: "no secret", tile: "Risky" }]);
    expect(root.textContent).toBe("fallback episode: (none)");
  });

  it("is not told of a panic no boundary caught", () => {
    captureConsole();
    const caught: CaughtPanic[] = [];
    const { dispose } = mount(bareApp({ root: boom }), freshRoot(), {
      onCaughtPanic: (p) => caught.push(p),
    });
    onTestFinished(dispose);
    expect(caught).toEqual([]);
  });

  it("does not cost the fallback when it throws", () => {
    const root = freshRoot();
    const { dispose } = mount(alwaysBroken(), root, {
      onCaughtPanic: () => {
        throw new Error("the listener broke");
      },
    });
    onTestFinished(dispose);
    expect(root.textContent).toBe("fallback episode: (none)");
  });
});

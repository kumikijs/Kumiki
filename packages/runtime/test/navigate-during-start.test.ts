import type { AppShape, EmitSpec, ParsedRoute } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { mountRouted } from "./helpers/routing.ts";

let root: HTMLElement;
beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  root.remove();
});

/** Routes `/a` and `/b`, recording in `ran` each lifecycle event below as its reducer runs. */
function recordingApp(emits: { init?: EmitSpec[]; start?: EmitSpec[]; leaveA?: EmitSpec[] }): {
  app: AppShape;
  ran: string[];
} {
  const ran: string[] = [];
  const recorded = (name: string, emitted: EmitSpec[] = []) =>
    lifecycleReducer(name, () => {
      ran.push(name);
      return { slots: {}, emits: emitted };
    });
  const app = bareApp({
    caps: ["nav.push", "notification.show"],
    init: emits.init ?? [],
    reducers: [
      recorded("app.start", emits.start),
      recorded('route.enter("/a")'),
      recorded('route.leave("/a")', emits.leaveA),
      recorded('route.enter("/b")'),
    ],
  });
  app.routes = [
    { pattern: "/a", tile: () => ({ kind: "text", text: "page a" }) },
    { pattern: "/b", tile: () => ({ kind: "text", text: "page b" }) },
  ];
  return { app, ran };
}

const navigate = (path: string): EmitSpec => ({ effect: "navigate", args: [{ path }] });
const shownPath = (app: AppShape): string => (app.live?.route as ParsedRoute).path;

describe("a navigate made while the app starts on /a", () => {
  it.each([
    {
      to: "/b",
      init: ['route.leave("/a")', 'route.enter("/b")', "app.start"],
      start: ["app.start", 'route.leave("/a")', 'route.enter("/b")'],
    },
    {
      to: "/a",
      init: ['route.enter("/a")', "app.start"],
      start: ["app.start", 'route.enter("/a")'],
    },
    // A jump within the page enters no route, so /a is still to be entered.
    {
      to: "/a#there",
      init: ["app.start", 'route.enter("/a")'],
      start: ["app.start", 'route.enter("/a")'],
    },
  ])("enters each route once, moving to $to", ({ to, init, start }) => {
    const byInit = recordingApp({ init: [navigate(to)] });
    mountRouted(byInit.app, root);
    const byStart = recordingApp({ start: [navigate(to)] });
    mountRouted(byStart.app, freshRoot(root));

    expect(byInit.ran).toEqual(init);
    expect(byStart.ran).toEqual(start);
  });

  it("still enters /a while a leave guard's dialog holds the move", () => {
    const confirm: EmitSpec = {
      effect: "confirm",
      args: [{ title: "Leave?", onYes: "yes", onNo: "no" }],
    };
    const { app, ran } = recordingApp({ init: [navigate("/b")], leaveA: [confirm] });
    mountRouted(app, root);

    expect(ran).toEqual(['route.leave("/a")', "app.start", 'route.enter("/a")']);
    expect(shownPath(app)).toBe("/a");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AppShape,
  BuiltinInstaller,
  MountedApp,
  ParsedRoute,
  ReducerSpec,
  TileNode,
} from "../src/core.ts";
import {
  layoutPatchers,
  layoutTiles,
  mount,
  mountCore,
  routing,
  textPatchers,
  textTiles,
} from "../src/index.ts";
import { bareApp } from "./helpers/app.ts";
import { answer, dialogs } from "./helpers/confirm.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot } from "./helpers/dom.ts";
import { SINK_DOWN, throwingLogger } from "./helpers/episode-apps.ts";

type Hooked = Partial<MountedApp> & AppShape;

let target: HTMLElement;
beforeEach(() => {
  target = freshRoot();
});
afterEach(() => {
  target.remove();
  for (const m of dialogs()) m.remove();
  vi.restoreAllMocks();
});

function leaveGuardApp(editPattern = "/edit"): AppShape {
  const app: AppShape = {
    slots: {
      dirty: { value: false },
      saved: { value: 0 },
      visits: { value: 0 },
      abouts: { value: 0 },
      editorEnters: { value: 0 },
      stays: { value: 0 },
    },
    caps: ["notification.show", "nav.back"],
    reducers: [
      {
        name: "edit",
        selector: { tile: "EditField" },
        event: { kind: "ui", ev: "input" },
        apply: (slots) => ({ slots: { ...slots, dirty: true }, emits: [] }),
      },
      {
        name: "save",
        selector: { tile: "SaveBtn" },
        event: { kind: "ui", ev: "click" },
        apply: (slots) => ({
          slots: { ...slots, dirty: false, saved: (slots.saved as number) + 1 },
          emits: [],
        }),
      },
      {
        name: "guardEdit",
        event: { kind: "lifecycle", name: `route.leave(${JSON.stringify(editPattern)})` },
        apply: (slots) => ({
          slots,
          emits: slots.dirty
            ? [
                {
                  effect: "confirm",
                  args: [
                    {
                      title: "Discard changes?",
                      message: "You have unsaved edits.",
                      onYes: "continueLeave",
                      onNo: "stayHere",
                    },
                  ],
                },
              ]
            : [],
        }),
      },
      {
        name: "onEnterHome",
        event: { kind: "lifecycle", name: 'route.enter("/")' },
        apply: (slots) => ({
          slots: { ...slots, visits: (slots.visits as number) + 1 },
          emits: [],
        }),
      },
      {
        name: "onEnterAbout",
        event: { kind: "lifecycle", name: 'route.enter("/about")' },
        apply: (slots) => ({
          slots: { ...slots, abouts: (slots.abouts as number) + 1 },
          emits: [],
        }),
      },
      {
        name: "onEnterEditor",
        event: { kind: "lifecycle", name: `route.enter(${JSON.stringify(editPattern)})` },
        apply: (slots) => ({
          slots: { ...slots, editorEnters: (slots.editorEnters as number) + 1 },
          emits: [],
        }),
      },
      {
        name: "goBack",
        event: { kind: "ui", ev: "click" },
        apply: (slots) => ({ slots, emits: [{ effect: "navigate-back", args: [{}] }] }),
      },
      {
        name: "continueLeave",
        event: { kind: "ui", ev: "click" },
        apply: (slots) => ({ slots: { ...slots, dirty: false }, emits: [] }),
      },
      {
        name: "stayHere",
        event: { kind: "ui", ev: "click" },
        apply: (slots) => ({
          slots: { ...slots, stays: (slots.stays as number) + 1 },
          emits: [],
        }),
      },
    ],
    effects: {},
    init: [],
    routes: [
      {
        pattern: "/",
        tile: () => ({
          kind: "page",
          children: [
            { kind: "heading", text: "Home" },
            { kind: "link", to: "/edit", text: "Go edit" },
          ],
        }),
      },
      {
        pattern: "/about",
        tile: () => ({ kind: "page", children: [{ kind: "heading", text: "About" }] }),
      },
      {
        pattern: editPattern,
        tile: () => ({
          kind: "page",
          children: [
            { kind: "heading", text: "Editor" },
            { kind: "link", to: "/", text: "Back home" },
          ],
        }),
      },
    ],
  };
  return app;
}

describe("installConfirm — confirm effect registration", () => {
  it("registers the confirm effect behind notification.show", async () => {
    const app = bareApp({ caps: ["notification.show"], routes: [] });
    const handle = mount(app, target);
    expect(app.effects.confirm).toBeDefined();
    expect(app.effects.confirm?.cap).toBe("notification.show");
    handle.dispose();
  });
});

describe("route.leave guard with confirm — Yes commits the transition", () => {
  it("holds nav until Yes, then commits + fires onYes reducer + route.enter", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      expect(app.live?.dirty).toBe(true);
      expect(dialogs()).toHaveLength(0);

      app._navigate?.("/");
      await Promise.resolve();
      await Promise.resolve();
      expect(dialogs(), "confirm modal must appear").toHaveLength(1);
      expect(target.textContent).toContain("Editor");
      expect(target.textContent).not.toContain("Home");

      // continueLeave runs first, then the held transition commits.
      answer(dialogs()[0], "yes");
      await Promise.resolve();

      expect(dialogs()).toHaveLength(0);
      expect(app.live?.dirty).toBe(false);
      expect(target.textContent).toContain("Home");
      expect(app.live?.visits).toBe(1);
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard with confirm — No reverts the transition", () => {
  it("rolls back to the old route on No and runs the onNo reducer", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await Promise.resolve();
      await Promise.resolve();
      expect(dialogs()).toHaveLength(1);

      answer(dialogs()[0], "no");
      await Promise.resolve();

      expect(dialogs()).toHaveLength(0);
      expect(app.live?.stays).toBe(1);
      expect(app.live?.dirty).toBe(true);
      expect(app.live?.visits).toBe(0);
      expect(target.textContent).toContain("Editor");
      expect(target.textContent).not.toContain("Home");
    } finally {
      handle.dispose();
    }
  });

  it("never opens a confirm modal when the guard's condition is false", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._navigate?.("/");
      await Promise.resolve();
      expect(dialogs()).toHaveLength(0);
      expect(target.textContent).toContain("Home");
      expect(app.live?.visits).toBe(1);
    } finally {
      handle.dispose();
    }
  });
});

/** The ambient URL the history router reads and writes. */
function href(): string {
  return location.pathname + location.search + location.hash;
}

/** Mount on the history router at `start`, with unsaved edits. */
function mountDirtyAt(app: Hooked, start: string): { dispose: () => void } {
  history.replaceState(null, "", start);
  const handle = mount(app, target);
  app._dispatch?.("edit", {});
  expect(app.live?.dirty).toBe(true);
  return handle;
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("route.leave guard — what counts as leaving", () => {
  it("a query-only move stays on the route, so the guard never asks", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mountDirtyAt(app, "/edit?tab=a");
    try {
      app._navigate?.("/edit?tab=b");
      await settle();
      expect(dialogs()).toHaveLength(0);
      expect(href()).toBe("/edit?tab=b");
      expect((app.live?.route as ParsedRoute).query).toEqual({ tab: "b" });
    } finally {
      handle.dispose();
    }
  });

  it("a hash-only move stays on the route, so the guard never asks", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mountDirtyAt(app, "/edit?tab=a");
    try {
      app._navigate?.("#notes");
      await settle();
      expect(dialogs()).toHaveLength(0);
      expect(href()).toBe("/edit?tab=a#notes");
      const route = app.live?.route as ParsedRoute;
      expect(route.query).toEqual({ tab: "a" });
      expect(route.hash).toEqual({ _tag: "Some", _0: "notes" });
    } finally {
      handle.dispose();
    }
  });

  it("a move to the path already shown stays on the route, so the guard never asks", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mountDirtyAt(app, "/edit");
    try {
      app._navigate?.("/edit");
      await settle();
      expect(dialogs()).toHaveLength(0);
      expect(href()).toBe("/edit");
      expect(app.live?.dirty).toBe(true);
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — No on a move within one pattern", () => {
  it("keeps the old URL whole: path, query and hash", async () => {
    const app = leaveGuardApp("/todos/:id/edit") as Hooked;
    const handle = mountDirtyAt(app, "/todos/1/edit?tab=a#notes");
    try {
      app._navigate?.("/todos/2/edit");
      await settle();
      expect(dialogs(), "a params-only move leaves todo 1").toHaveLength(1);
      expect(href()).toBe("/todos/1/edit?tab=a#notes");

      answer(dialogs()[0], "no");
      await Promise.resolve();

      expect(dialogs()).toHaveLength(0);
      expect(href()).toBe("/todos/1/edit?tab=a#notes");
      const route = app.live?.route as ParsedRoute;
      expect(route.params).toEqual({ id: "1" });
      expect(route.query).toEqual({ tab: "a" });
      expect(route.hash).toEqual({ _tag: "Some", _0: "notes" });
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — No on a path that begins `//`", () => {
  it.each([
    ["history", "//localhost:3000/b"],
    ["history", "//b"],
    ["memory", "//localhost:3000/b"],
    ["memory", "//b"],
  ] as const)("under the %s router, puts back the path %s, which names no host", async (router, path) => {
    const app = leaveGuardApp("/*") as Hooked;
    // Written `/.//…` so the history router's `replaceState` takes it as a path of this origin.
    const start = `/.${path}`;
    const handle =
      router === "history"
        ? mountDirtyAt(app, start)
        : mount(app, target, { router: "memory", initialPath: start });
    try {
      if (router === "memory") app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      expect(dialogs()).toHaveLength(1);

      answer(dialogs()[0], "no");
      await Promise.resolve();

      // Unguarded now, a hash-only move goes wherever the router was put back to.
      app._dispatch?.("save", {});
      app._navigate?.("#top");
      await settle();
      expect(dialogs()).toHaveLength(0);
      const route = app.live?.route as ParsedRoute;
      expect([route.path, route.hash]).toEqual([path, { _tag: "Some", _0: "top" }]);
      if (router === "history") expect(href()).toBe(`${path}#top`);
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard beside a notification.show provider", () => {
  it("asks through the built-in modal; the provider is handed nothing", async () => {
    const seen: unknown[] = [];
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, {
      router: "memory",
      initialPath: "/edit",
      providers: {
        "notification.show": (input) => {
          seen.push(input);
          return { kind: "ok", value: null };
        },
      },
    });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      expect(seen).toEqual([]);
      answer(dialogs()[0], "yes");
      await Promise.resolve();
      expect(target.textContent).toContain("Home");
      expect(app.live?.visits).toBe(1);
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — a navigation while a move is held", () => {
  it("replaces the held move: its modal closes unanswered and the guard asks again", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      const [held] = dialogs();
      expect(held).toBeDefined();

      app._navigate?.("/about");
      await settle();
      expect(held?.isConnected).toBe(false);
      expect(dialogs()).toHaveLength(1);
      // Closing it answered nothing: neither reducer ran.
      expect(app.live?.stays).toBe(0);
      expect(app.live?.dirty).toBe(true);
      expect(target.textContent).toContain("Editor");

      answer(dialogs()[0], "yes");
      await Promise.resolve();
      expect((app.live?.route as ParsedRoute).path).toBe("/about");
      expect(app.live?.abouts).toBe(1);
      expect(app.live?.visits).toBe(0);
    } finally {
      handle.dispose();
    }
  });

  it("is replaced by a navigation the answer's reducer emits, which the answer then leaves be", async () => {
    const app = leaveGuardApp() as Hooked;
    app.caps.push("nav.push");
    const stayHere = app.reducers.find((r) => r.name === "stayHere");
    if (!stayHere) throw new Error("no stayHere");
    // No that goes somewhere else instead, edits still unsaved.
    stayHere.apply = (slots) => ({
      slots,
      emits: [{ effect: "navigate", args: [{ path: "/about" }] }],
    });
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      answer(dialogs()[0], "no");
      await settle();
      // The guard asked about /about, and No on the first move reverted nothing.
      expect(dialogs()).toHaveLength(1);
      expect(target.textContent).toContain("Editor");

      answer(dialogs()[0], "yes");
      await Promise.resolve();
      expect((app.live?.route as ParsedRoute).path).toBe("/about");
      expect(app.live?.abouts).toBe(1);
    } finally {
      handle.dispose();
    }
  });

  it("is settled only by the guard's modal, not by one another reducer opens", async () => {
    const app = leaveGuardApp() as Hooked;
    app.reducers.push({
      name: "askOther",
      event: { kind: "ui", ev: "click" },
      apply: (slots) => ({
        slots,
        emits: [{ effect: "confirm", args: [{ title: "Other?", onYes: "stayHere" }] }],
      }),
    });
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      app._dispatch?.("askOther", {});
      await settle();
      const [guardModal, other] = dialogs();
      answer(other, "yes");
      await Promise.resolve();
      expect(app.live?.stays).toBe(1);
      expect(target.textContent).toContain("Editor");
      expect(guardModal?.isConnected).toBe(true);

      answer(dialogs()[0], "yes");
      await Promise.resolve();
      expect(target.textContent).toContain("Home");
    } finally {
      handle.dispose();
    }
  });

  it("is dropped by a navigation the guard lets through: the dialog closes and the app moves", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      expect(dialogs()).toHaveLength(1);

      app._dispatch?.("save", {});
      app._navigate?.("/about");
      await settle();
      expect(dialogs()).toEqual([]);
      expect((app.live?.route as ParsedRoute).path).toBe("/about");
      expect(app.live?.abouts).toBe(1);
      expect(app.live?.visits).toBe(0);
      expect(app.live?.stays).toBe(0);
      expect(target.textContent).toContain("About");
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — a confirm that opens no dialog", () => {
  const mountAtEdit = { router: "memory", initialPath: "/edit" } as const;

  /** Each request handed to a host's own `confirm`. */
  const hostAsked: unknown[] = [];
  beforeEach(() => {
    hostAsked.length = 0;
  });

  /**
   * A `confirm` a host installs in place of the runtime's, settling without opening a dialog. The
   * spec provides for none, since the dialog is always the runtime's own; this pins what a host
   * that installs one anyway gets.
   */
  const confirmWithoutDialog: BuiltinInstaller = (app) => {
    app.effects.confirm = {
      name: "confirm",
      cap: "notification.show",
      invoke: async (input) => {
        hostAsked.push(input);
        return { kind: "ok", value: null };
      },
    };
  };

  it.each([
    {
      how: "the mountCore host installed no confirm",
      start: (app: Hooked) =>
        mountCore(app, target, {
          ...mountAtEdit,
          tiles: { ...layoutTiles, ...textTiles },
          tilePatchers: { ...layoutPatchers, ...textPatchers },
          routing,
        }),
      reported: [
        '[kumiki] panic in effect "confirm": effect "confirm" is not declared in app.effects',
      ],
      hostAsks: 0,
    },
    {
      how: "the capability check refuses it",
      start: (app: Hooked) => {
        app.caps = app.caps.filter((c) => c !== "notification.show");
        return mount(app, target, mountAtEdit);
      },
      reported: [
        '[kumiki] panic in effect "confirm": capability "notification.show" is not declared in app.caps',
      ],
      hostAsks: 0,
    },
    {
      how: "the host's episode logger throws as it records the confirm starting",
      start: (app: Hooked) =>
        mount(app, target, {
          ...mountAtEdit,
          episodeLogger: throwingLogger("recordEffectStart", (name) => name === "confirm"),
        }),
      reported: [expect.stringContaining(SINK_DOWN)],
      hostAsks: 0,
    },
    {
      how: "a host replaces confirm, against the spec, with one that opens none",
      start: (app: Hooked) =>
        mount(app, target, { ...mountAtEdit, builtins: [confirmWithoutDialog] }),
      reported: [],
      hostAsks: 1,
    },
  ])("makes the move as if the guard had not asked when $how", ({ start, reported, hostAsks }) => {
    const errors = captureConsole("error");
    const app = leaveGuardApp() as Hooked;
    const handle = start(app);
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      expect(dialogs()).toEqual([]);
      expect((app.live?.route as ParsedRoute).path).toBe("/");
      expect(app.live?.visits).toBe(1);
      expect(target.textContent).toContain("Home");
      // Nothing answered, so neither the Yes nor the No reducer ran.
      expect(app.live?.dirty).toBe(true);
      expect(app.live?.stays).toBe(0);
      expect(errors).toEqual(reported);
      expect(hostAsked, "requests handed to the host's confirm").toHaveLength(hostAsks);
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — a dialog another reducer opens while the guards run", () => {
  const mountAtEdit = { router: "memory", initialPath: "/edit" } as const;
  const other = "Something else to answer?";

  /** A reducer on `event` that asks a question of its own, answered by the guard's reducers. */
  function asking(name: string, event: string): ReducerSpec {
    return {
      name,
      event: { kind: "lifecycle", name: event },
      apply: (slots) => ({
        slots,
        emits: [
          { effect: "confirm", args: [{ title: other, onYes: "continueLeave", onNo: "stayHere" }] },
        ],
      }),
    };
  }

  const sources = [
    {
      who: "app.error on the guard's failed confirm",
      dirty: true,
      reported: [expect.stringContaining(SINK_DOWN)],
      arm: (app: Hooked) => {
        app.reducers.push(asking("askOnError", "app.error"));
        let confirms = 0;
        // Only the guard's `confirm` fails to start; the one the report's reducer emits opens.
        return {
          episodeLogger: throwingLogger(
            "recordEffectStart",
            (name) => name === "confirm" && ++confirms === 1,
          ),
        };
      },
    },
    {
      who: "app.error on a leave reducer's throw",
      dirty: false,
      reported: [expect.stringContaining('error in reducer "noteLeave": note failed')],
      arm: (app: Hooked) => {
        app.reducers.push(asking("askOnError", "app.error"), {
          name: "noteLeave",
          event: { kind: "lifecycle", name: 'route.leave("/edit")' },
          apply: () => {
            throw new Error("note failed");
          },
        });
        return {};
      },
    },
    {
      who: "tile.mount in a leave reducer's render",
      dirty: false,
      reported: [],
      arm: (app: Hooked) => {
        app.slots.noting = { value: false };
        app.reducers.push(asking("askOnMount", 'tile.mount("LeaveNote")'), {
          name: "noteLeave",
          event: { kind: "lifecycle", name: 'route.leave("/edit")' },
          apply: (slots) => ({ slots: { ...slots, noting: true }, emits: [] }),
        });
        const editor = app.routes?.find((r) => r.pattern === "/edit");
        if (!editor || !("tile" in editor)) throw new Error("no /edit route");
        const note: TileNode = { kind: "box", children: [], props: { _tile: "LeaveNote" } };
        editor.tile = () => ({
          kind: "page",
          children: [{ kind: "heading", text: "Editor" }, ...(app.live?.noting ? [note] : [])],
        });
        return {};
      },
    },
  ];

  it.each(
    sources.flatMap((source) => [
      { ...source, reply: "yes" as const, stays: 0 },
      { ...source, reply: "no" as const, stays: 1 },
    ]),
  )("a dialog opened by $who holds nothing, so the move is made and $reply moves nothing", async ({
    dirty,
    reported,
    arm,
    reply,
    stays,
  }) => {
    const errors = captureConsole("error");
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, { ...mountAtEdit, ...arm(app) });
    try {
      if (dirty) app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      expect(dialogs().map((d) => d.textContent)).toEqual([expect.stringContaining(other)]);
      expect((app.live?.route as ParsedRoute).path).toBe("/");
      expect(app.live?.visits).toBe(1);
      expect(target.textContent).toContain("Home");
      expect(errors).toEqual(reported);

      answer(dialogs()[0], reply);
      await settle();
      expect(dialogs()).toEqual([]);
      expect((app.live?.route as ParsedRoute).path).toBe("/");
      expect(app.live?.visits).toBe(1);
      expect(app.live?.stays).toBe(stays);
      expect(app.live?.dirty).toBe(dirty && reply === "no");
    } finally {
      handle.dispose();
    }
  });

  /** The guard reports a refused emit, whose `app.error` reducer asks, and then asks itself. */
  function askingAfterAReport(app: Hooked, ask: (slots: Record<string, unknown>) => boolean): void {
    app.slots.asked = { value: false };
    app.reducers.push(asking("askOnError", "app.error"));
    const guard = app.reducers.find((r) => r.name === "guardEdit");
    if (!guard) throw new Error("no guardEdit");
    // The refused emit fires `app.error` inside its own dispatch, before the guard's `confirm` is
    // dispatched.
    guard.apply = (slots) =>
      ask(slots)
        ? {
            slots: { ...slots, asked: true },
            emits: [
              { effect: "undeclared", args: [{}] },
              {
                effect: "confirm",
                args: [{ title: "Discard changes?", onYes: "continueLeave", onNo: "stayHere" }],
              },
            ],
          }
        : { slots, emits: [] };
  }

  it.each(
    (["yes", "no"] as const).flatMap((first) =>
      (["yes", "no"] as const).map((reply) => ({ first, reply })),
    ),
  )("leaves the guard's own dialog holding the move when another reducer's opens before it ($first there, then $reply on the guard's)", async ({
    first,
    reply,
  }) => {
    const errors = captureConsole("error");
    const app = leaveGuardApp() as Hooked;
    askingAfterAReport(app, () => true);
    const handle = mount(app, target, mountAtEdit);
    try {
      app._navigate?.("/");
      await settle();
      expect(dialogs().map((d) => d.textContent)).toEqual([
        expect.stringContaining(other),
        expect.stringContaining("Discard changes?"),
      ]);
      expect(errors).toEqual([expect.stringContaining('"undeclared"')]);
      expect(target.textContent).toContain("Editor");

      answer(dialogs()[0], first);
      await settle();
      expect(dialogs().map((d) => d.textContent)).toEqual([
        expect.stringContaining("Discard changes?"),
      ]);
      expect((app.live?.route as ParsedRoute).path).toBe("/edit");
      expect(target.textContent).toContain("Editor");
      expect(app.live?.visits).toBe(0);

      answer(dialogs()[0], reply);
      await settle();
      expect(dialogs()).toEqual([]);
      expect((app.live?.route as ParsedRoute).path).toBe(reply === "yes" ? "/" : "/edit");
      expect(app.live?.visits).toBe(reply === "yes" ? 1 : 0);
      expect(app.live?.stays).toBe([first, reply].filter((r) => r === "no").length);
    } finally {
      handle.dispose();
    }
  });

  it("leaves it open when a navigation replaces the move, so its answer moves nothing", async () => {
    const errors = captureConsole("error");
    const app = leaveGuardApp() as Hooked;
    // The guard asks only about the first move, so the navigation that replaces it goes through.
    askingAfterAReport(app, (slots) => !slots.asked);
    const handle = mount(app, target, mountAtEdit);
    try {
      app._navigate?.("/");
      await settle();
      const [reported, guardDialog] = dialogs();
      expect(guardDialog?.textContent).toContain("Discard changes?");

      app._navigate?.("/about");
      await settle();
      expect(guardDialog?.isConnected).toBe(false);
      expect(reported?.isConnected).toBe(true);
      expect(dialogs().map((d) => d.textContent)).toEqual([expect.stringContaining(other)]);
      expect((app.live?.route as ParsedRoute).path).toBe("/about");
      expect(app.live?.abouts).toBe(1);

      answer(dialogs()[0], "no");
      await settle();
      expect(dialogs()).toEqual([]);
      expect(app.live?.stays).toBe(1);
      expect((app.live?.route as ParsedRoute).path).toBe("/about");
      expect(errors).toEqual([expect.stringContaining('"undeclared"')]);
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — a navigation back to the route still shown", () => {
  it("withdraws the held move: the dialog closes unanswered and the route is not entered again", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      const enters = app.live?.editorEnters;
      app._navigate?.("/");
      await settle();
      expect(dialogs()).toHaveLength(1);

      // Back from the page not gone to yet is the route still shown.
      app._dispatch?.("goBack", {});
      await settle();
      expect(dialogs()).toHaveLength(0);
      expect(app.live?.stays, "No did not run").toBe(0);
      expect(app.live?.dirty, "continueLeave did not run").toBe(true);
      expect(app.live?.editorEnters, "the route never left, so it is not entered").toBe(enters);
      expect(app.live?.visits).toBe(0);
      expect((app.live?.route as ParsedRoute).path).toBe("/edit");
      expect(target.textContent).toContain("Editor");
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — the order of an answer", () => {
  it("runs Yes's reducer before settling, so a navigation it emits is the one that lands", async () => {
    const app = leaveGuardApp() as Hooked;
    app.caps.push("nav.push");
    const continueLeave = app.reducers.find((r) => r.name === "continueLeave");
    if (!continueLeave) throw new Error("no continueLeave");
    continueLeave.apply = (slots) => ({
      slots: { ...slots, dirty: false },
      emits: [{ effect: "navigate", args: [{ path: "/about" }] }],
    });
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      answer(dialogs()[0], "yes");
      await settle();
      expect(dialogs()).toHaveLength(0);
      expect(app.live?.visits, "the held move to / never committed").toBe(0);
      expect(app.live?.abouts).toBe(1);
      expect((app.live?.route as ParsedRoute).path).toBe("/about");
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — Escape", () => {
  function pressEscape(): void {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  }

  it("answers No", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      pressEscape();
      await settle();
      expect(dialogs()).toHaveLength(0);
      expect(app.live?.stays).toBe(1);
      expect(app.live?.visits).toBe(0);
      expect((app.live?.route as ParsedRoute).path).toBe("/edit");
    } finally {
      handle.dispose();
    }
  });

  it("after a drop answers only the dialog that replaced it", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      app._navigate?.("/about");
      await settle();
      pressEscape();
      await settle();
      expect(dialogs()).toHaveLength(0);
      expect(app.live?.stays, "the dropped dialog's No did not run").toBe(1);
      expect((app.live?.route as ParsedRoute).path).toBe("/edit");
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — No after the held move was replaced", () => {
  it("is at the URL of the route still shown", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mountDirtyAt(app, "/edit");
    try {
      app._navigate?.("/");
      await settle();
      app._navigate?.("/about");
      await settle();
      expect(href()).toBe("/edit");
      answer(dialogs()[0], "no");
      await Promise.resolve();
      expect(dialogs()).toHaveLength(0);
      expect(href()).toBe("/edit");
      expect((app.live?.route as ParsedRoute).path).toBe("/edit");
      expect(app.live?.stays).toBe(1);
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — two guards on the route", () => {
  function twoGuardApp(): Hooked {
    const app = leaveGuardApp() as Hooked;
    app.slots.drafts = { value: 0 };
    app.reducers.push(
      {
        name: "guardUpload",
        event: { kind: "lifecycle", name: 'route.leave("/edit")' },
        apply: (slots) => ({
          slots,
          emits: slots.dirty
            ? [{ effect: "confirm", args: [{ title: "Stop the upload?", onNo: "keepDraft" }] }]
            : [],
        }),
      },
      {
        name: "keepDraft",
        event: { kind: "ui", ev: "click" },
        apply: (slots) => ({
          slots: { ...slots, drafts: (slots.drafts as number) + 1 },
          emits: [],
        }),
      },
    );
    return app;
  }

  it.each([
    ["the first", 0],
    ["the second", 1],
  ])("settles the move by %s dialog's answer and closes the other unanswered", async (_which, i) => {
    const app = twoGuardApp();
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      expect(dialogs()).toHaveLength(2);
      answer(dialogs()[i], "yes");
      await settle();
      expect(dialogs()).toHaveLength(0);
      expect(app.live?.stays, "the other dialog's No did not run").toBe(0);
      expect(app.live?.drafts).toBe(0);
      expect(app.live?.visits).toBe(1);
      expect(target.textContent).toContain("Home");
    } finally {
      handle.dispose();
    }
  });

  it("is held by one guard's dialog though the other guard's confirm opened none", () => {
    const errors = captureConsole("error");
    let starts = 0;
    const app = twoGuardApp();
    const handle = mount(app, target, {
      router: "memory",
      initialPath: "/edit",
      episodeLogger: throwingLogger(
        "recordEffectStart",
        (name) => name === "confirm" && ++starts === 1,
      ),
    });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      expect(dialogs().map((d) => d.textContent)).toEqual([
        expect.stringContaining("Stop the upload?"),
      ]);
      expect(target.textContent).toContain("Editor");
      expect(errors).toEqual([expect.stringContaining(SINK_DOWN)]);

      answer(dialogs()[0], "no");
      expect(app.live?.drafts).toBe(1);
      expect(app.live?.visits).toBe(0);
      expect(target.textContent).toContain("Editor");
    } finally {
      handle.dispose();
    }
  });

  it("closes both when the move is dropped", async () => {
    const app = twoGuardApp();
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      const first = dialogs();
      app._navigate?.("/about");
      await settle();
      expect(first.map((d) => d.isConnected)).toEqual([false, false]);
      expect(dialogs(), "both guards asked about /about").toHaveLength(2);
    } finally {
      handle.dispose();
    }
  });

  it.each([
    { reply: "yes", path: "/about", abouts: 1, drafts: 0 },
    { reply: "no", path: "/edit", abouts: 0, drafts: 1 },
  ] as const)("holds the move one guard's navigation replaced it with by the other's dialog, which $reply settles", async ({
    reply,
    path,
    abouts,
    drafts,
  }) => {
    const app = twoGuardApp();
    app.caps.push("nav.push");
    app.slots.redirected = { value: false };
    const first = app.reducers.find((r) => r.name === "guardEdit");
    if (!first) throw new Error("no guardEdit");
    // It sends the move to /about instead, once, and the second guard asks about that move.
    first.apply = (slots) =>
      slots.dirty && !slots.redirected
        ? {
            slots: { ...slots, redirected: true },
            emits: [{ effect: "navigate", args: [{ path: "/about" }] }],
          }
        : { slots, emits: [] };
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      expect(dialogs().map((d) => d.textContent)).toEqual([
        expect.stringContaining("Stop the upload?"),
      ]);
      expect(target.textContent).toContain("Editor");
      expect(app.live?.abouts).toBe(0);

      answer(dialogs()[0], reply);
      await settle();
      expect(dialogs()).toEqual([]);
      expect((app.live?.route as ParsedRoute).path).toBe(path);
      expect(app.live?.abouts).toBe(abouts);
      expect(app.live?.drafts).toBe(drafts);
      expect(app.live?.visits, "the replaced move to / is not entered").toBe(0);
    } finally {
      handle.dispose();
    }
  });

  it("runs no guard after one whose navigation stays on the route, so the second asks nothing", async () => {
    const app = twoGuardApp();
    app.caps.push("nav.push");
    app.slots.uploadAsks = { value: 0 };
    const first = app.reducers.find((r) => r.name === "guardEdit");
    const second = app.reducers.find((r) => r.name === "guardUpload");
    if (!first || !second) throw new Error("no guards");
    first.apply = (slots) => ({
      slots,
      emits: slots.dirty ? [{ effect: "navigate", args: [{ path: "/edit?tab=x" }] }] : [],
    });
    const ask = second.apply;
    second.apply = (slots, binds) => {
      const asked = ask(slots, binds);
      return { ...asked, slots: { ...asked.slots, uploadAsks: (slots.uploadAsks as number) + 1 } };
    };
    const handle = mountDirtyAt(app, "/edit");
    try {
      app._navigate?.("/");
      await settle();
      expect(href()).toBe("/edit?tab=x");
      expect(app.live?.uploadAsks, "the second guard did not run").toBe(0);
      expect(dialogs()).toEqual([]);
      expect(app.live?.visits, "the replaced move to / is not entered").toBe(0);
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — on a parent route", () => {
  it.each([
    { reply: "yes", path: "/", shown: "Home", visits: 1, stays: 0 },
    { reply: "no", path: "/settings/account", shown: "Account", visits: 0, stays: 1 },
  ] as const)("holds the move from its sub-route until $reply settles it", async ({
    reply,
    path,
    shown,
    visits,
    stays,
  }) => {
    const app = leaveGuardApp("/settings/*") as Hooked;
    const settings = app.routes?.find((r) => r.pattern === "/settings/*");
    if (!settings || !("tile" in settings)) throw new Error("no /settings/* route");
    settings.tile = () => ({
      kind: "page",
      children: [
        { kind: "heading", text: "Settings" },
        { kind: "route-outlet", children: [], props: {} },
      ],
    });
    settings.subRoutes = [
      { pattern: "/settings/account", tile: () => ({ kind: "heading", text: "Account" }) },
    ];
    const handle = mount(app, target, { router: "memory", initialPath: "/settings/account" });
    try {
      app._dispatch?.("edit", {});
      app._navigate?.("/");
      await settle();
      expect(dialogs().map((d) => d.textContent)).toEqual([
        expect.stringContaining("Discard changes?"),
      ]);
      expect(target.textContent).toContain("Account");

      answer(dialogs()[0], reply);
      await settle();
      expect(dialogs()).toEqual([]);
      expect((app.live?.route as ParsedRoute).path).toBe(path);
      expect(target.textContent).toContain(shown);
      expect(app.live?.visits).toBe(visits);
      expect(app.live?.stays).toBe(stays);
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — a guard that navigates as well as asking", () => {
  type Order = "confirm-first" | "navigate-first";

  /** Turn the guard into one that, the first time it runs dirty, navigates to `to` and asks. */
  function navigatingGuard(app: Hooked, order: Order, to: string): void {
    app.slots.redirected = { value: false };
    const guard = app.reducers.find((r) => r.name === "guardEdit");
    if (!guard) throw new Error("no guardEdit");
    const navigate = { effect: "navigate", args: [{ path: to }] };
    const ask = {
      effect: "confirm",
      args: [{ title: "Discard changes?", onYes: "continueLeave", onNo: "stayHere" }],
    };
    guard.apply = (slots) =>
      slots.dirty && !slots.redirected
        ? {
            slots: { ...slots, redirected: true },
            emits: order === "navigate-first" ? [navigate, ask] : [ask, navigate],
          }
        : { slots, emits: [] };
  }

  const targets = ["/edit?tab=x", "/edit#notes", "/about"] as const;

  it.each(
    targets.map((to) => ({ to })),
  )("closes the dialog it opened before navigating to $to unanswered, and stays there", async ({
    to,
  }) => {
    const app = leaveGuardApp() as Hooked;
    app.caps.push("nav.push");
    navigatingGuard(app, "confirm-first", to);
    const handle = mountDirtyAt(app, "/edit");
    try {
      app._navigate?.("/");
      await settle();
      expect(dialogs()).toEqual([]);
      expect(href()).toBe(to);
      expect((app.live?.route as ParsedRoute).path).toBe(to.replace(/[?#].*$/, ""));
      expect(app.live?.visits, "the replaced move to / is not entered").toBe(0);
      // Closed unanswered, so neither the Yes nor the No reducer ran.
      expect(app.live?.dirty).toBe(true);
      expect(app.live?.stays).toBe(0);
    } finally {
      handle.dispose();
    }
  });

  it.each(
    targets.flatMap((to) => (["yes", "no"] as const).map((reply) => ({ to, reply }))),
  )("stays at $to it navigated to before asking, and $reply on the dialog moves nothing", async ({
    to,
    reply,
  }) => {
    const app = leaveGuardApp() as Hooked;
    app.caps.push("nav.push");
    navigatingGuard(app, "navigate-first", to);
    const handle = mountDirtyAt(app, "/edit");
    try {
      app._navigate?.("/");
      await settle();
      expect(href()).toBe(to);
      expect(dialogs()).toHaveLength(1);

      answer(dialogs()[0], reply);
      await settle();
      expect(dialogs()).toEqual([]);
      expect(href()).toBe(to);
      expect((app.live?.route as ParsedRoute).path).toBe(to.replace(/[?#].*$/, ""));
      expect(app.live?.visits, "the replaced move to / is not entered").toBe(0);
      expect(app.live?.dirty).toBe(reply === "no");
      expect(app.live?.stays).toBe(reply === "no" ? 1 : 0);
    } finally {
      handle.dispose();
    }
  });

  it.each([
    "confirm-first",
    "navigate-first",
  ] as const)("keeps the move held when the capability check refuses its navigation (%s)", async (order) => {
    const errors = captureConsole("error");
    const app = leaveGuardApp() as Hooked;
    navigatingGuard(app, order, "/edit?tab=x");
    const handle = mountDirtyAt(app, "/edit");
    try {
      app._navigate?.("/");
      await settle();
      expect(errors).toEqual([
        '[kumiki] panic in effect "navigate": capability "nav.push" is not declared in app.caps',
      ]);
      expect(dialogs()).toHaveLength(1);
      expect(target.textContent).toContain("Editor");

      answer(dialogs()[0], "yes");
      await settle();
      expect(href()).toBe("/");
      expect(app.live?.visits).toBe(1);
      expect(target.textContent).toContain("Home");
    } finally {
      handle.dispose();
    }
  });
});

describe("route.leave guard — unmounting while a move is held", () => {
  it("closes the held move's dialog", async () => {
    const app = leaveGuardApp() as Hooked;
    const handle = mount(app, target, { router: "memory", initialPath: "/edit" });
    app._dispatch?.("edit", {});
    app._navigate?.("/");
    await settle();
    expect(dialogs()).toHaveLength(1);
    handle.dispose();
    expect(dialogs()).toHaveLength(0);
  });
});

describe("confirm — unmounting while a dialog no move holds is open", () => {
  function askingApp(answers: string[]): Hooked {
    const answerWith = (outcome: string): ReducerSpec => ({
      name: outcome,
      event: { kind: "ui", ev: "click" },
      apply: (slots) => {
        answers.push(outcome);
        return { slots, emits: [] };
      },
    });
    return bareApp({
      caps: ["notification.show"],
      reducers: [
        {
          name: "ask",
          event: { kind: "ui", ev: "click" },
          apply: (slots) => ({
            slots,
            emits: [
              { effect: "confirm", args: [{ title: "Sure?", onYes: "agreed", onNo: "declined" }] },
            ],
          }),
        },
        answerWith("agreed"),
        answerWith("declined"),
      ],
    }) as Hooked;
  }

  it("closes the dialog unanswered", async () => {
    const answers: string[] = [];
    const app = askingApp(answers);
    const handle = mount(app, target);
    app._dispatch?.("ask", {});
    await settle();
    expect(dialogs()).toHaveLength(1);
    handle.dispose();
    expect(dialogs()).toHaveLength(0);
    expect(answers).toEqual([]);
  });

  // The shape's seams belong to whichever mount owns it now, so a dialog left live would
  // answer into the next one.
  it("leaves nothing that answers into the next mount of the same app", async () => {
    const answers: string[] = [];
    const app = askingApp(answers);
    const first = mount(app, target);
    app._dispatch?.("ask", {});
    await settle();
    const [dialog] = dialogs();
    first.dispose();
    const other = freshRoot();
    const second = mount(app, other);
    try {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      dialog?.querySelector<HTMLButtonElement>("button[data-kumiki-confirm-action='yes']")?.click();
      await settle();
      expect(answers).toEqual([]);
    } finally {
      second.dispose();
      other.remove();
    }
  });

  it("settles the effect, so nothing waits on the dialog", async () => {
    const app = askingApp([]);
    const handle = mount(app, target);
    const results: unknown[] = [];
    const caps = { has: () => false, provider: () => undefined };
    const { signal } = new AbortController();
    const noItem = () => {};
    void app.effects.confirm
      ?.invoke({ title: "Sure?" }, caps, signal, noItem)
      .then((r) => results.push(r));
    await settle();
    expect(results).toEqual([]);
    handle.dispose();
    await settle();
    expect(results).toEqual([{ kind: "ok", value: null }]);
  });
});

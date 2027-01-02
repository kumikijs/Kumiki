import type { AppShape, CapabilityProvider, MountedApp } from "@kumikijs/runtime";
import { defineKumikiElement } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { bareApp, lifecycleReducer, mountApp } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { control, freshRoot, freshTag, type SlotElement } from "./helpers/dom.ts";
import { ownSheet, sheetNames } from "./helpers/sheets.ts";
import { tick } from "./helpers/time.ts";

const CAP = "telemetry.track";

function makeApp(): AppShape {
  const app: AppShape = {
    slots: {
      count: { value: 0, refine: (v) => typeof v === "number" && v >= 0 && v <= 999 },
      name: { value: "" },
    },
    caps: [CAP],
    effects: {
      track: {
        name: "track",
        cap: CAP,
        invoke: async (input, caps, signal, item) => {
          const p = caps.provider(CAP);
          if (!p) return { kind: "err", value: { message: `Capability ${CAP} has no provider` } };
          return p(input, caps, signal, item);
        },
      },
    },
    init: [],
    reducers: [
      {
        name: "inc",
        selector: { tile: "IncBtn" },
        event: { kind: "ui", ev: "click" },
        apply: (live) => ({ slots: { count: (live.count as number) + 1 }, emits: [] }),
      },
      {
        name: "fire",
        selector: { tile: "FireBtn" },
        event: { kind: "ui", ev: "click" },
        apply: (live) => ({ slots: {}, emits: [{ effect: "track", args: [{ n: live.count }] }] }),
      },
    ],
    root: () => ({
      kind: "column",
      children: [
        { kind: "heading", text: `Count: ${(app.live as Record<string, unknown>)?.count ?? 0}` },
        { kind: "text", text: `Name: ${(app.live as Record<string, unknown>)?.name ?? ""}` },
      ],
    }),
  };
  return app;
}

function makeTimerApp(): AppShape {
  return bareApp({
    slots: { count: { value: 0 } },
    reducers: [
      {
        name: "tick",
        event: { kind: "timer", intervalMs: 100 },
        apply: (live) => ({ slots: { count: (live.count as number) + 1 }, emits: [] }),
      },
    ],
    root: () => ({ kind: "column", children: [{ kind: "heading", text: "timer" }] }),
  });
}

const fire = (app: AppShape, name: string): void => {
  (app as MountedApp)._dispatch(name, {});
};

/** An app that counts `app.online`, so mounting it puts a window listener on and disposing takes it off. */
function makeOnlineApp(): AppShape {
  const app = bareApp({
    slots: { count: { value: 0 } },
    reducers: [
      lifecycleReducer("app.online", (live) => ({
        slots: { count: (live.count as number) + 1 },
        emits: [],
      })),
    ],
    root: () => ({
      kind: "heading",
      text: `Count: ${(app.live as Record<string, unknown>)?.count ?? 0}`,
    }),
  });
  return app;
}

/** Runs `act` while taking the `online` listener off the window throws `thrown`. */
function whileOnlineStaysOn(thrown: Error, act: () => void): void {
  const off = window.removeEventListener.bind(window);
  const spy = vi.spyOn(window, "removeEventListener").mockImplementation((type, listener, opts) => {
    if (type === "online") throw thrown;
    off(type, listener, opts);
  });
  try {
    act();
  } finally {
    spy.mockRestore();
  }
}

describe("defineKumikiElement (outbound web-component seam)", () => {
  let host: HTMLElement;
  beforeEach(() => {
    host = freshRoot();
  });
  afterEach(() => {
    host.remove();
  });

  it("mounts the app into the element on connect and renders", () => {
    const tag = freshTag();
    defineKumikiElement(tag, makeApp());
    const el = document.createElement(tag);
    host.appendChild(el);
    expect(el.textContent ?? "").toContain("Count: 0");
  });

  it("lays a popover opened later out by rules in its own shadow root, whichever app came last", () => {
    const opened = () => {
      const tag = freshTag();
      const app: AppShape = bareApp({
        slots: { open: { value: false } },
        root: () => ({
          kind: "box",
          children: app.live?.open ? [{ kind: "popover", placement: "bottom", children: [] }] : [],
        }),
      });
      defineKumikiElement(tag, app, { shadow: true });
      const el = document.createElement(tag);
      host.appendChild(el);
      return { app: app as MountedApp, root: el.shadowRoot };
    };
    const [first, last] = [opened(), opened()];
    first.app._setSlot("open", true);
    const has = (root: ShadowRoot | null): boolean | null =>
      root && sheetNames(root).includes("kumiki-surface");
    expect([has(first.root), has(last.root)]).toEqual([true, false]);
  });

  it("disposes the mount on disconnect — timers stop", () => {
    vi.useFakeTimers();
    try {
      const tag = freshTag();
      const app = makeTimerApp();
      defineKumikiElement(tag, app);
      const el = document.createElement(tag);
      host.appendChild(el);
      vi.advanceTimersByTime(250);
      expect((app.live as Record<string, unknown>).count).toBe(2);
      el.remove();
      const frozen = (app.live as Record<string, unknown>).count;
      vi.advanceTimersByTime(500);
      expect((app.live as Record<string, unknown>).count).toBe(frozen);
    } finally {
      vi.useRealTimers();
    }
  });

  it("forwards host providers to the embedded mount", async () => {
    const tag = freshTag();
    const app = makeApp();
    const seen: unknown[] = [];
    const provider: CapabilityProvider = async (input) => {
      seen.push(input);
      return { kind: "ok", value: null };
    };
    defineKumikiElement(tag, app, { providers: { [CAP]: provider } });
    const el = document.createElement(tag);
    host.appendChild(el);
    fire(app, "fire");
    await tick(0);
    expect(seen).toEqual([{ n: 0 }]);
  });

  it("surfaces a custom-cap effect as a DOM CustomEvent when listed in events", async () => {
    const tag = freshTag();
    const app = makeApp();
    defineKumikiElement(tag, app, { events: [CAP] });
    const el = document.createElement(tag);
    host.appendChild(el);
    const details: unknown[] = [];
    el.addEventListener(CAP, (e) => details.push((e as CustomEvent).detail));
    fire(app, "fire");
    await tick(0);
    expect(details).toEqual([{ n: 0 }]);
  });

  it("gives the event of a capability the name that events maps it to", async () => {
    const tag = freshTag();
    const app = makeApp();
    defineKumikiElement(tag, app, { events: { [CAP]: "track" } });
    const el = document.createElement(tag);
    host.appendChild(el);
    const heard: string[] = [];
    for (const name of [CAP, "track"]) {
      el.addEventListener(name, (e) => heard.push(`${name} ${(e as CustomEvent).detail.n}`));
    }
    fire(app, "fire");
    await tick(0);
    expect(heard).toEqual(["track 0"]);
  });

  it.each<[string, Parameters<typeof defineKumikiElement>[2], string]>([
    [
      "a capability that the app lacks",
      { events: ["cart.pay"] },
      `no capability "cart.pay", so nothing fires "cart.pay" (its capabilities: ${CAP})`,
    ],
    [
      "a name of two events",
      { events: { [CAP]: "change" }, slotEvents: { count: "change" } },
      '"change" is the name of more than one of its events',
    ],
    [
      "the event of a slot that it lacks",
      { slotEvents: { conut: "change" } },
      'no slot named "conut", so nothing fires "change" (its slots: count, name)',
    ],
    [
      "the attribute of a slot that it lacks",
      { attributeSlots: { "data-x": { slot: "conut" } } },
      'no slot named "conut", so "data-x" writes nothing',
    ],
  ])("says as it is defined that it is given %s", (_, options, problem) => {
    const warnings = captureConsole("warn");
    const tag = freshTag();
    defineKumikiElement(tag, makeApp, options);
    expect(warnings).toEqual([expect.stringContaining(problem)]);
    expect(warnings).toEqual([expect.stringContaining(`<${tag}>`)]);
  });

  it("lets a host provider override the events passthrough for the same cap", async () => {
    const tag = freshTag();
    const app = makeApp();
    let providerCalls = 0;
    const provider: CapabilityProvider = async () => {
      providerCalls++;
      return { kind: "ok", value: null };
    };
    defineKumikiElement(tag, app, { events: [CAP], providers: { [CAP]: provider } });
    const el = document.createElement(tag);
    host.appendChild(el);
    let eventFired = false;
    el.addEventListener(CAP, () => {
      eventFired = true;
    });
    fire(app, "fire");
    await tick(0);
    expect(providerCalls).toBe(1);
    expect(eventFired).toBe(false);
  });

  it("setSlot/setSlots update live state and re-render; refine rejects", () => {
    const tag = freshTag();
    const app = makeApp();
    defineKumikiElement(tag, app);
    const el = document.createElement(tag) as SlotElement;
    host.appendChild(el);
    el.setSlot("count", 5);
    expect(el.getSlot("count")).toBe(5);
    expect(el.textContent ?? "").toContain("Count: 5");
    el.setSlots({ name: "ada" });
    expect(el.slots.name).toBe("ada");
    expect(el.textContent ?? "").toContain("Name: ada");
    el.setSlot("count", -1);
    expect(el.getSlot("count")).toBe(5);
  });

  it("binds an observed attribute to a slot via attributeSlots", () => {
    const tag = freshTag();
    const app = makeApp();
    defineKumikiElement(tag, app, {
      attributeSlots: { "data-count": { slot: "count", parse: (raw) => Number(raw) } },
    });
    const el = document.createElement(tag);
    el.setAttribute("data-count", "7"); // set before connect
    host.appendChild(el);
    expect((app.live as Record<string, unknown>).count).toBe(7);
    expect(el.textContent ?? "").toContain("Count: 7");
    el.setAttribute("data-count", "9"); // change after connect
    expect((app.live as Record<string, unknown>).count).toBe(9);
  });

  it("is idempotent — re-defining the same tag does not throw", () => {
    const tag = freshTag();
    defineKumikiElement(tag, makeApp());
    expect(() => defineKumikiElement(tag, makeApp())).not.toThrow();
  });

  it("renders into an open shadow root when shadow is enabled", () => {
    const tag = freshTag();
    defineKumikiElement(tag, makeApp(), { shadow: true });
    const el = document.createElement(tag);
    host.appendChild(el);
    expect(el.shadowRoot).toBeTruthy();
    expect(el.shadowRoot?.textContent ?? "").toContain("Count: 0");
    expect(el.textContent ?? "").not.toContain("Count: 0");
  });

  it("has its shadow root adopt the styles of the app, and adds no element for them", () => {
    const tag = freshTag();
    defineKumikiElement(tag, makeApp(), { shadow: true });
    const el = document.createElement(tag);
    host.appendChild(el);
    expect(sheetNames(el.shadowRoot as ShadowRoot)).toContain("kumiki-base");
    expect(el.shadowRoot?.querySelector("style")).toBeNull();
  });

  it("has the document adopt the styles of the app with `adoptStyles`", () => {
    const tag = freshTag();
    defineKumikiElement(tag, makeApp(), { adoptStyles: true });
    const before = document.querySelectorAll("style").length;
    host.appendChild(document.createElement(tag));
    expect(document.querySelectorAll("style")).toHaveLength(before);
    expect(sheetNames(document)).toContain("kumiki-base");
  });

  it("scopes theme background to the shadow container, leaving document.body untouched", () => {
    const tag = freshTag();
    const app = makeApp();
    app.themes = {
      dark: {
        colors: { bg: "#101010", fg: "#eeeeee", surface: "#222222", border: "#333333" },
      },
    };
    app.themeName = "dark";
    const bodyBefore = document.body.style.background;
    defineKumikiElement(tag, app, { shadow: true });
    const el = document.createElement(tag);
    host.appendChild(el);
    const container = control(el.shadowRoot as ShadowRoot, "div");
    expect(container.style.background).toBe("#101010");
    expect(ownSheet(container, "theme")).toContain("#222222");
    expect(document.body.style.background).toBe(bodyBefore);
  });

  it("gives each element independent state when passed a createApp factory (multi-instance)", () => {
    const tag = freshTag();
    // `makeApp` returns a fresh app per call, like the compiled module's `createApp`.
    defineKumikiElement(tag, makeApp);
    const el1 = document.createElement(tag) as SlotElement;
    const el2 = document.createElement(tag) as SlotElement;
    host.appendChild(el1);
    host.appendChild(el2);
    el1.setSlot("count", 7);
    expect(el1.getSlot("count")).toBe(7);
    expect(el2.getSlot("count")).toBe(0);
    expect(el1.textContent ?? "").toContain("Count: 7");
    expect(el2.textContent ?? "").toContain("Count: 0");
  });

  it("disposes the shadow mount on disconnect", () => {
    vi.useFakeTimers();
    try {
      const tag = freshTag();
      const app = makeTimerApp();
      defineKumikiElement(tag, app, { shadow: true });
      const el = document.createElement(tag);
      host.appendChild(el);
      vi.advanceTimersByTime(250);
      expect((app.live as Record<string, unknown>).count).toBe(2);
      el.remove();
      const frozen = (app.live as Record<string, unknown>).count;
      vi.advanceTimersByTime(500);
      expect((app.live as Record<string, unknown>).count).toBe(frozen);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["one shared app", (): AppShape | (() => AppShape) => makeOnlineApp()],
    ["a createApp factory", (): AppShape | (() => AppShape) => makeOnlineApp],
  ])("lets the throw from disposing %s out, and mounts it again on reconnect", (_, appFor) => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const tag = freshTag();
    defineKumikiElement(tag, appFor());
    const el = document.createElement(tag) as SlotElement;
    host.appendChild(el);
    const stuck = new Error("listener stuck");
    whileOnlineStaysOn(stuck, () => {
      el.remove();
      expect(() => vi.runAllTimers()).toThrow(stuck);
    });
    host.appendChild(el);
    expect(el.textContent).toBe("Count: 0");
    // The old mount's `online` listener never came off; the disposed app ignores it.
    window.dispatchEvent(new Event("online"));
    expect(el.textContent).toBe("Count: 1");
    el.setSlot("count", 4);
    expect(el.textContent).toBe("Count: 4");
  });
});

describe("an element taken out of the page", () => {
  const told: string[] = [];
  const tell = (name: string) =>
    lifecycleReducer(name, () => {
      told.push(name);
      return { slots: {}, emits: [] };
    });

  /** Holds a count, and tells when it starts and stops. */
  function makeCounter(): AppShape {
    const app: AppShape = bareApp({
      slots: { count: { value: 0 } },
      reducers: [tell("app.start"), tell("app.stop")],
      root: () => ({ kind: "input", value: String(app.live?.count), props: { id: "count" } }),
    });
    return app;
  }

  let host: HTMLElement;
  beforeEach(() => {
    told.length = 0;
    host = freshRoot();
  });
  afterEach(async () => {
    host.remove();
    await tick(0);
  });

  function counter(app: AppShape | (() => AppShape), options = {}): () => SlotElement {
    const tag = freshTag();
    defineKumikiElement(tag, app, options);
    return () => document.createElement(tag) as SlotElement;
  }

  describe.each([
    ["in its children", {}],
    ["in a shadow root", { shadow: true }],
  ])("that draws %s", (_, options) => {
    it("goes on where it was when it is put back in the same task", async () => {
      const el = host.appendChild(counter(makeCounter, options)());
      el.setSlot("count", 5);
      const field = (el.shadowRoot ?? el).querySelector("input");
      freshRoot(host).append(el);
      await Promise.resolve();
      el.remove();
      await Promise.resolve();
      freshRoot(host).append(el);
      await tick(0);
      expect((el.shadowRoot ?? el).querySelector("input")).toBe(field);
      expect([el.getSlot("count"), told]).toEqual([5, ["app.start"]]);
    });

    it("stops once when it stays out, and starts over when it is put back later", async () => {
      const el = host.appendChild(counter(makeCounter, options)());
      el.setSlot("count", 5);
      freshRoot(host).append(el);
      el.remove();
      await tick(0);
      expect(told).toEqual(["app.start", "app.stop"]);
      expect((el.shadowRoot ?? el).querySelector("input")).toBeNull();
      host.append(el);
      expect([el.getSlot("count"), told]).toEqual([0, ["app.start", "app.stop", "app.start"]]);
    });

    it("shows the one shared app in the element that takes its place", async () => {
      const make = counter(makeCounter(), options);
      const first = host.appendChild(make());
      first.setSlot("count", 5);
      first.remove();
      const second = host.appendChild(make());
      const field = (second.shadowRoot ?? second).querySelector("input");
      expect(field?.value).toBe("5");
      const started = [...told];
      await tick(0);
      expect(told).toEqual(started);
      second.setSlot("count", 6);
      expect((second.shadowRoot ?? second).querySelector("input")?.value).toBe("6");
      host.replaceChildren();
      await tick(0);
      expect(told.at(-1)).toBe("app.stop");
    });
  });

  it("takes an attribute and a write while it is out", async () => {
    const make = counter(makeCounter, {
      attributeSlots: { "data-count": { slot: "count", parse: Number } },
    });
    const el = host.appendChild(make());
    el.remove();
    el.setAttribute("data-count", "3");
    expect(el.getSlot("count")).toBe(3);
    expect(el.setSlot("count", 4)).toBe(true);
    host.append(el);
    expect(el.getSlot("count")).toBe(4);
  });
});

describe("a write to a name the app declares no slot for", () => {
  let host: HTMLElement;
  beforeEach(() => {
    host = freshRoot();
  });
  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  const written = { count: 7 };
  type Entry = {
    options: (name: string) => Parameters<typeof defineKumikiElement>[2];
    write: (el: SlotElement, name: string) => void;
  };
  const entries: [string, Entry][] = [
    ["el.setSlot", { options: () => ({}), write: (el, name) => el.setSlot(name, written) }],
    ["el.setSlots", { options: () => ({}), write: (el, name) => el.setSlots({ [name]: written }) }],
    [
      "an attribute attributeSlots maps to it",
      {
        options: (name) => ({ attributeSlots: { "data-x": { slot: name, parse: () => written } } }),
        write: (el) => el.setAttribute("data-x", "7"),
      },
    ],
  ];
  const names = ["conut", "toString", "__proto__"];

  it.each(
    entries.flatMap(([entry, how]) => names.map((name) => [entry, name, how] as const)),
  )("%s refuses %j, leaves the table as it was, and warns with the name", (_, name, how) => {
    const warnings = captureConsole("warn");
    const tag = freshTag();
    const app = makeApp();
    defineKumikiElement(tag, app, how.options(name));
    const el = document.createElement(tag) as SlotElement;
    host.appendChild(el);
    const live = app.live as Record<string, unknown>;
    const before = { ...live };
    how.write(el, name);
    expect(Object.getPrototypeOf(live)).toBe(Object.prototype);
    expect(Object.getOwnPropertyNames(live)).toEqual(Object.keys(before));
    expect(live).toEqual(before);
    expect(warnings).toEqual([expect.stringContaining(`no slot named "${name}"`)]);
  });

  it("names every slot the write could have meant, `route` included", () => {
    const app = mountApp(makeApp());
    const warnings = captureConsole("warn");
    app._setSlot("conut", 3);
    expect(warnings).toEqual([expect.stringContaining("(its slots: count, name, route)")]);
  });

  // A refinement's refusal is silent: a bound control refuses that way on every bad keystroke.
  it.each([
    { name: "conut", value: 3, accepted: false, warned: 1 },
    { name: "toString", value: 3, accepted: false, warned: 1 },
    { name: "__proto__", value: 3, accepted: false, warned: 1 },
    { name: "count", value: -1, accepted: false, warned: 0 },
    { name: "count", value: 3, accepted: true, warned: 0 },
    { name: "route", value: "a copy of the route", accepted: true, warned: 0 },
  ])("the setSlot seam answers $name = $value with $accepted and warns $warned time(s)", ({
    name,
    value,
    accepted,
    warned,
  }) => {
    const app = mountApp(makeApp());
    const written = name === "route" ? { ...(app.live.route as object) } : value;
    const before = { ...app.live };
    const warnings = captureConsole("warn");
    expect(app._setSlot(name, written)).toBe(accepted);
    expect(app.live).toEqual(accepted ? { ...before, [name]: written } : before);
    if (accepted) expect(app.live[name]).toBe(written);
    expect(Object.getPrototypeOf(app.live)).toBe(Object.prototype);
    expect(warnings).toHaveLength(warned);
  });

  it.each([
    { write: "setSlot count = 5", run: (el: SlotElement) => el.setSlot("count", 5), taken: true },
    {
      write: "setSlot count = -1",
      run: (el: SlotElement) => el.setSlot("count", -1),
      taken: false,
    },
    { write: "setSlot conut = 5", run: (el: SlotElement) => el.setSlot("conut", 5), taken: false },
    {
      write: "setSlots of count and name",
      run: (el: SlotElement) => el.setSlots({ count: 5, name: "ada" }),
      taken: true,
    },
    {
      write: "setSlots of count and conut",
      run: (el: SlotElement) => el.setSlots({ conut: 1, count: 5 }),
      taken: false,
    },
    {
      write: "setSlots of count = -1 and name",
      run: (el: SlotElement) => el.setSlots({ count: -1, name: "ada" }),
      taken: false,
    },
  ])("the element's $write answers $taken", ({ run, taken }) => {
    const tag = freshTag();
    defineKumikiElement(tag, makeApp());
    const el = document.createElement(tag) as SlotElement;
    host.appendChild(el);
    captureConsole("warn");
    expect(run(el)).toBe(taken);
  });

  it("setSlots makes every write it is handed, past one that is refused", () => {
    const tag = freshTag();
    defineKumikiElement(tag, makeApp());
    const el = document.createElement(tag) as SlotElement;
    host.appendChild(el);
    captureConsole("warn");
    el.setSlots({ conut: 1, count: -1, name: "ada" });
    expect(el.getSlot("name")).toBe("ada");
  });
});

describe("a write made before the element first connects", () => {
  let host: HTMLElement;
  beforeEach(() => {
    host = freshRoot();
  });
  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  /** The element's app as one shared `AppShape`, and as a `createApp` factory of `make`. */
  const apps = (make: () => AppShape = makeApp): [string, () => AppShape | (() => AppShape)][] => [
    ["one shared app", () => make()],
    ["a createApp factory", () => make],
  ];

  /** `makeApp`, whose start emits the `telemetry.track` capability. */
  function makeStartingApp(): AppShape {
    const app = makeApp();
    app.reducers.push(
      lifecycleReducer("app.start", (live) => ({
        slots: {},
        emits: [{ effect: "track", args: [{ n: live.count }] }],
      })),
    );
    return app;
  }

  /** `makeApp`, whose `name` slot threw computing its initial value, so the app cannot start. */
  function makeUnstartableApp(): AppShape {
    const app = makeApp();
    app.slots.name = { value: undefined, thrown: new Error("no name to start from") };
    return app;
  }

  it.each(apps())("%s: a setSlot is made when the element connects", (_, appFor) => {
    const tag = freshTag();
    defineKumikiElement(tag, appFor());
    const el = document.createElement(tag) as SlotElement;
    expect(el.setSlot("count", 5)).toBe(true);
    expect(el.getSlot("count")).toBeUndefined();
    expect(el.slots).toEqual({});
    host.appendChild(el);
    expect(el.getSlot("count")).toBe(5);
    expect(el.textContent).toContain("Count: 5");
  });

  it.each(apps())("%s: setSlots holds each write it takes, past one it refuses", (_, appFor) => {
    const tag = freshTag();
    defineKumikiElement(tag, appFor());
    const el = document.createElement(tag) as SlotElement;
    captureConsole("warn");
    expect(el.setSlots({ count: 5, name: "ada" })).toBe(true);
    expect(el.setSlots({ conut: 1, count: -1, name: "grace" })).toBe(false);
    host.appendChild(el);
    expect(el.getSlot("count")).toBe(5);
    expect(el.getSlot("name")).toBe("grace");
  });

  it("makes the held writes in the order they were made", () => {
    const tag = freshTag();
    defineKumikiElement(tag, makeApp());
    const el = document.createElement(tag) as SlotElement;
    el.setSlot("count", 1);
    el.setSlot("count", 2);
    host.appendChild(el);
    expect(el.getSlot("count")).toBe(2);
  });

  it("makes them after the attributes, so a held write wins over an attribute for its slot", () => {
    const tag = freshTag();
    defineKumikiElement(tag, makeApp(), {
      attributeSlots: {
        "data-count": { slot: "count", parse: (raw) => Number(raw) },
        "data-name": { slot: "name" },
      },
    });
    const el = document.createElement(tag) as SlotElement;
    el.setSlot("count", 5);
    el.setAttribute("data-count", "7");
    el.setAttribute("data-name", "ada");
    host.appendChild(el);
    expect(el.getSlot("count")).toBe(5);
    expect(el.getSlot("name")).toBe("ada");
  });

  it.each(
    apps(),
  )("%s: a held write wins over an attribute on the first connect only", async (_, appFor) => {
    const tag = freshTag();
    defineKumikiElement(tag, appFor(), {
      attributeSlots: { "data-count": { slot: "count", parse: (raw) => Number(raw) } },
    });
    const el = document.createElement(tag) as SlotElement;
    el.setAttribute("data-count", "7");
    el.setSlot("count", 5);
    host.appendChild(el);
    expect(el.getSlot("count")).toBe(5);
    el.remove();
    await tick(0);
    host.appendChild(el);
    expect(el.getSlot("count")).toBe(7);
  });

  it.each<[string, number, () => AppShape | (() => AppShape)]>([
    // One shared app keeps its state into the next mount; a factory builds a new app each connect.
    ["one shared app", 6, () => makeApp()],
    ["a createApp factory", 0, () => makeApp],
  ])("%s: makes the held writes on the first connect only, so after a write, a remove and a later append it shows %i", async (_, reconnected, appFor) => {
    const tag = freshTag();
    defineKumikiElement(tag, appFor());
    const el = document.createElement(tag) as SlotElement;
    el.setSlot("count", 5);
    host.appendChild(el);
    expect(el.setSlot("count", 6)).toBe(true);
    el.remove();
    await tick(0);
    host.appendChild(el);
    expect(el.getSlot("count")).toBe(reconnected);
  });

  it.each(
    apps(),
  )("%s: makes the held writes when applying an attribute throws, then lets the throw out", (_, appFor) => {
    const tag = freshTag();
    defineKumikiElement(tag, appFor(), {
      attributeSlots: { "data-name": { slot: "name", parse: (raw) => JSON.parse(raw ?? "") } },
    });
    const el = document.createElement(tag) as SlotElement;
    el.setAttribute("data-name", "{bad");
    expect(el.setSlot("count", 5)).toBe(true);
    expect(() => host.appendChild(el)).toThrow(SyntaxError);
    expect(el.getSlot("count")).toBe(5);
  });

  it("keeps the held writes when mounting throws, and holds the writes made after it, for the next connect", () => {
    const tag = freshTag();
    // A second view of one shared app cannot be given its own style root, so mounting it throws.
    defineKumikiElement(tag, makeApp(), { shadow: true });
    const a = document.createElement(tag) as SlotElement;
    const b = document.createElement(tag) as SlotElement;
    host.appendChild(a);
    expect(b.setSlot("count", 5)).toBe(true);
    expect(() => host.appendChild(b)).toThrow(/already mounted/);
    expect(b.setSlot("name", "ada")).toBe(true);
    expect(b.getSlot("name")).toBeUndefined();
    expect(a.getSlot("name")).toBe("");
    a.remove();
    b.remove();
    host.appendChild(b);
    expect(b.getSlot("count")).toBe(5);
    expect(b.getSlot("name")).toBe("ada");
  });

  it.each(
    apps(makeStartingApp),
  )("%s: a write the host makes while the element connects drops the held writes to its slot", (_, appFor) => {
    const tag = freshTag();
    defineKumikiElement(tag, appFor(), { events: [CAP] });
    const el = document.createElement(tag) as SlotElement;
    expect(el.setSlot("count", 5)).toBe(true);
    expect(el.setSlot("name", "ada")).toBe(true);
    const answers: boolean[] = [];
    el.addEventListener(CAP, () => answers.push(el.setSlot("count", 9)));
    host.appendChild(el);
    expect(answers).toEqual([true]);
    expect(el.getSlot("count")).toBe(9);
    expect(el.getSlot("name")).toBe("ada");
  });

  it.each(
    apps(makeUnstartableApp),
  )("%s: refuses a write when the app cannot start, before connecting as after", (_, appFor) => {
    const tag = freshTag();
    defineKumikiElement(tag, appFor());
    const el = document.createElement(tag) as SlotElement;
    captureConsole("error");
    expect(el.setSlot("count", 5)).toBe(false);
    host.appendChild(el);
    expect(el.setSlot("count", 5)).toBe(false);
  });

  it.each([
    { name: "count", value: 5, taken: true, warned: 0 },
    { name: "count", value: -1, taken: false, warned: 0 },
    { name: "conut", value: 5, taken: false, warned: 1 },
    { name: "toString", value: 5, taken: false, warned: 1 },
  ])("answers $name = $value with $taken at the write, warns $warned time(s) then, and holds only a write it takes", ({
    name,
    value,
    taken,
    warned,
  }) => {
    const tag = freshTag();
    const app = makeApp();
    defineKumikiElement(tag, app);
    const el = document.createElement(tag) as SlotElement;
    const warnings = captureConsole("warn");
    expect(el.setSlot(name, value)).toBe(taken);
    expect(warnings).toHaveLength(warned);
    host.appendChild(el);
    expect(warnings).toHaveLength(warned);
    const live = app.live as Record<string, unknown>;
    expect(Object.getPrototypeOf(live)).toBe(Object.prototype);
    expect(Object.keys(live).sort()).toEqual(["count", "name", "route"]);
    expect(live.count).toBe(taken ? value : 0);
  });

  it("with a createApp factory, builds the app at the first write, taken or refused, and holds the writes in that app and no other", () => {
    const tag = freshTag();
    let built = 0;
    defineKumikiElement(tag, () => {
      built += 1;
      return makeApp();
    });
    const a = document.createElement(tag) as SlotElement;
    const b = document.createElement(tag) as SlotElement;
    expect(built).toBe(0);
    expect(a.setSlot("count", -1)).toBe(false);
    expect(built).toBe(1);
    expect(a.setSlot("count", 5)).toBe(true);
    expect(built).toBe(1);
    host.append(a, b);
    expect(a.getSlot("count")).toBe(5);
    expect(b.getSlot("count")).toBe(0);
    expect(built).toBe(2);
  });
});

import type { AppShape, KumikiElementOptions, TileNode } from "@kumikijs/runtime";
import { defineKumikiElement, mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bareApp, lifecycleReducer } from "./helpers/app.ts";
import { captureConsole } from "./helpers/console.ts";
import { freshRoot, freshTag } from "./helpers/dom.ts";
import { tick } from "./helpers/time.ts";

let host: HTMLElement;
let told: string[];
beforeEach(() => {
  history.replaceState(null, "", "/");
  document.title = "Host";
  host = freshRoot();
  told = [];
});
afterEach(async () => {
  host.remove();
  await tick(0);
});

const tells = (name: string) =>
  lifecycleReducer(name, () => {
    told.push(name);
    return { slots: {}, emits: [] };
  });

function telling(events: string[], overrides: Partial<AppShape> = {}): AppShape {
  return bareApp({
    reducers: events.map(tells),
    root: () => ({ kind: "text", text: "shown" }),
    ...overrides,
  });
}

/** Defines a tag for `app`, and answers what makes its elements. */
function elements(app: AppShape | (() => AppShape), options?: KumikiElementOptions) {
  const tag = freshTag();
  defineKumikiElement(tag, app, options);
  return (): HTMLElement => document.createElement(tag);
}

const page = (title: string) => (): TileNode => ({ kind: "page", props: { title }, children: [] });

describe("while the element of an app is out of the page", () => {
  it("the app hears of an event of the page once it is put back", async () => {
    const el = host.appendChild(elements(telling(["app.online"]))());
    el.remove();
    window.dispatchEvent(new Event("online"));
    expect(told).toEqual([]);
    host.append(el);
    expect(told).toEqual(["app.online"]);
    el.remove();
    host.append(el);
    expect(told).toEqual(["app.online"]);
  });

  it("the app never hears of it when the element stays out", async () => {
    const app = telling(["app.online"]);
    const make = elements(app);
    host.appendChild(make()).remove();
    window.dispatchEvent(new Event("online"));
    await tick(0);
    host.append(make());
    expect(told).toEqual([]);
  });

  describe("and its host moves the page on", () => {
    const routed = (): AppShape => {
      const app = telling(['route.enter("/")', 'route.enter("/home")', 'route.enter("/404")'], {
        routes: [
          { pattern: "/", redirectTo: "/home" },
          { pattern: "/home", tile: () => ({ kind: "text", text: "home" }) },
          { pattern: "/404", tile: () => ({ kind: "text", text: "not here" }) },
        ],
      });
      return app;
    };
    const popTo = (path: string): void => {
      history.replaceState(null, "", path);
      window.dispatchEvent(new PopStateEvent("popstate"));
    };

    it.each(["/", "/other"])("the app leaves the page at %s to it", async (path) => {
      const el = host.appendChild(elements(routed, { router: "history" })());
      told.length = 0;
      window.addEventListener("popstate", () => el.remove(), { capture: true, once: true });
      popTo(path);
      await tick(0);
      expect([location.pathname, told]).toEqual([path, []]);
    });

    it("the app goes there once its element is put back", () => {
      const el = host.appendChild(elements(routed, { router: "history" })());
      told.length = 0;
      el.remove();
      popTo("/other");
      host.append(el);
      expect(el.textContent).toBe("not here");
      expect(told).toEqual(['route.enter("/404")']);
    });
  });
});

describe("an app taken out and shown elsewhere in one task", () => {
  const events = ["app.start", "app.stop"];

  it("goes on when its elements are put back after a new one", async () => {
    const make = elements(telling(events));
    const [a, b] = [make(), make()];
    host.append(a, b);
    host.replaceChildren();
    host.append(make(), a, b);
    await tick(0);
    expect(told).toEqual(["app.start"]);
    expect(host.textContent).toBe("shownshownshown");
  });

  it("goes on in a mount that says nothing of how it runs", async () => {
    const app = telling(events);
    host.appendChild(elements(app)()).remove();
    mount(app, freshRoot(host));
    await tick(0);
    expect([told, host.textContent]).toEqual([["app.start"], "shown"]);
  });

  it.each<[string, (app: AppShape) => void]>([
    [
      "an element of another tag, in a shadow root",
      (app) => host.append(elements(app, { shadow: true })()),
    ],
    ["a mount with a router of its own", (app) => mount(app, host, { router: "memory" })],
  ])("starts over in %s", async (_, show) => {
    const warned = captureConsole("warn");
    const app = telling(events);
    host.appendChild(elements(app)()).remove();
    show(app);
    await tick(0);
    expect(told).toEqual(["app.start", "app.stop", "app.start"]);
    expect(warned).toEqual([]);
  });

  it("sends its events from an element that is in the page", async () => {
    const CAP = "telemetry.track";
    const app = telling([], {
      caps: [CAP],
      effects: {
        track: {
          name: "track",
          cap: CAP,
          invoke: async (input, caps, signal, item) =>
            (await caps.provider(CAP)?.(input, caps, signal, item)) ?? { kind: "ok", value: null },
        },
      },
      reducers: [
        lifecycleReducer("app.online", () => ({
          slots: {},
          emits: [{ effect: "track", args: ["on"] }],
        })),
      ],
    });
    const make = elements(app, { events: [CAP] });
    const heard: unknown[] = [];
    host.addEventListener(CAP, (e) => heard.push((e as CustomEvent).detail));
    host.appendChild(make()).replaceWith(make());
    await tick(0);
    window.dispatchEvent(new Event("online"));
    await tick(0);
    expect(heard).toEqual(["on"]);
  });
});

describe("the title of the document, where one app takes the place of another", () => {
  it.each([
    ["the same", "Note", "Note"],
    ["another", "Note 1", "Note 2"],
  ])("is that of the app shown, by %s name, and then the host's", async (_, first, second) => {
    const titles = [first, second];
    const make = elements(() => bareApp({ root: page(titles.shift() ?? "") }), {
      document: true,
    });
    host.append(make());
    expect(document.title).toBe(first);
    host.replaceChildren(make());
    await tick(0);
    expect(document.title).toBe(second);
    host.replaceChildren();
    await tick(0);
    expect(document.title).toBe("Host");
  });

  it("keeps what the host called the page between the two", async () => {
    const titles = ["Note 1", "Note 2"];
    const make = elements(() => bareApp({ root: page(titles.shift() ?? "") }), {
      document: true,
    });
    const el = host.appendChild(make());
    document.title = "Host, renamed";
    el.replaceWith(make());
    await tick(0);
    host.replaceChildren();
    await tick(0);
    expect(document.title).toBe("Host, renamed");
  });
});

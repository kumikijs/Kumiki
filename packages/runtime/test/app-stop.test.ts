import type { AppShape, MountedApp, ReducerSpec } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bareApp, keylessEffect, lifecycleReducer } from "./helpers/app.ts";
import { control, freshRoot } from "./helpers/dom.ts";

type MountHandle = ReturnType<typeof mount>;

let root: HTMLElement;
let told: string[];
beforeEach(() => {
  root = freshRoot();
  told = [];
});
afterEach(() => root.remove());

const HOST_CAP = "host.call";

/** An app whose `app.stop` reducers are `stops`, and whose effect `call` runs what its host does. */
function stopping(...stops: ReducerSpec["apply"][]): AppShape {
  return bareApp({
    slots: { stopped: { value: 0 }, draft: { value: "" } },
    caps: [HOST_CAP],
    effects: {
      call: {
        name: "call",
        cap: HOST_CAP,
        invoke: async (input, caps, signal, item) =>
          (await caps.provider(HOST_CAP)?.(input, caps, signal, item)) ?? {
            kind: "ok",
            value: null,
          },
      },
      broken: keylessEffect("broken", () => new Error("no key")),
    },
    reducers: [
      ...["app.start", "app.online"].map((name) =>
        lifecycleReducer(name, () => {
          told.push(name);
          return { slots: {}, emits: [] };
        }),
      ),
      ...stops.map((apply) => lifecycleReducer("app.stop", apply)),
    ],
  });
}

const counts: ReducerSpec["apply"] = (slots) => {
  told.push("app.stop");
  return { slots: { stopped: (slots.stopped as number) + 1 }, emits: [] };
};
const callsHost: ReducerSpec["apply"] = () => ({
  slots: {},
  emits: [{ effect: "call", args: [] }],
});

/** Mounts `app` with a provider that runs `act` as the reducers of `app.stop` call it. */
function mountCalling(app: AppShape, act: (handle: MountHandle) => void): MountHandle {
  const handle = mount(app, freshRoot(root), {
    providers: {
      [HOST_CAP]: () => {
        act(handle);
        return { kind: "ok", value: null };
      },
    },
  });
  return handle;
}

describe("app.stop, as the app is disposed", () => {
  it("runs once when the page closed and its host disposes the app for it", () => {
    const handle = mount(stopping(counts), root);
    window.dispatchEvent(new Event("beforeunload"));
    handle.dispose();
    expect(told).toEqual(["app.start", "app.stop"]);
  });

  it("runs again when the page stayed open and a slot has changed", () => {
    const app = stopping(counts) as MountedApp;
    const handle = mount(app, root);
    window.dispatchEvent(new Event("beforeunload"));
    app._setSlot("draft", "one more word");
    handle.dispose();
    expect(told).toEqual(["app.start", "app.stop", "app.stop"]);
  });

  it("leaves the app running where it has the host mount it again", () => {
    const app = stopping(counts, callsHost);
    const again: MountHandle[] = [];
    const handle = mountCalling(app, () => {
      if (again.length === 0) again.push(mount(app, freshRoot(root)));
    });
    handle.dispose();
    expect(told).toEqual(["app.start", "app.stop"]);
    window.dispatchEvent(new Event("online"));
    expect(told).toEqual(["app.start", "app.stop", "app.online"]);
    again[0]?.dispose();
    expect(told.slice(3)).toEqual(["app.stop"]);
  });

  it("runs every reducer and hands on what one threw where one has the host dispose the app", () => {
    const throws: ReducerSpec["apply"] = () => ({
      slots: {},
      emits: [{ effect: "broken", args: [] }],
    });
    const handle = mountCalling(stopping(throws, callsHost, counts), (same) => same.dispose());
    expect(() => handle.dispose()).toThrow("no key");
    expect(told).toEqual(["app.start", "app.stop"]);
    expect(root.textContent).toBe("");
  });

  it("runs when an app.start reducer has the mount throw", () => {
    const app = stopping(counts);
    app.reducers.push(
      lifecycleReducer("app.start", () => ({ slots: {}, emits: [{ effect: "broken", args: [] }] })),
    );
    expect(() => mount(app, root)).toThrow("no key");
    expect(told).toEqual(["app.start", "app.stop"]);
  });

  it("takes no focus from the page for a control it shows", () => {
    const app: AppShape = bareApp({
      slots: { signedIn: { value: true } },
      reducers: [lifecycleReducer("app.stop", () => ({ slots: { signedIn: false }, emits: [] }))],
      root: () =>
        app.live?.signedIn
          ? { kind: "text", text: "in" }
          : { kind: "input", value: "", props: { "auto-focus": true } },
    });
    const search = root.appendChild(document.createElement("input"));
    search.id = "search";
    const handle = mount(app, freshRoot(root));
    search.focus();
    handle.dispose();
    expect(document.activeElement).toBe(control(root, "#search"));
  });
});

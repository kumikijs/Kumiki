import type { AppShape, MountedApp } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { tick } from "./helpers/time.ts";

/** A `once` effect `load`, and a `go` click whose reducer emits it with each of `inputs`. */
function onceApp(inputs: unknown[]): { app: AppShape; launched: unknown[] } {
  const launched: unknown[] = [];
  const app = bareApp({
    caps: ["http.get"],
    effects: {
      load: {
        name: "load",
        cap: "http.get",
        policy: { kind: "once" },
        invoke: async (input) => {
          launched.push(input);
          return { kind: "ok", value: null };
        },
      },
    },
    reducers: [
      {
        name: "go",
        event: { kind: "ui", ev: "click" },
        apply: () => ({ slots: {}, emits: inputs.map((x) => ({ effect: "load", args: [x] })) }),
      },
    ],
    root: () => ({ kind: "column", children: [] }),
  });
  return { app, launched };
}

const picked = (bytes: string): { name: string; size: number; type: string; _file: File } => {
  const file = new File([bytes], "a.txt", { type: "text/plain" });
  return { name: file.name, size: file.size, type: file.type, _file: file };
};
const onePick = picked("x");

describe("policy=once discards an emit exactly when its input is == to one already seen", () => {
  let host: HTMLElement;
  beforeEach(() => {
    host = freshRoot();
  });
  afterEach(() => {
    host.remove();
  });

  it.each<{ label: string; first: unknown; second: unknown; requests: number }>([
    { label: "the same input twice", first: { a: 1 }, second: { a: 1 }, requests: 1 },
    {
      label: "a record's fields written in another order",
      first: { a: 1, b: 2 },
      second: { b: 2, a: 1 },
      requests: 1,
    },
    {
      label: "a Map's entries written in another order",
      first: { x: 1, y: 2 },
      second: { y: 2, x: 1 },
      requests: 1,
    },
    {
      label: "fields in another order one level down",
      first: [{ r: { a: 1, b: 2 } }],
      second: [{ r: { b: 2, a: 1 } }],
      requests: 1,
    },
    {
      label: "the same Bytes",
      first: new Uint8Array([1, 2]),
      second: new Uint8Array([1, 2]),
      requests: 1,
    },
    { label: "one picked File twice", first: onePick, second: onePick, requests: 1 },
    {
      label: "Infinity and -Infinity in a field",
      first: { k: Number.POSITIVE_INFINITY },
      second: { k: -Infinity },
      requests: 2,
    },
    {
      label: "NaN and Infinity in a field",
      first: { k: Number.NaN },
      second: { k: Number.POSITIVE_INFINITY },
      requests: 2,
    },
    {
      label: "NaN in a field twice, which is not == to itself",
      first: { k: Number.NaN },
      second: { k: Number.NaN },
      requests: 2,
    },
    {
      label: "two picked Files with the same name, size and type",
      first: picked("x"),
      second: picked("y"),
      requests: 2,
    },
    { label: "an Int and the Text of its digits", first: 1, second: "1", requests: 2 },
    {
      label: "a field holding an Int and one holding its Text",
      first: { a: 1 },
      second: { a: "1" },
      requests: 2,
    },
  ])("$label: $requests request(s)", async ({ first, second, requests }) => {
    const { app, launched } = onceApp([first, second]);
    const { dispose } = mount(app, host);
    (app as MountedApp)._dispatch("go", {});
    await tick(0);
    expect(launched).toHaveLength(requests);
    expect(launched[0]).toBe(first);
    dispose();
  });

  it("discards a later emit of an input == to one an earlier dispatch spent", async () => {
    const { app, launched } = onceApp([{ b: 2, a: 1 }]);
    const { dispose } = mount(app, host);
    (app as MountedApp)._dispatch("go", {});
    (app as MountedApp)._dispatch("go", {});
    await tick(0);
    expect(launched).toEqual([{ b: 2, a: 1 }]);
    dispose();
  });
});

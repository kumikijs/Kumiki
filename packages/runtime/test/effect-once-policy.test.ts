import type { AppShape, MountedApp } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as _stdlibCore from "../src/stdlib.ts";
import { bareApp } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";
import { picked } from "./helpers/files.ts";
import { tick } from "./helpers/time.ts";

/**
 * A `once` effect `load`, and a `go` click whose reducer emits it with each of the `inputs` its
 * element carries.
 */
function onceApp(): { app: AppShape; launched: unknown[] } {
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
        apply: (_s, p) => ({
          slots: {},
          emits: (p.$el as { inputs: unknown[] }).inputs.map((x) => ({
            effect: "load",
            args: [x],
          })),
        }),
      },
    ],
    root: () => ({ kind: "column", children: [] }),
  });
  return { app, launched };
}

const onePick = picked("x");
const nanIn = { k: Number.NaN };
const { mapInsert, setAdd } = _stdlibCore;
const nanKeyed = mapInsert({}, Number.NaN, 1);
const one = { id: 1, tag: "a" };
const two = { id: 2, tag: "b" };
// What a `Decoder.Json(T)` lowers to: one check for each `T`.
const intCheck = (v: unknown) => ({ kind: "ok", value: v });
const textCheck = (v: unknown) => ({ kind: "ok", value: v });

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
      label: "a Map's entries inserted in another order, keyed by records",
      first: mapInsert(mapInsert({}, one, 1), two, 2),
      second: mapInsert(mapInsert({}, { tag: "b", id: 2 }, 2), { tag: "a", id: 1 }, 1),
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
    { label: "two picks holding one File", first: onePick, second: { ...onePick }, requests: 1 },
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
      label: "NaN in a field of two inputs built apart, which are not ==",
      first: { k: Number.NaN },
      second: { k: Number.NaN },
      requests: 2,
    },
    {
      label: "one NaN-holding input emitted twice, which is == to nothing, itself included",
      first: nanIn,
      second: nanIn,
      requests: 2,
    },
    {
      label: "one Map keyed by NaN emitted twice, as the key its NaN is stored under",
      first: nanKeyed,
      second: nanKeyed,
      requests: 1,
    },
    {
      label: "two Maps keyed by NaN built apart",
      first: mapInsert({}, Number.NaN, 1),
      second: mapInsert({}, Number.NaN, 1),
      requests: 1,
    },
    {
      label: "two Sets holding NaN built apart",
      first: setAdd({}, Number.NaN),
      second: setAdd({}, Number.NaN),
      requests: 1,
    },
    {
      label: "two picked Files with the same name, size and type",
      first: picked("x"),
      second: picked("y"),
      requests: 2,
    },
    {
      label: "one Decoder check in each",
      first: { key: "k", decode: intCheck },
      second: { key: "k", decode: intCheck },
      requests: 1,
    },
    {
      label: "two Decoder checks",
      first: { key: "k", decode: intCheck },
      second: { key: "k", decode: textCheck },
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
    const { app, launched } = onceApp();
    const { dispose } = mount(app, host);
    (app as MountedApp)._dispatch("go", { inputs: [first, second] });
    await tick(0);
    expect(launched).toHaveLength(requests);
    expect(launched[0]).toBe(first);
    dispose();
  });

  it.each([
    { label: "in flight", settle: false },
    { label: "settled", settle: true },
  ])("discards a later dispatch's emit == to one spent, $label", async ({ settle }) => {
    const { app, launched } = onceApp();
    const { dispose } = mount(app, host);
    const spent = { a: 1, b: 2 };
    (app as MountedApp)._dispatch("go", { inputs: [spent] });
    if (settle) await tick(0);
    (app as MountedApp)._dispatch("go", { inputs: [{ b: 2, a: 1 }] });
    await tick(0);
    expect(launched).toHaveLength(1);
    expect(launched[0]).toBe(spent);
    dispose();
  });
});

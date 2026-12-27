import { expect, it } from "vitest";
import type { ShowShape } from "../src/stdlib.ts";
import * as _stdlibCore from "../src/stdlib.ts";

const HI = new TextEncoder().encode("hi");

it.each<{ name: string; value: unknown; shape?: ShowShape; want: unknown }>([
  {
    name: "shows each value, a Bytes as its base64",
    value: { label: HI, expanded: true, level: 2 },
    want: { label: "aGk=", expanded: "true", level: "2" },
  },
  {
    name: "shows a Map's values by the value part of its shape",
    value: { label: [1, 2] },
    shape: ["m", 0, 0, ["t", 0, 0]],
    want: { label: "(1, 2)" },
  },
  {
    name: "shows a record's fields each by its own shape",
    value: { label: [1, 2], level: [3, 4] },
    shape: { label: ["t", 0, 0] },
    want: { label: "(1, 2)", level: "[3, 4]" },
  },
  {
    name: "keeps a nullish value as it is, so it still writes over a root's value and then none",
    value: { label: "x", hidden: null, busy: undefined },
    want: { label: "x", hidden: null, busy: undefined },
  },
  {
    name: "keeps a key named __proto__ as one of its own",
    value: JSON.parse('{"__proto__": 1}'),
    want: Object.fromEntries([["__proto__", "1"]]),
  },
  { name: "hands back a Text, which is no map", value: "hi", want: "hi" },
  { name: "hands back a List, which is no map", value: ["a"], want: ["a"] },
])("$name", ({ value, shape, want }) => {
  expect(_stdlibCore.showEach(value, shape)).toStrictEqual(want);
});

it.each<{ name: string; value: unknown; shape?: ShowShape; want: unknown }>([
  { name: "a Bytes as its base64", value: HI, want: "aGk=" },
  { name: "a Bool as the text ARIA reads", value: false, want: "false" },
  { name: "a tuple by its shape", value: [1, 2], shape: ["t", 0, 0], want: "(1, 2)" },
  { name: "null as itself, which writes no attribute", value: null, want: null },
  { name: "undefined as itself, which writes no attribute", value: undefined, want: undefined },
])("an attribute value is shown, or kept when it is nullish: $name", ({ value, shape, want }) => {
  expect(_stdlibCore.showAttr(value, shape)).toBe(want);
});

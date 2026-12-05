import { expect, it } from "vitest";
import { _stdlibCore, type ShowShape } from "../src/stdlib.ts";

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
    name: "leaves out a nullish value, which writes no attribute",
    value: { label: "x", hidden: null, busy: undefined },
    want: { label: "x" },
  },
  { name: "hands back a Text, which is no map", value: "hi", want: "hi" },
  { name: "hands back a List, which is no map", value: ["a"], want: ["a"] },
])("$name", ({ value, shape, want }) => {
  expect(_stdlibCore.showEach(value, shape)).toEqual(want);
});

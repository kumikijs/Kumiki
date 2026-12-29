import { feature } from "@kumikijs/examples";
import { afterEach, beforeEach, expect, it } from "vitest";
import { clickContaining, mountApp, waitUntil } from "./helpers/dom.ts";
import { loadApp } from "./helpers/load.ts";

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

it("loads what a type with one field fewer stored, and a save keeps all of it", async () => {
  const { root, handle } = mountApp(await loadApp(feature("356-stored-by-an-older-type")));
  const shows = (text: string) => waitUntil(() => (root.textContent ?? "").includes(text));
  try {
    await shows("2 todos");
    clickContaining(root, "Star walk the dog");
    await shows("walk the dog, starred");
    expect(JSON.parse(localStorage.getItem("todos") ?? "null")).toEqual({
      a: { id: "a", text: "buy milk", done: true, starred: false },
      b: { id: "b", text: "walk the dog", done: false, starred: true },
    });
  } finally {
    handle.dispose();
    root.remove();
  }
});

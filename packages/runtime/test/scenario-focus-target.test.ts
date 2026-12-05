import type { TileNode } from "@kumikijs/runtime";
import { runScenario } from "@kumikijs/runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appOf } from "./helpers/app.ts";
import { freshRoot } from "./helpers/dom.ts";

let root: HTMLElement;

beforeEach(() => {
  root = freshRoot();
});
afterEach(() => {
  root.remove();
});

/**
 * Run a scenario that focuses `#w` and then blurs it, over `node` carrying that id and an
 * `onFocus` / `onBlur` spy each. Hands back the run's report, the spies, and each event a
 * capturing listener on the root saw, as `<type> <tag of its target>`: neither event bubbles, so
 * capture is the one way to see where it was dispatched.
 */
async function focusThenBlur(node: TileNode) {
  const onFocus = vi.fn();
  const onBlur = vi.fn();
  const reached: string[] = [];
  const record = (e: Event): void => {
    reached.push(`${e.type} ${(e.target as Element).tagName.toLowerCase()}`);
  };
  root.addEventListener("focus", record, true);
  root.addEventListener("blur", record, true);
  const app = appOf((): TileNode => ({ ...node, props: { id: "w", onFocus, onBlur } }));
  const report = await runScenario(
    app,
    root,
    { steps: [{ do: { focus: "#w" } }, { do: { blur: "#w" } }] },
    { settleMs: 0 },
  );
  return { report, onFocus, onBlur, reached };
}

describe("a scenario's focus and blur on a tile that wraps the element taking focus", () => {
  it.each<[string, string, TileNode]>([
    ["check", "input", { kind: "check", checked: false }],
    ["switch", "input", { kind: "switch", checked: false }],
    ["radio", "input", { kind: "radio", group: "g" }],
    ["details", "summary", { kind: "details", summary: "Q", children: [] }],
  ])("reach the %s's <%s>, and not the handlers on its wrapper", async (_, takesFocus, node) => {
    const { report, onFocus, onBlur, reached } = await focusThenBlur(node);
    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
    expect(onFocus).not.toHaveBeenCalled();
    expect(onBlur).not.toHaveBeenCalled();
    expect(reached).toEqual([`focus ${takesFocus}`, `blur ${takesFocus}`]);
  });

  it("reach an input itself, which takes focus, and run its handlers", async () => {
    const { report, onFocus, onBlur, reached } = await focusThenBlur({ kind: "input", value: "" });
    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(reached).toEqual(["focus input", "blur input"]);
  });
});

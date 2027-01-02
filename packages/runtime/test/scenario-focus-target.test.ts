import type { TileNode, TileProps } from "@kumikijs/runtime";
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
 * Run a scenario that focuses `target` and then blurs it, over the tree `render` builds around an
 * `onFocus` / `onBlur` spy each. Hands back the run's report, the spies, and each event a
 * capturing listener on the root saw, as `<type> <tag of its target>`: neither event bubbles, so
 * capture is the one way to see where it was dispatched.
 */
async function focusThenBlur(render: (handlers: TileProps) => TileNode, target = "#w") {
  const onFocus = vi.fn();
  const onBlur = vi.fn();
  const reached: string[] = [];
  const record = (e: Event): void => {
    reached.push(`${e.type} ${(e.target as Element).tagName.toLowerCase()}`);
  };
  root.addEventListener("focus", record, true);
  root.addEventListener("blur", record, true);
  const app = appOf(() => render({ onFocus, onBlur }));
  const report = await runScenario(
    app,
    root,
    { steps: [{ do: { focus: target } }, { do: { blur: target } }] },
    { settleMs: 0 },
  );
  return { report, onFocus, onBlur, reached };
}

/** `node` as `#w`, carrying the handlers itself. */
const carrying =
  (node: TileNode) =>
  (handlers: TileProps): TileNode => ({ ...node, props: { id: "w", ...handlers } });

describe("a scenario's focus and blur on a tile that wraps the element taking focus", () => {
  it.each<[string, string, TileNode]>([
    ["check", "input", { kind: "check", checked: false }],
    ["switch", "input", { kind: "switch", checked: false }],
    ["radio", "input", { kind: "radio", group: "g" }],
    ["details", "summary", { kind: "details", summary: "Q", children: [] }],
  ])("focus the %s's <%s>, blur nothing, and run no handler on the wrapper", async (_, takesFocus, node) => {
    const { report, onFocus, onBlur, reached } = await focusThenBlur(
      carrying(node),
      `[data-kumiki-tile="${node.kind}"]`,
    );
    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
    expect(onFocus).not.toHaveBeenCalled();
    expect(onBlur).not.toHaveBeenCalled();
    expect(reached).toEqual([`focus ${takesFocus}`]);
  });

  it("focus the input a label names, and blur nothing, as blur() on a label does", async () => {
    const { report, onFocus, onBlur, reached } = await focusThenBlur((handlers) => ({
      kind: "box",
      children: [
        { kind: "label", text: "Note", props: { id: "w", for: "note" } },
        { kind: "input", value: "", props: { id: "note", ...handlers } },
      ],
    }));
    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).not.toHaveBeenCalled();
    expect(reached).toEqual(["focus input"]);
  });

  it("reach an input itself, which takes focus, and run its handlers", async () => {
    const { report, onFocus, onBlur, reached } = await focusThenBlur(
      carrying({ kind: "input", value: "" }),
    );
    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(reached).toEqual(["focus input", "blur input"]);
  });

  it.each([
    ["had it", true],
    ["did not have it", false],
  ])("tell what is around a control, which %s, as the focus comes and goes", async (_, autoFocus) => {
    const around: string[] = [];
    for (const type of ["focusin", "focusout"]) {
      root.addEventListener(type, ({ target }) => {
        around.push(`${type} ${document.activeElement === target ? "with" : "without"} the focus`);
      });
    }
    const app = appOf(() => ({
      kind: "input",
      value: "",
      props: { id: "w", auto_focus: autoFocus },
    }));
    const steps = [{ do: { focus: "#w" } }, { do: { blur: "#w" } }];

    const report = await runScenario(app, root, { steps }, { settleMs: 0 });

    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
    expect(around.at(-1)).toBe("focusout without the focus");
    expect(around.filter((line) => line.startsWith("focusout"))).toHaveLength(1);
  });
});

describe("a scenario's hover on a box, whose id is on its <input>", () => {
  it.each<TileNode>([
    { kind: "check", checked: false },
    { kind: "switch", checked: false },
    { kind: "radio", group: "g" },
  ])("enters its tile, which has the handler: $kind", async (node) => {
    const onMouseEnter = vi.fn();
    const app = appOf(() => ({ ...node, props: { id: "w", onMouseEnter } }));
    const steps = [{ do: { hover: "#w" } }];
    const report = await runScenario(app, root, { steps }, { settleMs: 0 });
    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
    expect(onMouseEnter).toHaveBeenCalledTimes(1);
  });
});

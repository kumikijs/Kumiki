import { _stdlib } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderedRoot } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";

type Rendered = { node: Record<string, unknown>; calls: number };

/** The node `tile` renders as the page, and how many calls rendering it made to show a value. */
async function shown(tile: string): Promise<Rendered> {
  const spies = [
    vi.spyOn(_stdlib, "show"),
    vi.spyOn(_stdlib, "showAttr"),
    vi.spyOn(_stdlib, "showEach"),
  ];
  const node = await renderedRoot<Record<string, unknown>>(
    withApp(`slot n : Int = 7\nslot label : Text = "live"\ntile App = ${tile}`),
    { prefix: "shown-literal" },
  );
  return { node, calls: spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the text a tile is written with", () => {
  it.each<[string, string, Record<string, unknown>]>([
    ["a text's content", 'text("go")', { text: "go" }],
    ["a button's named text", 'button(text="go")', { text: "go" }],
    ["a link's text and target", 'link(to="/x") {text: "Home"}', { text: "Home", to: "/x" }],
    ["an image's source", 'image(src="a.png", alt="a")', { src: "a.png" }],
    ["an icon's name", 'icon(name="home")', { name: "home" }],
    [
      "an ARIA value",
      'text("go") {aria-label: "Main"}',
      { props: { aria: { "aria-label": "Main" } } },
    ],
    ["the content a button leaves out", "button()", { text: "" }],
    ["the target a link leaves out", 'link(text="Home")', { text: "Home", to: "" }],
  ])("is rendered as written, with nothing to show, for %s", async (_, tile, fields) => {
    const { node, calls } = await shown(tile);
    expect(node).toMatchObject(fields);
    expect(calls).toBe(0);
  });

  it.each<[string, string, Record<string, unknown>]>([
    ["a number", "text(n)", { text: "7" }],
    ["a slot's text", "text(label)", { text: "live" }],
    ["text joined to a number", 'text("n=" + n.show)', { text: "n=7" }],
    ["an ARIA value read from a slot", 'text("go") {aria-label: label}', { text: "go" }],
  ])("is still shown where it is %s", async (_, tile, fields) => {
    const { node, calls } = await shown(tile);
    expect(node).toMatchObject(fields);
    expect(calls).toBeGreaterThan(0);
  });
});

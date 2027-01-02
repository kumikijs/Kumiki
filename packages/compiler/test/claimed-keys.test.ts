import { describe, expect, it } from "vitest";
import { errorsOf, pointedErrorsOf, pointedParseErrorOf } from "./helpers/diagnostics.ts";
import { loweredOf } from "./helpers/module.ts";
import { withApp } from "./helpers/programs.ts";
import { reducerTestOn } from "./helpers/test-layer.ts";

/** A program whose one reducer runs on `trigger`, of the tile `Area`. */
const on = (trigger: string): string =>
  withApp(`slot draft : Text = ""
reducer send on=${trigger} do= draft := ""
tile Area = textarea(bind=draft, aria-label="Message")
tile App = column(Area)`);

describe("the keys a ui.key trigger takes", () => {
  it.each([
    ['ui.key(Area, "Enter")', '[{"key":"Enter","held":[]}]'],
    ['ui.key(Area#note, "shift+Enter")', '[{"key":"Enter","held":["shift"]}]'],
    ['ui.key(_, "ArrowUp", "mod+k",)', '[{"key":"ArrowUp","held":[]},{"key":"k","held":["mod"]}]'],
  ])("go to the reducer of %s", (trigger, keys) => {
    expect(loweredOf(on(trigger))).toContain(`event: { kind: "ui", ev: "key", keys: ${keys} }`);
  });

  it("are any where it names none", () => {
    expect(loweredOf(on("ui.key(Area)"))).toContain('event: { kind: "ui", ev: "key" }');
  });
});

describe("a trigger that writes its keys another way", () => {
  it.each([
    ['ui.key(Area, "Ctrl+S")', ["ctrl+s"]],
    ['ui.key(Area, "Tab", "shift+Entr")', ["shift+Enter"]],
  ])("is E0251 at the key of %s, with the one meant", (trigger, meant) => {
    const src = on(trigger);
    const [error, ...others] = errorsOf(src);
    expect(others).toEqual([]);
    expect(error).toMatchObject({ code: "E0251", kind: "unknown-key", didYouMean: meant });
    const { line, col } = error?.namePos ?? { line: 0, col: 0 };
    const written = trigger.slice(trigger.lastIndexOf(', "') + 3, -2);
    expect(src.split("\n")[line - 1]?.slice(col - 1)).toMatch(`${written}"`);
  });

  it("is E0251 with the keys there are, where nothing is near", () => {
    expect(pointedErrorsOf(on('ui.key(Area, "Submit")'))).toEqual([
      {
        code: "E0251",
        message: expect.stringMatching(/^"Submit" writes no key: .* nor one of Enter, .*F12$/),
        text: '"Submit") do= draft := ""',
      },
    ]);
  });

  it.each([
    [
      "a key without quotes",
      "ui.key(Area, Enter)",
      'A key is written in quotes, such as "Enter" or "shift+Enter"',
      'Enter) do= draft := ""',
    ],
    [
      "another event with a key",
      'ui.click(Area, "Enter")',
      "`ui.click` takes a tile only: `ui.key` is what takes keys",
      ', "Enter") do= draft := ""',
    ],
  ])("does not parse with %s", (_, trigger, message, text) => {
    expect(pointedParseErrorOf(on(trigger))).toMatchObject({ message, text });
  });
});

describe("the key a test hands a reducer", () => {
  const mismatch = (trigger: string, write: string): string =>
    `The key this event has is not one that reducer "r" runs on, \`${trigger}\`: write \`${write}\``;

  it.each([
    ['ui.key(S, "Enter")', 'key: "Enter"'],
    ['ui.key(S, "Enter")', 'type: ui.key, key: "Enter", shift: false'],
    ['ui.key(S, "shift+Enter")', 'key: "Enter", shift: true'],
    ['ui.key(S, "mod+s")', 'key: "s", ctrl: true'],
    ['ui.key(S, "mod+s")', 'key: "s", meta: true'],
    ['ui.key(S, "ArrowUp", "ArrowDown")', 'key: "ArrowDown"'],
    ['ui.key(S, "Enter")', 'key: "En" + "ter"'],
    ['ui.key(S, "Enter")', 'key: "Enter", ctrl: 1 > 2'],
    ['ui.key(S, "Enter")', "target: S"],
    ["ui.key(S)", 'key: "a"'],
  ])("is one that %s takes: %s", (trigger, event) => {
    expect(pointedErrorsOf(reducerTestOn(trigger, event))).toEqual([]);
  });

  it.each([
    ['ui.key(S, "Enter")', 'key: "a"', 'key: "Enter"'],
    ['ui.key(S, "Enter")', 'key: "Enter", ctrl: true', 'key: "Enter"'],
    ['ui.key(S, "shift+Enter")', 'key: "Enter"', 'key: "Enter", shift: true'],
    ['ui.key(S, "Space")', 'key: "Space"', 'key: " "'],
    ['ui.key(S, "Tab", "a")', 'key: "b"', 'key: "Tab"`, or another of them'],
  ])("is E0716 where %s does not take it: %s", (trigger, event, write) => {
    const [error, ...others] = pointedErrorsOf(reducerTestOn(trigger, event));
    expect(others).toEqual([]);
    expect(error).toMatchObject({
      code: "E0716",
      message: mismatch(trigger, write).replace(/them`$/, "them"),
    });
    expect(event.slice(event.indexOf('"'))).toContain(error?.text.slice(0, 3));
  });
});

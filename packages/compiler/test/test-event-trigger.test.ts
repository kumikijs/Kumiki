import { describe, expect, it } from "vitest";
import { codesOf, pointedErrorsOf, pointedParseErrorOf } from "./helpers/diagnostics.ts";
import { property, reducerTestOn, withTest } from "./helpers/test-layer.ts";

/** E0716's message, for a `type` the reducer under test does not run on. */
const typeMessage = (written: string, reducer: string, trigger: string, write: string): string =>
  `\`type: ${written}\` is not the event reducer "${reducer}" runs on, \`${trigger}\`: ` +
  `write \`type: ${write}\`, or leave \`type\` out`;

/** E0716's message, for a ui `target` that is not the tile the reducer's trigger aims at. */
const targetMessage = (written: string, reducer: string, trigger: string, tile: string): string =>
  `\`target: ${written}\` is not the tile reducer "${reducer}" runs on, \`${trigger}\`: ` +
  `write \`target: ${tile}\`, or leave \`target\` out`;

describe("a reducer-test's event is the one its reducer runs on", () => {
  // Every other event a trigger names is accepted where `type` is read as the trigger grammar.
  it.each([
    ["a ui event, with its tile as target", "ui.click(B)", "type: ui.click, target: B"],
    ["a ui event, with no target", "ui.hover(B)", "type: ui.hover"],
    [
      "a ui event whose trigger names an id, with its tile as target",
      "ui.click(B#x)",
      "type: ui.click, target: B",
    ],
    ["a timer, with no target", "timer(1s)", "type: timer"],
    [
      "a ui event whose trigger aims at any tile, with a tile as target",
      "ui.click(_)",
      "type: ui.click, target: S",
    ],
  ])("accepts %s", (_, trigger, event) => {
    expect(pointedErrorsOf(reducerTestOn(trigger, event))).toEqual([]);
  });

  it.each([
    ["an event with no type", "app.error", ""],
    ["an event with a payload and no type", "app.error", 'message: "boom"'],
  ])("accepts %s, which names no event to hold", (_, trigger, event) => {
    expect(pointedErrorsOf(reducerTestOn(trigger, event))).toEqual([]);
  });

  it.each([
    [
      "a ui event for an app event",
      "app.error",
      "ui.click, target: B",
      "ui.click",
      "app.error",
      "app.error",
    ],
    [
      "an app event for a ui event",
      "ui.click(B)",
      "app.error",
      "app.error",
      "ui.click(B)",
      "ui.click",
    ],
    [
      "another ui event",
      "ui.click(B)",
      "ui.hover, target: B",
      "ui.hover",
      "ui.click(B)",
      "ui.click",
    ],
    ["another app event", "app.start", "app.stop", "app.stop", "app.start", "app.start"],
    [
      "another tile event",
      "tile.mount(B)",
      "tile.unmount(B)",
      "tile.unmount(B)",
      "tile.mount(B)",
      "tile.mount(B)",
    ],
    [
      "another tile",
      "tile.mount(B)",
      "tile.mount(S)",
      "tile.mount(S)",
      "tile.mount(B)",
      "tile.mount(B)",
    ],
    [
      "another route pattern",
      'route.enter("/")',
      'route.enter("/404")',
      'route.enter("/404")',
      'route.enter("/")',
      'route.enter("/")',
    ],
    ["a timer for a ui event", "ui.click(B)", "timer", "timer", "ui.click(B)", "ui.click"],
    [
      "another effect's outcome",
      "persist.err(_, _)",
      "toast.err",
      "toast.err",
      "persist.err",
      "persist.err",
    ],
    [
      "the effect's other outcome",
      "persist.err(_, _)",
      "persist.ok",
      "persist.ok",
      "persist.err",
      "persist.err",
    ],
  ])("reports %s at `type`", (_, trigger, type, written, on, write) => {
    expect(pointedErrorsOf(reducerTestOn(trigger, `type: ${type}`))).toEqual([
      { code: "E0716", message: typeMessage(written, "r", on, write), text: `${type}}}` },
    ]);
  });

  it("reports a ui target that is not the tile the trigger aims at, at `target`", () => {
    expect(pointedErrorsOf(reducerTestOn("ui.click(B)", "type: ui.click, target: S"))).toEqual([
      { code: "E0716", message: targetMessage("S", "r", "ui.click(B)", "B"), text: "S}}" },
    ]);
  });

  it("reports only the `type` when both it and the target are wrong", () => {
    expect(pointedErrorsOf(reducerTestOn("ui.click(B)", "type: ui.hover, target: S"))).toEqual([
      {
        code: "E0716",
        message: typeMessage("ui.hover", "r", "ui.click(B)", "ui.click"),
        text: "ui.hover, target: S}}",
      },
    ]);
  });

  it("still holds the `type` to the trigger when the `target` names no tile", () => {
    expect(pointedErrorsOf(reducerTestOn("ui.click(B)", "type: ui.hover, target: Nope"))).toEqual([
      { code: "E0105", message: 'Reference to undefined tile "Nope"', text: "Nope}}" },
      {
        code: "E0716",
        message: typeMessage("ui.hover", "r", "ui.click(B)", "ui.click"),
        text: "ui.hover, target: Nope}}",
      },
    ]);
  });

  it.each([
    ["a ui event", "ui.click(B)"],
    ["a timer", "timer(1s)"],
  ])("refuses the shorthand `{type}` in a test of %s as naming no event", (_, trigger) => {
    expect(pointedParseErrorOf(reducerTestOn(trigger, "type"))?.text).toBe("type}}");
  });

  it.each([
    ["an effect the program does not have", "persist.err(_, _)", "type: presist.err", "E0104"],
    ["an outcome the effect does not have", "persist.err(_, _)", "type: persist.done", "E0108"],
    ["a tile the program does not have", "tile.mount(B)", "type: tile.mount(Nope)", "E0105"],
    ["a built-in tile in a tile event", "tile.mount(B)", "type: tile.mount(text)", "E0105"],
    ["a target the program does not have", "ui.click(B)", "type: ui.click, target: Nope", "E0105"],
    ["a `null` type", "ui.click(B)", "type: null", "E0235"],
    ["a wildcard type", "ui.click(B)", "type: <any-id>", "E0109"],
  ])("reports %s as that alone", (_, trigger, event, code) => {
    expect(codesOf(reducerTestOn(trigger, event))).toEqual([code]);
  });

  it("holds a reducer-test of the shared program's reducer too", () => {
    // The event hands `failed` the error it binds, so its `type` is all that is wrong.
    const src = withTest(`    reducer-test failed
        given  = {slots: {label: ""}, event: {type: persist.ok, error: "disk full"}}
        expect = {slots: {label: ""}, effects: []}`);
    expect(pointedErrorsOf(src)).toEqual([
      {
        code: "E0716",
        message: typeMessage("persist.ok", "failed", "persist.err", "persist.err"),
        text: 'persist.ok, error: "disk full"}}',
      },
    ]);
  });

  it("says nothing more of a reducer the program does not have", () => {
    const src = withTest(`    reducer-test nope
        given  = {slots: {count: 0}, event: {type: app.error}}
        expect = {slots: {count: 0}, effects: []}`);
    expect(codesOf(src)).toEqual(["E0102"]);
  });
});

describe("a property-test's event is one a reducer its invariant runs runs on", () => {
  it("reports an event the one reducer it runs does not run on", () => {
    const src = property(
      "{n: Int}",
      "{slots: {count: n}, event: {type: app.error}}",
      "run-reducer(inc).slots.count == n + 1",
    );
    expect(pointedErrorsOf(src)).toEqual([
      {
        code: "E0716",
        message: typeMessage("app.error", "inc", "ui.click(B)", "ui.click"),
        text: "app.error}}",
      },
    ]);
  });

  it("accepts the event that reducer runs on, run more than once", () => {
    const src = property(
      "{n: Int}",
      "{slots: {count: n}, event: {type: ui.click, target: B}}",
      "run-reducer(inc).slots.count == run-reducer(inc).slots.count",
    );
    expect(codesOf(src)).toEqual([]);
  });

  it.each([
    ["one after the other", "run-reducer(inc).slots.count >= run-reducer(tick).slots.count - 1"],
    ["chained", "run-reducer(inc).run-reducer(tick).slots.count >= n"],
  ])("reports an event that none of the reducers it runs, %s, runs on", (_, invariant) => {
    const src = property("{n: Int}", "{slots: {count: n}, event: {type: app.error}}", invariant);
    expect(pointedErrorsOf(src)).toEqual([
      {
        code: "E0716",
        message:
          "`type: app.error` matches none of the events the invariant's reducers run on " +
          '("inc" on `ui.click(B)`, "tick" on `timer`): write one of them, or leave `type` out',
        text: "app.error}}",
      },
    ]);
  });

  it.each([
    ["the event one of them runs on", "type: timer"],
    ["the event and target of one of them", "type: ui.click, target: B"],
  ])("accepts %s", (_, event) => {
    const invariant = "run-reducer(inc).slots.count >= run-reducer(tick).slots.count - 1";
    const src = property("{n: Int}", `{slots: {count: n}, event: {${event}}}`, invariant);
    expect(pointedErrorsOf(src)).toEqual([]);
  });

  it("holds `target` to the one reducer that runs on the event", () => {
    const invariant = "run-reducer(inc).slots.count >= run-reducer(tick).slots.count - 1";
    const src = property(
      "{n: Int}",
      "{slots: {count: n}, event: {type: ui.click, target: S}}",
      invariant,
    );
    expect(pointedErrorsOf(src)).toEqual([
      { code: "E0716", message: targetMessage("S", "inc", "ui.click(B)", "B"), text: "S}}" },
    ]);
  });

  it("holds `target` to none when several reducers run on the event", () => {
    const invariant = "run-reducer(inc).slots.count == run-reducer(note).slots.count + 1";
    const src = property(
      "{n: Int}",
      "{slots: {count: n}, event: {type: ui.click, target: S}}",
      invariant,
    );
    expect(pointedErrorsOf(src)).toEqual([]);
  });

  it("holds it to no trigger when the invariant runs no reducer", () => {
    const src = property("{n: Int}", "{slots: {count: n}, event: {type: app.error}}", "true");
    expect(codesOf(src)).toEqual([]);
  });
});

describe("a `target` written without `type` is held to the trigger", () => {
  it("accepts the tile a ui trigger aims at", () => {
    expect(pointedErrorsOf(reducerTestOn("ui.click(B)", "target: B"))).toEqual([]);
  });

  it("reports another tile at `target`", () => {
    expect(pointedErrorsOf(reducerTestOn("ui.click(B)", "target: S"))).toEqual([
      { code: "E0716", message: targetMessage("S", "r", "ui.click(B)", "B"), text: "S}}" },
    ]);
  });

  it.each([
    ["the trigger's tile", "ui.click(B)"],
    ["any tile", "ui.click(_)"],
  ])("reports a tile the program does not have for a trigger aimed at %s", (_, trigger) => {
    expect(pointedErrorsOf(reducerTestOn(trigger, "target: Nope"))).toEqual([
      { code: "E0105", message: 'Reference to undefined tile "Nope"', text: "Nope}}" },
    ]);
  });

  it.each([
    ["an app event", "app.error"],
    ["an effect's outcome", "persist.err(_, _)"],
  ])("does not read a `target` given to %s, which is aimed at nothing", (_, trigger) => {
    expect(pointedErrorsOf(reducerTestOn(trigger, "target: Nope"))).toEqual([]);
  });
});

describe("a timer's `target` is the name its trigger gives it", () => {
  /** E0716's message, for a `target` that is not the timer reducer `r`'s trigger names. */
  const timerMessage = (written: string, name: string | undefined): string =>
    name === undefined
      ? `\`target: ${written}\` is not the timer reducer "r" runs on, which has no \`name=\`: ` +
        "leave `target` out"
      : `\`target: ${written}\` is not the timer reducer "r" runs on: ` +
        `write \`target: ${name}\`, or leave \`target\` out`;

  it.each([
    ["with `type`", "type: timer, target: refresh"],
    ["without `type`", "target: refresh"],
  ])("accepts that name %s", (_, event) => {
    expect(pointedErrorsOf(reducerTestOn("timer(1s, name=refresh)", event))).toEqual([]);
  });

  it.each([
    ["with `type`", "type: timer, target: countdown"],
    ["without `type`", "target: countdown"],
  ])("reports another name %s, at `target`", (_, event) => {
    expect(pointedErrorsOf(reducerTestOn("timer(1s, name=refresh)", event))).toEqual([
      { code: "E0716", message: timerMessage("countdown", "refresh"), text: "countdown}}" },
    ]);
  });

  it("reports any name for a timer its trigger gives none", () => {
    expect(pointedErrorsOf(reducerTestOn("timer(1s)", "type: timer, target: refresh"))).toEqual([
      { code: "E0716", message: timerMessage("refresh", undefined), text: "refresh}}" },
    ]);
  });
});

describe("a tile wired to run the reducer is a `target` its event may name", () => {
  /** A reducer-test of `tap`, which runs on a click on `Sink` and on whatever `Plus` wires. */
  const tapOn = (plus: string, event: string): string =>
    `${withTest(`    reducer-test tap
        given  = {slots: {count: 0}, event: {${event}}}
        expect = {slots: {count: 1}, effects: []}`)}reducer tap on=ui.click(Sink) do= count := count + 1
tile Sink = button(text="sink")
tile Plus = ${plus}
`;

  it.each([
    ["on itself", 'button(text="+", onClick=tap)'],
    ["inside it", 'row(text("count"), button(text="+", onClick=tap))'],
  ])("accepts a tile that renders the handler %s", (_, plus) => {
    expect(pointedErrorsOf(tapOn(plus, "type: ui.click, target: Plus"))).toEqual([]);
    expect(pointedErrorsOf(tapOn(plus, "target: Plus"))).toEqual([]);
  });

  it.each([
    ["another reducer", 'button(text="+", onClick=inc)'],
    ["another event", 'button(text="+", onMouseEnter=tap)'],
  ])("reports a tile whose handler is for %s", (_, plus) => {
    expect(pointedErrorsOf(tapOn(plus, "type: ui.click, target: Plus"))).toEqual([
      {
        code: "E0716",
        message: targetMessage("Plus", "tap", "ui.click(Sink)", "Sink"),
        text: "Plus}}",
      },
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { checkSource, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const PLANS = '[{label: "Free", value: "free"}, {label: "Pro", value: "pro"}]';

const warned = (source: string) => checkSource(source).filter((d) => d.code.startsWith("W0240"));

describe("a select that starts out blank is reported (W0240)", () => {
  it("points at the bind, and names the two ways out", () => {
    const source = withApp(`slot plan : Text = ""
tile App = column(select(bind=plan, options=${PLANS}))`);
    expect(pointedDiagnosticsOf(source)).toMatchObject([
      { code: "W0240", text: expect.stringMatching(/^plan, /) },
    ]);
    expect(warned(source)).toMatchObject([
      { severity: "warning", message: expect.stringContaining('placeholder="…"') },
    ]);
  });

  it.each([
    ["a number", "slot n : Int = 3", "n", '[{label: "1", value: 1}, {label: "2", value: 2}]'],
    [
      "a variant",
      "type Size = S | M | L\nslot size : Size = L",
      "size",
      '[{label: "Small", value: S}, {label: "Medium", value: M}]',
    ],
    [
      "a payload",
      'slot by : Option(Text) = Some("name")',
      "by",
      '[{label: "None", value: None}, {label: "Date", value: Some("date")}]',
    ],
    [
      "a record",
      "slot at : {x: Int, y: Int} = {x: 1, y: 2}",
      "at",
      '[{label: "Swapped", value: {x: 2, y: 1}}]',
    ],
    ["a field", 'slot form : {plan: Text} = {plan: "team"}', "form.plan", PLANS],
    ["what is in a Some", 'slot plan : Option(Text) = Some("team")', "plan.get", PLANS],
    [
      "the options of either branch",
      'slot plan : Text = "team"\nslot b : Bool = false',
      "plan",
      `if b then ${PLANS} else [{label: "Free", value: "free"}]`,
    ],
  ])("for %s", (_, defs, bind, options) => {
    const source = withApp(`${defs}\ntile App = column(select(bind=${bind}, options=${options}))`);
    expect(warned(source)).toHaveLength(1);
  });
});

describe("a select is not reported", () => {
  const PLAN = 'slot plan : Text = "team"';
  it.each([
    ["that has a placeholder", PLAN, `select(bind=plan, options=${PLANS}, placeholder="Choose")`],
    ["with one in its block", PLAN, `select(bind=plan, options=${PLANS}) {placeholder: "Choose"}`],
    [
      "whose value an option has",
      'slot plan : Text = "pro"',
      `select(bind=plan, options=${PLANS})`,
    ],
    [
      "whose number an option writes another way",
      "slot n : Float = 1",
      'select(bind=n, options=[{label: "1", value: 1.0}])',
    ],
    [
      "whose record an option writes in another order",
      "slot at : {x: Int, y: Int} = {x: 1, y: 2}",
      'select(bind=at, options=[{label: "Here", value: {y: 2, x: 1}}])',
    ],
    [
      "whose value one branch offers",
      `${PLAN}\nslot b : Bool = false`,
      `select(bind=plan, options=if b then ${PLANS} else [{label: "Team", value: "team"}])`,
    ],
    [
      "whose options are not written out",
      `${PLAN}\nslot names : List(Text) = []`,
      "select(bind=plan, options=names.map({label: $1, value: $1}))",
    ],
    [
      "with one option that is not",
      `${PLAN}\nslot name : Text = "x"`,
      'select(bind=plan, options=[{label: "Free", value: "free"}, {label: name, value: name}])',
    ],
    [
      "whose slot starts with a computed value",
      'fn first() -> Text = "team"\nslot plan : Text = first()',
      `select(bind=plan, options=${PLANS})`,
    ],
    ["that shows a value of its own", PLAN, `select(value=plan, options=${PLANS})`],
  ])("%s", (_, defs, tile) => {
    expect(warned(withApp(`${defs}\ntile App = column(${tile})`))).toEqual([]);
  });
});

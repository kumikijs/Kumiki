import { describe, expect, it } from "vitest";
import { checkSource, soleMessageOf } from "./helpers/diagnostics.ts";
import { withRoot } from "./helpers/programs.ts";

const app = (defs: string): string =>
  `type D = {title: Text}
slot d : Option(D) = Some({title: "a"})
slot name : Text = "a"
${defs}
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

describe("a call in a bind target", () => {
  it.each([
    ["the parenthesised unwrap", "d.get().title", ".get()", '".get"'],
    ["a member call", "name.upper()", ".upper()", "no place"],
  ])("is E0602 at the call: %s", (_label, target, named, hint) => {
    const errs = checkSource(app(`tile App = column(input(bind=${target}))`));
    const e = errs.find((x) => x.code === "E0602");
    expect(e?.kind).toBe("unassignable-member");
    expect(e?.message).toContain(named);
    expect(e?.message).toContain(hint);
    // Line 4 is the tile; the call's receiver starts right after `bind=`.
    expect(e?.pos).toMatchObject({ line: 4, col: 30 });
  });

  it("is reported on a bind written in the {…} block", () => {
    const codes = checkSource(app("tile App = column(input() {bind: d.get().title})")).map(
      (e) => e.code,
    );
    expect(codes).toContain("E0602");
  });

  it("is reported on every bind control, not only input", () => {
    const codes = checkSource(app("tile App = column(textarea(bind=d.get().title))")).map(
      (e) => e.code,
    );
    expect(codes).toContain("E0602");
  });

  it("is reported on the call, and the paren-free unwrap step is not", () => {
    // The two spellings side by side: only the call is refused.
    expect(
      checkSource(app("tile App = column(input(bind=d.get().title))")).map((e) => e.code),
    ).toEqual(["E0602"]);
    expect(checkSource(app("tile App = column(input(bind=d.get.title))"))).toEqual([]);
  });
});

describe("a call step, quoted in a message", () => {
  const defs = 'slot name : Text = "a"';
  const messageOf = (code: string, child: string): string =>
    soleMessageOf(code, withRoot(child, defs));

  it.each([
    ["with no arguments", "name", ".upper()"],
    ["with arguments", "name", ".split(…)"],
  ])("is spelled alike by E0205, E0602 and E0230: %s", (_label, receiver, step) => {
    const target = `${receiver}${step.replace("…", '","')}`;
    expect(messageOf("E0205", `input(type="file", bind=${target})`)).toContain(
      `bind=${receiver}${step};`,
    );
    expect(messageOf("E0602", `input(bind=${target})`)).toContain(`through "${step}":`);
    expect(messageOf("E0230", `error(field=${target})`)).toContain(`through "${step}":`);
  });
});

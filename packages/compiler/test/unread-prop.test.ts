import { codegen, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { RECEIVER_MEMBERS, UNIVERSAL_MEMBERS } from "../src/stdlib-members.ts";
import { checkSource, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { LOADABLE } from "./helpers/module.ts";

/** `tile` as the root of an app, with a user tile `Card` and a reducer that runs `body`. */
const program = (tile: string, body = 'picked := "x"') => `slot picked : Text = ""
tile Card in=Text = box(text($1))
reducer pick on=ui.click(_) do= ${body}
tile Go = button(text="go")
tile Root = column(Go, ${tile})
app A caps=[] routes={"/" -> Root, "/404" -> Root} init=[]
`;
const reported = (tile: string, body?: string) =>
  pointedDiagnosticsOf(program(tile, body)).map(({ code, message, text }) => ({
    code,
    message,
    // The rest of the line is the same in every row.
    at: text.split(/[^\w-]/)[0],
  }));
const unread = (prop: string, tile: string, hint = "") => ({
  code: "W0222",
  message: `"${prop}" is no prop of ${tile}(), and no reducer reads $el.${prop}${hint} (see docs/spec/stdlib.md)`,
  at: prop,
});

describe("a prop of a builtin nothing reads", () => {
  it.each([
    ["a named argument", 'button(text="a", disable=true)', "disable", "button", "disabled"],
    ["a props block entry", 'button(text="a") {calss: "muted"}', "calss", "button", "class"],
    ["a style shorthand", 'text("a") {pad-xx: "md"}', "pad-xx", "text", "pad-x"],
    [
      "a prop beside a common one as near",
      'image(alt="a", src="/a", widht=4)',
      "widht",
      "image",
      "width",
    ],
    [
      "a call's prop spelt with _",
      'link("a", to="/", prefetch_args={})',
      "prefetch_args",
      "link",
      "prefetch-args",
    ],
    [
      "an ARIA attribute spelt with _",
      'button(text="a", aria_label="Close")',
      "aria_label",
      "button",
      "aria-label",
    ],
    ["a handler", 'button(text="a") {onClic: "pick"}', "onClic", "button", "onClick"],
  ])("is reported with the nearest name: %s", (_, tile, prop, kind, near) => {
    expect(reported(tile)).toEqual([unread(prop, kind, `; did you mean "${near}"?`)]);
  });

  it.each([
    ["modal", 'modal(text("a"), open=true) {hidden: {base: true}}'],
    ["drawer", 'drawer(text("a"), open=true, hidden=true)'],
    ["popover", 'popover(text("a"), open=true, hidden=true)'],
  ])("is reported with the one that hides a %s", (kind, tile) => {
    expect(reported(tile)).toEqual([
      {
        code: "W0222",
        message: `"hidden" is no prop of ${kind}(), which its "open" shows and hides (see docs/spec/style.md)`,
        at: "hidden",
      },
    ]);
    expect(reported(tile, "picked := $el.hidden.show")).toEqual([]);
  });

  it.each([
    ["one", 'row(text("a")) {cols: 2}', "cols", "row", "grid"],
    ["several", 'text("a") {label: "b"}', "label", "text", "check / radio / switch"],
    [
      "a control's without that state",
      "select(options=[]) {readonly: true}",
      "readonly",
      "select",
      "input / textarea / check / radio / slider / switch / editable",
    ],
  ])("is reported with the builtins that take it: %s", (_, tile, prop, kind, others) => {
    expect(reported(tile)).toEqual([unread(prop, kind, `; it is a prop of ${others}`)]);
  });

  it("is reported for a toast tile's duration, which only the effect has", () => {
    expect(reported('toast(text="a", duration=3)')).toEqual([unread("duration", "toast")]);
  });

  it("is reported with no hint where no name is near", () => {
    expect(reported('text("a") {todoId: "1"}')).toEqual([unread("todoId", "text")]);
  });

  it("is a warning", () => {
    const [found] = checkSource(program('text("a") {todoId: "1"}'));
    expect(found).toMatchObject({ kind: "unread-prop", severity: "warning" });
  });
});

describe("a prop something reads", () => {
  it.each([
    ["a sizing prop", 'button(text="a", max-w=200)'],
    ["a prop held with _ for -", 'box(text("a")) {max_w: 200, pad_x: "md"}'],
    ["a common prop", 'text("a") {class: "a", id: "b", test-id: "c", role: "note", key: 1}'],
    ["an ARIA attribute", 'text("a") {aria-live: "polite", aria: {hidden: true}}'],
    ["a data attribute", 'text("a") {data-ready: true}'],
    ["a state style", 'box(text("a")) {hover: {bg: "surface"}}'],
    ["a prop of its own", 'grid(text("a")) {cols: 2, rows: 1}'],
  ])("is not reported: %s", (_, tile) => {
    expect(reported(tile)).toEqual([]);
  });

  it.each([
    ["by name", "picked := $el.todoId"],
    ["by an index", 'picked := $el["todoId"]'],
    ["with the rest of $el", "let props = $el; picked := props.todoId"],
    ["by name off $event, which is the same element", "picked := $event.todoId"],
    ["by an index off $event", 'picked := $event["todoId"]'],
    ["with the rest of $event", "let props = $event; picked := props.todoId"],
  ])("is not reported where a reducer reads it %s", (_, body) => {
    expect(reported('button(text="a", onClick=pick) {todoId: "1"}', body)).toEqual([]);
  });

  it("is reported beside an $event that is no element", () => {
    const failed = `reducer failed on=app.error do= picked := $event.message
${program('text("a") {message: "1"}')}`;
    expect(pointedDiagnosticsOf(failed).map((d) => d.code)).toEqual(["W0222"]);
  });

  // The names `$el` is lowered to a call on, rather than to a read of the prop so named.
  const MEMBERS = [...new Set([...Object.values(RECEIVER_MEMBERS).flat(), ...UNIVERSAL_MEMBERS])];
  it.each(MEMBERS)("is reported beside $el.%s only where that reads one prop", (member) => {
    const src = program('text("a") {todoId: "1"}', `let read = $el.${member}; picked := "x"`);
    const { js } = codegen(parse(lex(src)), LOADABLE);
    const readsOneProp = js.includes(`["${member}"]`);
    const codes = pointedDiagnosticsOf(src).map((d) => d.code);
    expect(codes).toEqual(readsOneProp ? ["W0222"] : []);
  });

  it("is reported where the reducers read another, which it may misspell", () => {
    const [found, ...rest] = reported('text("a") {todoID: "1"}', "picked := $el.todoId");
    expect(rest).toEqual([]);
    expect(found).toEqual(unread("todoID", "text", `; did you mean "todoId"?`));
  });

  it("is not judged on a user tile, whose props land on what it renders or are data", () => {
    expect(reported('Card("a") {calss: "muted", note: "b"}')).toEqual([]);
  });
});

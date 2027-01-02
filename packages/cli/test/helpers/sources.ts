import { writeFileSync } from "node:fs";
import { seed } from "./files.ts";

// The sources the exit-code suites share. The suites are several files, so vitest runs them on
// workers of their own instead of one file's CLI runs one after another.

export const write = (name: string, source: string): string => seed(source, name);

/** Grants `pattern` to agent:a by writing `<file>.kumiki-locks.json` itself, so no CLI run. */
export function lockedByA(file: string, pattern = "slot.*"): string {
  const locks = `${file}.kumiki-locks.json`;
  const entries = [{ agent: "agent:a", patterns: [pattern] }];
  writeFileSync(locks, `${JSON.stringify({ entries }, null, 2)}\n`);
  return locks;
}

export const CLEAN = `slot count : Int = 0
tile App = column(heading("Count: " + count.show))
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** `cnt` is a typo for `count`: one E0103, and `fix` has a repair branch for it. */
export const FIXABLE: string = CLEAN.replace("count.show", "cnt.show");

/** A reducer bound to an event its target tile cannot fire — W0212, no errors. */
export const WARN_ONLY = `slot count : Int = 0
reducer bump on=ui.focus(Card) do= count := count + 1
tile Card = box(heading("Count: " + count.show))
tile App = column(Card)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

/** The warning above plus a repairable typo — the two must not interfere. */
export const WARN_AND_FIXABLE: string = WARN_ONLY.replace("count.show", "cnt.show");

/** A line that starts no definition, so that the one before it does not parse; and no `app`. */
export const UNPARSABLE = `slot count : Int = 0
= = =
`;

/** What is said of {@link UNPARSABLE}, at 2:1. */
export const UNPARSABLE_MESSAGE: string =
  "Expected a definition, which starts with `type`, `slot`, `effect`, `reducer`, `tile`, `fn`, " +
  "`app`, `theme`, `motion` or `test`, but got `=`";

/** What `check` and `build` print of {@link UNPARSABLE}. */
export const UNPARSABLE_REPORT: string = [
  `error E0000 parse-error at 2:1: ${UNPARSABLE_MESSAGE}`,
  "error E0003 missing-app at 1:1: Program has no app definition",
  "What a code means, and how to fix it: kumiki explain E0000",
  "",
].join("\n");

/** `telemetry.track` is no standard capability: a `kumiki.caps.json` has to register it. */
export const CUSTOM_CAP_SRC = `slot sent : Int = 0
effect track cap=telemetry.track in={name: Text} out=Result(Unit, Text)
reducer fire on=ui.click(B) do= emit track({name: "x"})
reducer untracked on=track.err($e) do= sent := 0
tile B = button(text="b")
tile App = column(B, text(sent.show))
app A caps=[telemetry.track] routes={"/" -> App, "/404" -> App} init=[]
`;

/** No `app`, so E0003 — a diagnostic `planFixes` has no repair branch for. */
export const UNFIXABLE = `slot count : Int = 0
tile App = column(heading("Count: " + count.show))
`;

export const WITH_TESTS = `slot count : Int = 0
reducer inc on=ui.click(IncBtn) do= count := count + 1
tile IncBtn = button(text="+1", onClick=inc)
tile App = column(heading("Count: " + count.show), IncBtn)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
test inc-works =
    reducer-test inc
        given  = {slots: {count: 0}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: 1}, effects: []}
`;

/** In `first-shows` the list is empty, so `First` panics as it renders. */
export const WITH_RENDER_PANIC = `slot count : Int = 0
slot items : List(Int) = []
reducer inc on=ui.click(IncBtn) do= count := count + 1
tile IncBtn = button(text="+1", onClick=inc)
tile First = heading("First: " + items[0].show)
tile App = column(heading("Count: " + count.show), IncBtn)
app Demo
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
test first-shows =
    tile-test First
        given  = {slots: {items: []}}
        expect = heading("First: 1")
test inc-works =
    reducer-test inc
        given  = {slots: {count: 0}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: 1}, effects: []}
`;

/** `[1][3]` indexes past the end of a one-item list, so `seed-panics`' body throws. */
export const WITH_THROWING_TEST: string = WITH_TESTS.replace(
  "test inc-works =",
  `test seed-panics =
    reducer-test inc
        given  = {slots: {count: [1][3]}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: 1}, effects: []}
test inc-works =`,
);

/** `[1][3]` indexes past the end of a one-item list, so `expect-panics`' expectation panics. */
export const WITH_PANICKING_EXPECT: string = WITH_TESTS.replace(
  "test inc-works =",
  `test expect-panics =
    reducer-test inc
        given  = {slots: {count: 0}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: [1][3]}, effects: []}
test inc-works =`,
);

/** A reducer-test whose `expect.effects` is `[entry]`, over a reducer that emits `persist(10)`. */
export const expectsPersist = (entry: string): string => `slot n : Int = 0
effect persist cap=storage.write in=Int out=Result(Unit, Text)
    map-request={key: "n", value: $1}
reducer go on=ui.click(Go) do=
    n := n + 1
    emit persist(n * 10)
tile Go  = button(text="go") {id: "go"}
tile App = column(Go, text(n.show))
app P
    caps   = [storage.write]
    routes = {"/" -> App, "/404" -> App}
    init   = []

test t =
    reducer-test go
        given  = {slots: {n: 0}, event: {type: ui.click, target: Go}}
        expect = {slots: {n: 1}, effects: [${entry}]}
`;

import { readFileSync } from "node:fs";
import { applyFixPlan, planFixesExplained } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { PLANNED_CODES } from "../src/fix/compile.ts";
import { errorDiagnosticsOf } from "./helpers/diagnostics.ts";
import { seed, storeOf } from "./helpers/files.ts";

/** What the cases below name: each layer's `count`, `bump`, `Home`, … spelled right. */
const BASE = `type Status = Idle | Busy
type User = {name: Text}
slot count : Int = 0
slot user : User = {name: "a"}
slot users : List(User) = []
slot status : Status = Idle
slot totals : Map(Text, Int) = {}
theme Dark = {colors: {bg: "#000"}}
motion fadeIn = {keyframes: {from: {opacity: 0}, to: {opacity: 1}}}
fn twice(x: Int) -> Int = x * 2
effect load cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/x"}
effect track cap=http.post in=Text out=Result(Unit, HttpError) map-request={url: "/x"}
reducer bump on=ui.click(Btn) do= count := count + 1
reducer tick on=timer(100ms, name=clock) do= count := count + 1
tile Btn = button(text="go")
tile Pane = text("pane")
tile Shell = column(route-outlet())
`;

const app = (clauses: string = ""): string => `app A
    caps   = [http.get, http.post, notification.show]
    routes = {"/" -> App, "/404" -> App}
    init   = []
${clauses}`;

/** The program with `more` beside \`BASE\`, whose root tile renders `Btn` unless \`more\` has one. */
const withBase = (more: string, clauses?: string): string =>
  `${BASE}${more}\n${more.includes("tile App") ? "" : "tile App = column(Btn)\n"}${more.includes("app A") ? "" : app(clauses)}`;

const inReducer = (body: string): string => withBase(`reducer go on=ui.click(Btn) do= ${body}`);
const inApp = (tile: string): string => withBase(`tile App = ${tile}`);
const inTest = (body: string): string => withBase(`test t =\n${body}`);

/**
 * Each code with a program for every place it is reported in. `«from|to»` marks what the repair
 * writes: the diagnostic stands at the first one, and the rest of the text stays as it is.
 */
const CASES: Record<string, string[]> = {
  E0102: [
    inApp('button(text="x", onClick=«bmp|bump»)'),
    inApp('button(text="bmp", onClick=«bmp|bump»)'),
    inApp('button(text="x") {onClick: «bmp|bump»}'),
    inApp('link("bmp", to="/", prefetch=«bmp|bump»)'),
    inApp('link("bmp", to="/", prefetch="«bmp|bump»")'),
    inTest(
      "    reducer-test «bmp|bump»\n        given  = {slots: {count: 0}}\n        expect = {}",
    ),
    inTest(
      "    property-test\n        for-all   = {n: Int}\n        given     = {slots: {count: n}}\n        invariant = run-reducer(«bmp|bump»).slots.count > n",
    ),
    withBase("", "    http   = {on-401: «bmp|bump»}\n"),
  ],
  E0103: [
    inReducer("count := «cont|count» + 1"),
    inReducer("«cont|count» := 1"),
    inReducer('«usr|user».name := user.name + "usr"'),
    inReducer('«usrs|users»[0].name := "x"'),
    withBase('reducer usr on=ui.click(Btn) do= «usr|user».name := «usr|user».name + "x"'),
    withBase("fn both(xs: List(Int)) -> List(Int) = xs.map(«twce|twice»)"),
    inTest(
      "    reducer-test bump\n        given  = {slots: {«cont|count»: 1}}\n        expect = {}",
    ),
    inTest(
      "    reducer-test bump\n        given  = {slots: {count: 0}}\n        expect = {slots: {count: <slots.«cont|count»>}}",
    ),
    inReducer('emit confirm({title: "bmp", onYes: «bmp|bump», onNo: tick})'),
  ],
  E0104: [
    inReducer("emit «laod|load»()"),
    withBase("reducer done on=«laod|load».ok(_) do= count := 1"),
    withBase("", "").replace("init   = []", "init   = [«laod|load»()]"),
    inTest(
      '    reducer-test bump\n        given  = {slots: {count: 0}, mocks: {load: ok(""), «trck|track»: ok(())}}\n        expect = {}',
    ),
    inTest(
      "    reducer-test bump\n        given  = {slots: {count: 0}}\n        expect = {effects: [«laod|load»()]}",
    ),
    inTest(
      '    episode-test\n        load   = "ep.jsonl"\n        mocks  = {«laod|load»: from-log}\n        expect = {}',
    ),
  ],
  E0105: [
    inApp("column(Btn, «Pan|Pane»)"),
    inApp("column(when(count == 0, «Pan|Pane»))"),
    withBase("tile Home\n    error-boundary = «Pan|Pane»\n    = Btn"),
    withBase('tile Home\n    sub-routes = {"/x" -> «Pan|Pane»}\n    = column(route-outlet())'),
    withBase("").replace('"/" -> App', '"/" -> «Ap|App»'),
    inTest('    tile-test «Pan|Pane»\n        given  = {slots: {}}\n        expect = text("pane")'),
  ],
  E0106: [inReducer("stop-timer(«clok|clock»)")],
  E0107: [
    inApp('text("fadeInn") {motion: "«fadeInn|fadeIn»"}'),
    inApp('text("fadeInn", motion="«fadeInn|fadeIn»")'),
  ],
  E0116: [
    inReducer("count := «twce|twice»(1)"),
    inReducer("let next = «Idel|Idle»\n    status := next"),
    withBase(
      'effect page cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/x", decode: «Decodr|Decoder».Text}',
    ),
  ],
  E0117: [
    withBase("slot u : «Usr|User» = user"),
    withBase("slot us : List(«Usr|User») = []"),
    withBase("fn name(u: «Usr|User») -> Text = u.name"),
  ],
  E0118: [withBase("", "    theme  = «Drk|Dark»\n")],
  E0119: [inReducer("user.name := «$route|route».path")],
  E0124: [],
  E0129: [inApp('heading(«text=|»"hi")'), inApp('link(to="/", «text="no", |»"hi")')],
  E0209: [
    inReducer("match status with | «Idel|Idle» -> count := 0 | Busy -> count := 1"),
    inApp('match status with | «Idel|Idle» -> text("Idel") | Busy -> text("b")'),
  ],
  E0211: [
    withBase("reducer Bttn on=ui.click(«Bttn|Btn») do= count := 1"),
    withBase("reducer go on=ui.click(«Bttn|Btn»#x) do= count := 1"),
    withBase("reducer go on=tile.mount(«Pan|Pane») do= count := 1"),
  ],
  E0216: [withBase("slot other : Status = «Idel|Idle»")],
  E0218: [withBase("tile App = column(for t in «totals|totals.keys» text(t))")],
  E0301: [
    withBase("reducer go on=ui.click(Btn) do= emit «load|load»()").replace(
      "caps   = [http.get, http.post, notification.show]",
      "caps   = [http.post, notification.show«|, http.get»]",
    ),
  ],
  E0714: [
    inTest(
      "    reducer-test bump\n        given  = {«slts|slots»: {count: 0}}\n        expect = {}",
    ),
  ],
};

const MARK = /«([^|»]*)\|([^»]*)»/g;

function readMarks(marked: string) {
  const first = marked.slice(0, marked.search(MARK));
  return {
    source: marked.replace(MARK, "$1"),
    repaired: marked.replace(MARK, "$2"),
    pos: { line: first.split("\n").length, col: first.length - first.lastIndexOf("\n") },
  };
}

describe("a diagnostic is at the name it quotes, and its repair writes there alone", () => {
  it("has a case for every code there is a repair of", () => {
    expect(Object.keys(CASES).sort()).toEqual([...PLANNED_CODES].sort());
  });

  it.each(
    Object.entries(CASES).flatMap(([code, programs]) =>
      programs.map((marked) => {
        const at = marked.split("\n").find((line) => line.includes("«")) ?? "";
        return [code, at.trim(), marked] as const;
      }),
    ),
  )("%s: %s", (code, _, marked) => {
    const { source, repaired, pos } = readMarks(marked);
    const errors = errorDiagnosticsOf(source);
    expect(errors[0]).toMatchObject({ code, pos });
    const { patches } = planFixesExplained(storeOf(source), errors);
    expect(patches.map((p) => p.code)).toContain(code);

    const file = seed(source);
    applyFixPlan(file, undefined);
    expect(readFileSync(file, "utf8")).toBe(repaired);
  });
});

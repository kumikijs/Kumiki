import { readFileSync } from "node:fs";
import { applyFixPlan, planFixesExplained } from "@kumikijs/cli";
import { describe, expect, it } from "vitest";
import { PLANNED_CODES } from "../src/fix/compile.ts";
import { errorDiagnosticsOf } from "./helpers/diagnostics.ts";
import { seed, storeOf } from "./helpers/files.ts";
import { readMarks } from "./helpers/marks.ts";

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
    inReducer("count := «cont|count»- 1"),
    inReducer("count := «cont|count»-(1)"),
    inReducer("let total = 1\n    count := «totl|total»"),
    withBase("tile App = column(for user in users text(«usr|user».name))"),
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
    inApp('button(text="laod", disabled=«laod|load».running)'),
    inReducer('if «trck|track».running("a") then () else emit track("a")'),
  ],
  E0104: [
    inReducer("emit «laod|load»()"),
    withBase("reducer done on=«laod|load».ok(_) do= count := 1"),
    withBase("", "").replace("init   = []", "init   = [«laod|load»()]"),
    withBase("", "").replace("init   = []", "init   = [«load|load()»]"),
    inTest(
      '    reducer-test bump\n        given  = {slots: {count: 0}, mocks: {load: ok(""), «trck|track»: ok(())}}\n        expect = {}',
    ),
    inTest(
      "    reducer-test bump\n        given  = {slots: {count: 0}}\n        expect = {effects: [«laod|load»()]}",
    ),
    inTest(
      "    reducer-test bump\n        given  = {slots: {count: 0}, running: [«laod|load»()]}\n        expect = {}",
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
    inApp("column(Btn, «colum|column»(Pane, Pane))"),
    inApp("«div|box»(Btn, Pane)"),
    inApp("column(«divder|divider()», Btn)"),
    inTest('    tile-test «Pan|Pane»\n        given  = {slots: {}}\n        expect = text("pane")'),
  ],
  E0106: [inReducer("stop-timer(«clok|clock»)")],
  E0107: [
    inApp('text("fadeInn") {motion: "«fadeInn|fadeIn»"}'),
    inApp('text("fadeInn", motion="«fadeInn|fadeIn»")'),
  ],
  E0108: [
    inApp("text(user.«nmae|name»)"),
    inApp("column(Btn, text(count.show), text(user.«nmae|name».upper))"),
    inApp('text(user["«nmae|name»"])'),
    inApp("text([1].«lenght|length».show)"),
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
  E0118: [
    withBase("", "    theme  = «Drk|Dark»\n"),
    withBase("slot drak : Int = 0\ntheme Dim = «Drak|Dark» {spacing: {md: 1}}"),
    withBase("theme Dark2 = «Dark3|Dark» {spacing: {md: 1}}"),
    withBase("theme Darks = «Drks|Dark» {spacing: {md: 1}}"),
  ],
  E0119: [inReducer("user.name := «$route|route».path")],
  E0124: [],
  E0129: [inApp('heading(«text=|»"hi")'), inApp('link(to="/", «text="no", |»"hi")')],
  // Closes off a match, and so writes before the arm it is at.
  E0208: [],
  E0209: [
    inReducer("match status with | «Idel|Idle» -> count := 0 | Busy -> count := 1"),
    inApp('match status with | «Idel|Idle» -> text("Idel") | Busy -> text("b")'),
    inReducer("match status with | «Idel|Idle»-> count := 0 | Busy -> count := 1"),
  ],
  E0211: [
    withBase("reducer Bttn on=ui.click(«Bttn|Btn») do= count := 1"),
    withBase("reducer go on=ui.click(«Bttn|Btn»#x) do= count := 1"),
    withBase("reducer go on=tile.mount(«Pan|Pane») do= count := 1"),
    `${withBase('tile Form = input(id="email")')}reducer go on=ui.input(«email|Form#email») do= ()`,
  ],
  E0251: [
    withBase('reducer go on=ui.key(Btn, "«Ctrl+S|ctrl+s»") do= count := 1'),
    withBase('reducer go on=ui.key(Btn, "a", "«shift+Entr|shift+Enter»") do= count := 1'),
  ],
  E0216: [withBase("slot other : Status = «Idel|Idle»")],
  E0218: [withBase("tile App = column(for t in «totals|totals.keys» text(t))")],
  E0301: [
    withBase("reducer go on=ui.click(Btn) do= emit «load|load»()").replace(
      "caps   = [http.get, http.post, notification.show]",
      "caps   = [http.post, notification.show«|, http.get»]",
    ),
  ],
  E0302: [
    withBase(
      "effect post cap=«http.pots|http.post» in=Text out=Result(Unit, HttpError) map-request={url: $1}",
    ),
    withBase("").replace("http.get, http.post, ", "http.get, «http.psot|http.post», "),
  ],
  E0714: [
    inTest(
      "    reducer-test bump\n        given  = {«slts|slots»: {count: 0}}\n        expect = {}",
    ),
  ],
  E0801: [
    inApp('text("upper".«toUpperCase|upper»())'),
    inApp('text("a".«startsWith|starts-with»("a").show)'),
    inApp("text([1, 2].map($1 + 1).«reduce|fold»(0, $1 + $2).show)"),
  ],
};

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
    expect(errors[0]?.code).toBe(code);
    // A member is reported at the value it is read of.
    expect(errors[0]?.namePos ?? errors[0]?.pos).toEqual(pos);
    const { patches } = planFixesExplained(storeOf(source), errors);
    expect(patches.map((p) => p.code)).toContain(code);

    const file = seed(source);
    applyFixPlan(file, undefined);
    expect(readFileSync(file, "utf8")).toBe(repaired);
  });
});

/** What `kumiki fix` leaves of `source`, and why it left what it did. */
function fixed(source: string): { text: string; skipped: string[] } {
  const file = seed(source);
  const { skipped } = applyFixPlan(file, undefined);
  return { text: readFileSync(file, "utf8"), skipped: skipped.map((s) => s.reason) };
}

describe("a name that is bound where the misspelt one is written", () => {
  it.each([
    ["is as close as a slot is", "let cound = 1\n    count := coun", "close-names-tied"],
    [
      "is the one an assignment is written to",
      "let total = 1\n    total := 2",
      "e0103-target-may-be-a-bound-name",
    ],
    [
      "is close to an assignment's target",
      "let total = 1\n    totl := 2",
      "e0103-target-may-be-a-bound-name",
    ],
  ])("leaves the name as written when it %s", (_, body, reason) => {
    const source = inReducer(body);
    expect(fixed(source)).toEqual({ text: source, skipped: [reason] });
  });
});

describe("a repair that shows the checker an error it could not read before", () => {
  const noted = (marked: string): string =>
    `${marked}\nslot flag : Bool = false\nreducer other on=ui.click(Pane) do= flag := «flg|flag»`;

  it.each([
    [
      "a capability the app lacks",
      withBase(noted('reducer go on=ui.click(Btn) do= emit tost("saved")')).replace(
        ", notification.show",
        "",
      ),
      "E0104",
    ],
    [
      "an argument of another type",
      withBase(noted("reducer go on=ui.click(Btn) do= emit trak(1)")),
      "E0104",
    ],
    [
      "an event that does not fit the reducer",
      withBase(
        noted(
          "test t =\n    reducer-test bmp\n        given  = {slots: {count: 0}, event: {type: ui.click, target: Pane}}\n        expect = {}",
        ),
      ),
      "E0102",
    ],
  ])("is left out for %s, and the rest is written", (_, marked, code) => {
    const { source, repaired } = readMarks(marked);
    const file = seed(source);
    const result = applyFixPlan(file, undefined);
    expect(readFileSync(file, "utf8")).toBe(repaired);
    expect(result.skipped.map((s) => [s.code, s.reason])).toEqual([
      [code, "repair-shows-an-error"],
    ]);
    expect(result.remaining.map((e) => e.code)).toEqual([code]);
  });
});

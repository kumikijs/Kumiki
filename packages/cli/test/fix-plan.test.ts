import { readFileSync } from "node:fs";
import { applyFixPlan, fixCmd, load, planFixes, planFixesExplained } from "@kumikijs/cli";
import { check, collectTimerNames, lex, parse, variantTagsOf } from "@kumikijs/compiler";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { APP_A, seed, storeOf } from "./helpers/files.ts";
import { tiedCounts } from "./helpers/tie.ts";

const APP_ONE_LINE = `app A caps=[] routes={"/" -> App, "/404" -> App} init=[]`;

// `request` as an effect's `map-request` and `value` bound by a `let`: positions
// no declared type judges, so a capitalised name there resolves as itself alone.
const unjudged = (request: string, value: string): string => `type Status = Idle | Busy
slot s : Status = Idle
fn idel(x: Int) -> Int = x
effect load cap=http.get in=Unit out=Result(Text, HttpError) map-request=${request}
reducer go on=ui.click(B) do= let next = ${value}
    s := next
    emit load()
tile B = button(text="b")
tile App = column(B, text(s.show))
${APP_A.replace("caps   = []", "caps   = [http.get]")}`;

function planOf(file: string) {
  const store = load(file);
  return planFixes(store, check(store.program));
}

const descriptionsOf = (file: string): string[] => planOf(file).map((p) => p.description);

/** Plan the source's diagnostics, each message passed through `reword` first. */
function planSource(source: string, reword: (message: string) => string = (m) => m) {
  const store = storeOf(source);
  const errors = check(store.program).map((e) => ({ ...e, message: reword(e.message) }));
  const { patches, skipped } = planFixesExplained(store, errors);
  return {
    messages: errors.map((e) => e.message),
    patches: patches.map((p) => p.description),
    skipped: skipped.map((s) => [s.code, s.reason]),
  };
}

/** `text` with `from`, which must occur in it exactly once, replaced by `to`. */
function replacedOnce(text: string, from: string, to: string): string {
  expect(text.split(from), `"${from}" occurs once`).toHaveLength(2);
  return text.replace(from, to);
}

/** A program whose tile `tile` declares `error-boundary = target`, and a `Fallback` tile. */
const boundaryOf = (tile: string, target: string): string => `tile Fallback = text("oops")
tile ${tile}
    error-boundary = ${target}
    = text("guarded")
tile App = column(${tile})
${APP_A}`;

/** Apply the first planned patch to the file's text; the result and its diagnostics. */
function applyFirst(file: string): { patched: string; errors: string[] } {
  const patch = defined(planOf(file)[0], "a planned patch");
  const patched = patch.apply(readFileSync(file, "utf8"));
  return { patched, errors: check(parse(lex(patched))).map((e) => e.code) };
}

describe("kumiki fix: auto-patch suggestions", () => {
  it.each([
    {
      repair: "appends the list accessor a `for` over a Map is missing (E0218)",
      source: `slot names : Map(Text, Text) = {}\ntile App = column(for k in names text(k))\n${APP_A}`,
      description: 'append ".keys" to "names" at 2:28',
      fixed: "for k in names.keys",
    },
    {
      repair: "appends the Set accessor, not a prefix of it (E0218)",
      source: `slot tags : Set(Text) = {}\ntile App = column(for t in tags text(t))\n${APP_A}`,
      description: 'append ".to-list" to "tags" at 2:28',
      fixed: "for t in tags.to-list",
    },
    {
      repair: "rewrites an out-of-scope $route to the slot that holds it (E0119)",
      source: `slot seen : Text = ""
reducer clicked on=ui.click(Btn) do= seen := $route.path
tile Btn = button(text="go")
tile App = column(Btn)
${APP_A}`,
      description: 'read the "route" slot instead of "$route" at 2:46',
      fixed: "seen := route.path",
    },
    {
      repair: "answers a misspelt type member on its own qualifier (E0116)",
      source: `slot a : Int = 0
slot t : Text = "1"
reducer r on=ui.click(B) do= a := Int.pasre(t).get-or(0)
tile B = button(text="b")
tile App = column(B, text(a.show), text(t))
${APP_A}`,
      description: 'replace "Int.pasre" with "Int.parse" at 3:35',
      fixed: "a := Int.parse(t).get-or(0)",
    },
    {
      // `Idel` is one edit from the fn `idel` and two from the tag `Idle`, but a
      // capitalised name is a constructor, so only a tag resolves it.
      repair: "repairs a tag no type declares from the tags, not the callees (E0116)",
      source: unjudged('{url: "/x", decode: Decoder.Text}', "Idel"),
      description: 'replace "Idel" with "Idle" at 5:42',
      fixed: "let next = Idle",
    },
    {
      repair: "repairs a qualifier that names nothing from the qualifiers (E0116)",
      source: unjudged('{url: "/x", decode: Decodr.Text}', "Idle"),
      description: 'replace "Decodr" with "Decoder" at 4:94',
      fixed: "decode: Decoder.Text",
    },
    {
      repair: "repairs a tag of a standard-library union from its definition (E0216)",
      source: `type Note = {id: Text, at: Int}
slot b : HttpBody(Note) = Jsn({id: "a", at: 1})
fn title(x: HttpBody(Note)) -> Text = match x with | Json(n) -> n.id | _ -> ""
tile App = column(text(title(b)))
${APP_A}`,
      description: 'replace "Jsn" with "Json" at 2:27',
      fixed: 'slot b : HttpBody(Note) = Json({id: "a", at: 1})',
    },
    {
      repair: "answers a misspelt `Time.now` with the qualified builtin (E0116)",
      source: `slot at : Time = Time.nwo\ntile App = column(text(at.format("yyyy")))\n${APP_A}`,
      description: 'replace "Time.nwo" with "Time.now" at 1:18',
      fixed: "slot at : Time = Time.now\n",
    },
  ])("$repair", ({ source, description, fixed }) => {
    const file = seed(source);
    expect(descriptionsOf(file)).toContain(description);
    const { patched, errors } = applyFirst(file);
    expect(patched).toContain(fixed);
    expect(errors).toEqual([]);
  });

  it("declines when the iterated expression is not a plain name (E0218)", () => {
    const store = storeOf(`slot names : Map(Text, Text) = {}
fn pick(m: Map(Text, Text)) -> Map(Text, Text) = m
tile App = column(for k in pick(names) text(k))
${APP_A}`);
    const { patches, skipped } = planFixesExplained(store, check(store.program));
    expect(patches.map((p) => p.code)).not.toContain("E0218");
    expect(skipped.find((sk) => sk.code === "E0218")?.reason).toBe("e0218-target-not-a-plain-name");
  });

  it("declines a target no accessor repairs, such as an Option (E0218)", () => {
    const store = storeOf(`slot loaded : Option(List(Text)) = Some(["a"])
tile App = column(for x in loaded text(x))
${APP_A}`);
    const { patches, skipped } = planFixesExplained(store, check(store.program));
    expect(patches.map((p) => p.code)).not.toContain("E0218");
    expect(skipped.filter((sk) => sk.code === "E0218").map((sk) => sk.reason)).toEqual([
      "e0218-no-accessor",
    ]);
  });

  it("leaves the $route of a reducer a link prefetches too, which the slot does not hold (E0119)", () => {
    const store = load(
      seed(`slot seen : Text = ""
reducer loadItem on=route.enter("/items/:id") do= seen := $route.params.get-or("id", "")
tile Again = button(text="again", onClick=loadItem)
tile Ahead = link("7", to="/items/7", prefetch=loadItem, prefetch-args={"id": "7"})
tile App = column(Again, Ahead, text(seen))
app A
    caps = []
    routes = {"/" -> App, "/items/:id" -> App}
    init = []
`),
    );
    const { patches, skipped } = planFixesExplained(store, check(store.program));
    expect(patches).toEqual([]);
    expect(skipped.map((sk) => sk.reason)).toEqual(["e0119-reducer-is-prefetched-too"]);
  });

  it("makes a text builtin's text= its positional content (E0129)", () => {
    const file = seed(`slot title : Text = "Hi"
tile App = column(heading(level=2, text=title), text("A", "B"))
${APP_A}`);
    const store = load(file);
    const { patches, skipped } = planFixesExplained(store, check(store.program));
    expect(patches.map((p) => p.description)).toEqual([
      "make the text= value the positional content at 2:36",
    ]);
    expect(skipped.map((sk) => sk.reason)).toEqual(["e0129-dropped-argument-has-no-single-repair"]);
    const patched = patches.reduce((t, p) => p.apply(t), readFileSync(file, "utf8"));
    expect(patched).toContain("heading(level=2, title)");
    expect(check(parse(lex(patched))).map((e) => e.code)).toEqual(["E0129"]);
  });

  it("leaves a positional argument on a builtin that renders none, and the text= beside it, as written (E0129)", () => {
    const source = `tile Header = text("header")
tile App = column(button(Header, text="Go"))
${APP_A}`;
    const file = seed(source);
    const store = load(file);
    const { patches, skipped } = planFixesExplained(store, check(store.program));
    expect(patches).toEqual([]);
    expect(skipped.map((sk) => sk.reason)).toEqual(["e0129-dropped-argument-has-no-single-repair"]);
    expect(applyFixPlan(file, undefined).applied).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(source);
  });

  it("leaves a block's text the builtin never reads as written, since it rewrites text= alone (E0129)", () => {
    const source = `slot title : Text = "Hi"
tile App = column(label("B") {text: "A"}, heading() {text: title})
${APP_A}`;
    const file = seed(source);
    const store = load(file);
    const { patches, skipped } = planFixesExplained(store, check(store.program));
    expect(patches).toEqual([]);
    expect(skipped.map((sk) => sk.reason)).toEqual([
      "e0129-block-entry-not-rewritten",
      "e0129-block-entry-not-rewritten",
    ]);
    expect(applyFixPlan(file, undefined).applied).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(source);
  });

  it("tells the E0129 shapes apart by the diagnostic's field, not its message", () => {
    const store = storeOf(`slot title : Text = "Hi"
tile App = column(heading(level=2, text=title), text("A", "B"), label(text="X", "Y"))
${APP_A}`);
    const errors = check(store.program);
    const plan = (es: typeof errors) => {
      const { patches, skipped } = planFixesExplained(store, es);
      return { patches: patches.map((p) => p.description), skipped: skipped.map((s) => s.reason) };
    };
    const real = plan(errors);
    expect(real.patches).toHaveLength(2);
    expect(real.skipped).toEqual(["e0129-dropped-argument-has-no-single-repair"]);
    expect(plan(errors.map((e) => ({ ...e, message: "reworded" })))).toEqual(real);
  });

  it.each([
    {
      repair: "removes a text= that a positional argument shadows (E0129)",
      source: `tile A = label(text="X", "Y")
tile B = link(to="/x", "Y", text=("X" + "Z"))
tile App = column(A(), B())
app P
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []
`,
      applied: 2,
      fixed: `tile A = label("Y")\ntile B = link(to="/x", "Y")\n`,
    },
    {
      repair: "removes the content bind= replaces on an editable (E0129)",
      source: `slot s : Text = "A"
fn mark(t: Text, by: Text) -> Text = t + by
tile A = editable(bind=s, "init")
tile B = editable(("a" + s).trim, bind=s)
tile C = editable(bind=s, text=mark("a", "b"), id="c")
tile D = editable(mark(s, "!")) {bind: s}
tile App = column(A, B, C, D)
${APP_A}`,
      applied: 4,
      fixed: `tile A = editable(bind=s)
tile B = editable(bind=s)
tile C = editable(bind=s, id="c")
tile D = editable() {bind: s}
`,
    },
    {
      repair: "keeps one comma after the last argument it leaves (E0129)",
      source: `tile A = label("Y", text="X",)
tile B = link(
  "Y",
  to="/x",
  text="X",
)
tile C = label(text="X", "Y",)
tile App = column(A, B, C)
${APP_A}`,
      applied: 3,
      fixed: `tile A = label("Y",)
tile B = link(
  "Y",
  to="/x",
)
tile C = label("Y",)
`,
    },
    {
      repair: "removes every argument bind= replaces in one call (E0129)",
      source: `slot s : Text = "A"
tile App = column(editable("a", "b", bind=s, text="c"))
${APP_A}`,
      applied: 3,
      fixed: "column(editable(bind=s))",
    },
    {
      repair: "lands both repairs when one line holds two, and the first shifts the second",
      source: `slot seen : Bool = false
reducer clicked on=ui.click(Btn) do= seen := $route.path == $route.pattern
tile Btn = button(text="go")
tile App = column(Btn)
${APP_A}`,
      applied: 2,
      fixed: "seen := route.path == route.pattern",
    },
    {
      repair: "lands a line-scanning repair beside a positioned one on the same line",
      source: `slot counter : Text = ""
slot seen : Text = ""
reducer clicked on=ui.click(Btn) do= seen := countr + $route.path + countr
tile Btn = button(text="go")
tile App = column(Btn)
${APP_A}`,
      applied: 3,
      fixed: "seen := counter + route.path + counter",
    },
    {
      repair: "repairs a diagnostic that does not point at the name it quotes (E0211)",
      source: `slot n : Int = 0
reducer inc on=ui.click(Buton) do= n := n + 1
tile Button = button(text="+")
tile App = column(Button, text(n.show))
${APP_A}`,
      applied: 1,
      fixed: "on=ui.click(Button)",
    },
  ])("$repair", ({ source, applied, fixed }) => {
    const file = seed(source);
    const result = applyFixPlan(file, undefined);
    expect(result.applied).toBe(applied);
    expect(result.remaining).toEqual([]);
    expect(readFileSync(file, "utf8")).toContain(fixed);
  });

  // `edited` differs from `source` only where the diagnostic points, on the same column.
  it.each([
    {
      now: "another argument stands where text= stood (E0129)",
      source: 'label("Y", text="X")',
      edited: 'label("Y", tone="X")',
    },
    {
      now: "the value stands under a name (E0129)",
      source: 'editable(bind=s, "init")',
      edited: 'editable(bind=s+ "init")',
    },
    {
      now: "the value stands inside another call (E0129)",
      source: 'editable(bind=s, "init")',
      edited: 'editable(join(s, "init"))',
    },
  ])("a patch leaves the text alone where $now", ({ source, edited }) => {
    const program = (tile: string) => `slot s : Text = "A"\ntile App = column(${tile})\n${APP_A}`;
    const store = storeOf(program(source));
    const patches = planFixes(store, check(store.program));
    expect(patches).toHaveLength(1);
    expect(patches[0]?.apply(program(source))).not.toBe(program(source));
    expect(patches[0]?.apply(program(edited))).toBe(program(edited));
  });

  it("leaves the file's line endings alone", () => {
    const source = [
      'slot counter : Text = ""',
      "reducer clicked on=ui.click(Btn) do= counter := $route.path",
      'tile Btn = button(text="go")',
      "tile App = column(Btn)",
      ...APP_A.split("\n"),
    ].join("\r\n");
    const file = seed(source);
    expect(applyFixPlan(file, undefined).applied).toBe(1);
    expect(readFileSync(file, "utf8")).toBe(source.replace("$route.path", "route.path"));
  });

  it("suggests did-you-mean for an undef slot, and --apply leaves it clean", () => {
    const file = seed(`type N = nominal Int where between(0, 999)
slot count : N = 0
reducer inc on=ui.click(IncBtn) do= conut := conut + 1
tile IncBtn = button(text="+")
tile App = column(heading("Count: " + count), IncBtn)
app Counter
    caps = []
    routes = {"/" -> App}
    init = []
`);
    const descs = descriptionsOf(file);
    expect(descs.some((d) => d.includes(`replace "conut" with "count"`))).toBe(true);
    fixCmd(file, true);
    expect(check(load(file).program)).toEqual([]);
  });

  it.each([
    {
      kind: "fn name for an undefined call",
      source: `slot n : Int = 0
fn double(x: Int) -> Int = x * 2
reducer inc on=ui.click(B) do= n := doubel(n)
tile B = button(text="+")
tile App = column(B, text(n.show))
${APP_ONE_LINE}
`,
      description: `replace "doubel" with "double" at 3:37`,
    },
    {
      kind: "type name for an undefined type",
      source: `type Filter = All | Done\nslot f : Filtre = All\ntile App = column(text("x"))\n${APP_ONE_LINE}\n`,
      description: `replace "Filtre" with "Filter" at 2:10`,
    },
    {
      kind: "variant tag for a constructor the union does not have",
      source: `type Status = Idle | Running\nslot s : Status = Runing\ntile App = column(text("x"))\n${APP_ONE_LINE}\n`,
      description: `replace "Runing" with "Running" at 2:19`,
    },
  ])("suggests a close $kind as the only patch, and --apply leaves the file clean", ({
    source,
    description,
  }) => {
    const file = seed(source);
    expect(descriptionsOf(file)).toEqual([description]);
    fixCmd(file, true);
    expect(check(load(file).program)).toEqual([]);
  });

  it("rewrites the reported column, not the line's first word-boundary match", () => {
    const file = seed(`slot n : Int = 0
fn re-laod(x: Int) -> Int = x + 1
fn load(x: Int) -> Int = x * 2
reducer go on=ui.click(B) do= n := re-laod(laod(n))
tile B = button(text="+")
tile App = column(B, text(n.show))
${APP_ONE_LINE}
`);
    fixCmd(file, true);
    const after = readFileSync(file, "utf8");
    expect(after).toContain("re-laod(load(n))");
    expect(after).toContain("fn re-laod(x: Int)");
    expect(check(load(file).program)).toEqual([]);
  });
});

describe("planFixes: name suggestions", () => {
  it.each([
    {
      from: "prefers-drak",
      to: "prefers-dark",
      where: "a builtin, not only a declared fn",
      source: `slot t : Text = "Light"
reducer initTheme on=app.start do= t := if prefers-drak() then "Dark" else "Light"
tile App = column(text(t))
${APP_ONE_LINE}
`,
    },
    {
      from: "HttpErrro",
      to: "HttpError",
      where: "a standard-library type, not only a declared one",
      source: `slot e : Option(HttpErrro) = None\ntile App = column(text("x"))\n${APP_ONE_LINE}\n`,
    },
    {
      from: "fadeInn",
      to: "fadeIn",
      where: "a motion name (E0107)",
      source: `motion fadeIn = {keyframes: {from: {opacity: 0}, to: {opacity: 1}}}
tile App = heading("hi") {motion: "fadeInn"}
${APP_A}`,
    },
    {
      from: "Pannel",
      to: "Panel",
      where: "a tile in a lifecycle event (E0211)",
      source: `slot mounts : Int = 0
tile Panel = card(text("p"))
reducer onPanel on=tile.mount(Pannel) do= mounts := mounts + 1
tile App = column(Panel)
${APP_A}`,
    },
    {
      from: "IncBtnn",
      to: "IncBtn",
      where: "a tile in a ui.click selector (E0211)",
      source: `slot count : Int = 0
tile IncBtn = button(text="+")
reducer inc on=ui.click(IncBtnn) do= count := count + 1
tile App = column(IncBtn)
${APP_A}`,
    },
    {
      from: "resum",
      to: "resume",
      where: "a confirm's onYes, whose name a definition is close to (E0103)",
      source: `slot n : Int = 0
reducer resume on=ui.click(App) do= n := 1
reducer onYep  on=ui.click(App) do= n := 2
tile resumed = text(n.show)
tile App = column(resumed)
${APP_A.replace("caps   = []", "caps   = [notification.show]").replace("init   = []", 'init   = [confirm({title: "t", onYes: resum, onNo: resume})]')}`,
    },
    {
      from: "navigat",
      to: "navigate",
      where: "a standard effect (E0104)",
      source: `slot n : Int = 0
tile Btn = button(text="go", onClick=go)
reducer go on=ui.click(Btn) do= emit navigat({path: "/x", params: {}})
tile App = column(Btn)
${APP_A.replace("caps   = []", "caps   = [nav.push]")}`,
    },
    {
      from: "laod",
      to: "load",
      where: "an effect in an on=<effect>.ok selector",
      source: `slot n : Int = 0
effect load cap=http.get in=Unit out=Result(Text, HttpError)
reducer got on=laod.ok($v, _) do= n := 1
tile App = column(text("hi"))
${APP_A.replace("caps   = []", "caps   = [http.get]")}`,
    },
    {
      from: "presist",
      to: "persist",
      where: "an effect in a test's given.event.type",
      source: `slot n : Int = 0
effect persist cap=storage.write in=Int out=Result(Unit, Text) map-request={key: "n", value: $1}
reducer saved on=persist.ok(_, _) do= n := 1
tile App = column(text("hi"))
${APP_A.replace("caps   = []", "caps   = [storage.write]")}
test saved-sets-n =
    reducer-test saved
        given  = {slots: {n: 0}, event: {type: presist.ok}}
        expect = {slots: {n: 1}, effects: []}
`,
    },
    {
      from: "Audti",
      to: "Audit",
      where: "a capitalised effect called from app.init (E0104)",
      source: `slot n : Int = 0
effect Audit cap=http.get in=Int out=Result(Text, HttpError)
tile App = column(text("hi"))
${APP_A.replace("caps   = []", "caps   = [http.get]").replace("init   = []", "init   = [Audti(1)]")}`,
    },
    {
      from: "onUnath",
      to: "onUnauth",
      where: "a reducer named by an app.http handler",
      source: `slot n : Int = 0
reducer onUnauth on=app.start do= n := 1
tile App = column(text("hi"))
${APP_A.replace("caps   = []", "caps   = [http.get]")}    http   = {base-url: "/api", on-401: onUnath}
`,
    },
    {
      from: "themeNam",
      to: "themeName",
      where: "a slot for app.theme, not only a theme name (E0118)",
      source: `slot themeName : Text = "Light"
theme Light = {colors: {bg: "#fff"}}
tile App = heading("hi")
${APP_A}    theme  = themeNam
`,
    },
    {
      from: "Ligth",
      to: "Light",
      where: "a theme for app.theme (E0118)",
      source: `theme Light = {colors: {bg: "#fff"}}
tile App = heading("hi")
${APP_A}    theme  = Ligth
`,
    },
    {
      from: "coutdown",
      to: "countdown",
      where: "a timer (E0106)",
      source: `slot remaining : Int = 5
reducer tick on=timer(100ms, name=countdown) do= remaining := remaining - 1
reducer stop on=ui.click(StopBtn) do= stop-timer(coutdown)
tile StopBtn = button(text="Stop", onClick=stop)
tile App = column(heading("hi"), StopBtn)
${APP_A}`,
    },
    {
      from: "Non",
      to: "None",
      where: "a variant tag of a built-in Option scrutinee (E0209)",
      source: `fn describe(o: Option(Int)) -> Text = match o with
  | Some(_) -> "some"
  | Non    -> "none"
slot x : Int = 0
tile App = column(text(x.show))
${APP_A}`,
    },
  ])("suggests $to for $from: $where", ({ from, to, source }) => {
    expect(
      descriptionsOf(seed(source)).some((d) => d.includes(`replace "${from}" with "${to}"`)),
    ).toBe(true);
  });

  it("suggests a close tile name for a misspelt tile in a when arm (E0105)", () => {
    const file = seed(`slot open : Bool = true
tile Header = text("h")
tile App = column(when(open, Hedaer))
${APP_A}`);
    expect(check(load(file).program).map((e) => e.code)).toEqual(["E0105"]);
    expect(descriptionsOf(file)).toEqual([`replace "Hedaer" with "Header" at 3:30`]);
    expect(applyFirst(file).errors).toEqual([]);
  });

  it("proposes no tile for a slot in a when arm whose name is close to one", () => {
    // The arm is E0128, which has no repair: renaming `item` to the tile `Item` renders something else.
    const file = seed(`slot open : Bool = true
slot item : Text = "x"
tile Item = text("i")
tile App = column(when(open, item))
${APP_A}`);
    expect(check(load(file).program).map((e) => e.code)).toEqual(["E0128"]);
    expect(descriptionsOf(file)).toEqual([]);
  });

  it.each([
    ["a for", 'tile Item = text("i")', `column(for item in xs text("a"), item)`],
    [
      "a sibling match arm",
      'tile V = text("v")',
      "match pick with | Some(v) -> Header | None -> v",
    ],
  ])("proposes no tile for a name read after %s ended (E0103)", (_, tile, body) => {
    // The name is a value whose scope is over: a tile of a close name renders something else.
    const file = seed(`slot xs : List(Int) = [1, 2]
slot pick : Option(Int) = None
tile Header = text("h")
${tile}
tile App = ${body}
${APP_A}`);
    expect(check(load(file).program).map((e) => [e.code, e.endedScope !== undefined])).toEqual([
      ["E0103", true],
    ]);
    expect(descriptionsOf(file)).toEqual([]);
  });

  it.each([
    ["a container", `column(text("a"), totl, Hedaer)`],
    ["an arm", "column(when(c, totl), Hedaer)"],
  ])("proposes only tiles for E0105, so the misspelt tile beside a name near a slot in %s is repaired", (_, body) => {
    const file = seed(`slot c : Bool = true
slot total : Int = 1
tile Header = text("h")
tile App = ${body}
${APP_A}`);
    expect(check(load(file).program).map((e) => e.code)).toEqual(["E0105", "E0105"]);
    const plan = descriptionsOf(file);
    expect(plan.filter((d) => d.includes('"totl"'))).toEqual([]);
    expect(plan).toEqual([expect.stringContaining('replace "Hedaer" with "Header"')]);
    expect(applyFixPlan(file, undefined).applied).toBe(1);
    expect(readFileSync(file, "utf8")).toContain(`tile App = ${body.replace("Hedaer", "Header")}`);
  });

  it.each([
    // A builtin's bare name in a container is E0128: `column(link)` renders nothing.
    [
      "a reducer in a container, near a builtin's name",
      "reducer inc on=ui.click(Header) do= n := n + 1",
      "column(inc, Hedaer)",
      ["E0105", "no-close-name-suggestion"],
    ],
    // A variant is a value, so a tile of a close name renders something else.
    [
      "a variant in an arm, near a tile's name",
      'tile Home = text("o")',
      "column(when(c, Some(1)), Hedaer)",
      ["E0128", "no-repair-branch"],
    ],
    [
      "a variant as a tile-test's target, near a tile's name",
      'tile Nome = text("o")\ntest t = tile-test None given={slots:{}} expect=text("o")',
      "column(Hedaer)",
      ["E0105", "e0105-variant-tag-is-a-value"],
    ],
    [
      "a variant as a test event's target, near a tile's name",
      'tile Nome = text("o")\nreducer go on=ui.click(Header) do= n := n + 1\n' +
        "test t = reducer-test go given={slots:{n: 0}, event: {type: ui.click, target: None}} expect={slots:{n: 1}}",
      "column(Hedaer)",
      ["E0105", "e0105-variant-tag-is-a-value"],
    ],
  ])("proposes no repair for %s, so the misspelt tile beside it is repaired", (_, def, body, skip) => {
    const file = seed(`slot c : Bool = true
slot n : Int = 0
${def}
tile Header = button(text="h")
tile App = ${body}
${APP_A}`);
    const store = load(file);
    const { patches, skipped } = planFixesExplained(store, check(store.program));
    expect(patches.map((p) => p.description)).toEqual([
      expect.stringContaining('replace "Hedaer" with "Header"'),
    ]);
    expect(skipped.map((s) => [s.code, s.reason])).toEqual([skip]);
    expect(applyFixPlan(file, undefined).applied).toBe(1);
    expect(readFileSync(file, "utf8")).toContain(`tile App = ${body.replace("Hedaer", "Header")}`);
  });

  // Each target sits on a line below the one its definition starts on, and every message but a
  // tile-test's quotes another name before it.
  it.each([
    {
      where: "an error-boundary",
      from: "Fallbak",
      to: "Fallback",
      source: boundaryOf("Guarded", "Fallbak"),
    },
    {
      where: "an error-boundary of a tile named like a variant tag",
      from: "Fallbak",
      to: "Fallback",
      source: `type Phase = Loading | Done\nslot phase : Phase = Done\n${boundaryOf("Loading", "Fallbak")}`,
    },
    {
      where: "a sub-route",
      from: "Biling",
      to: "Billing",
      source: `tile Home = text("home")
tile Billing = text("billing")
tile Settings
    sub-routes = {
        "/settings/billing" -> Biling
    }
    = column(route-outlet())
app A
    caps   = []
    routes = {"/" -> Home, "/settings/*" -> Settings, "/404" -> Home}
    init   = []
`,
    },
    {
      where: "a route",
      from: "Abuot",
      to: "About",
      source: `tile Home = text("home")
tile About = text("about")
app A
    caps   = []
    routes = {
        "/"      -> Home,
        "/about" -> Abuot,
        "/404"   -> Home
    }
    init   = []
`,
    },
    {
      where: "a tile-test",
      from: "Haeder",
      to: "Header",
      source: `tile Header = text("h")
tile App = column(Header)
${APP_A}
test header-shows =
    tile-test Haeder
        given  = {slots: {}}
        expect = text("h")
`,
    },
    {
      where: "a tile-test that names a built-in tile, beside a tile of a close name",
      from: "text",
      to: "Text",
      source: `tile Text = text("t")
tile App = column(Text)
${APP_A}
test text-shows =
    tile-test text
        given  = {slots: {}}
        expect = text("t")
`,
    },
  ])("repairs the misspelt target of $where (E0105)", ({ from, to, source }) => {
    const file = seed(source);
    expect(check(load(file).program).map((e) => e.code)).toEqual(["E0105"]);
    expect(descriptionsOf(file)).toEqual([
      expect.stringContaining(`replace "${from}" with "${to}"`),
    ]);
    expect(applyFixPlan(file, undefined).applied).toBe(1);
    expect(check(load(file).program)).toEqual([]);
  });

  it("repairs every misspelt target of a program in one pass (E0105)", () => {
    const repaired = readFileSync(regression("misspelt-tile-targets"), "utf8");
    const misspellings = [
      ["-> About,", "-> Abuot,"],
      ["-> Billing,", "-> Biling,"],
      ["error-boundary = Fallback", "error-boundary = Fallbak"],
      ["tile-test Header", "tile-test Haeder"],
    ] as const;
    const file = seed(
      misspellings.reduce((text, [from, to]) => replacedOnce(text, from, to), repaired),
    );
    expect(check(load(file).program).map((e) => e.code)).toEqual(misspellings.map(() => "E0105"));
    expect(applyFixPlan(file, undefined).applied).toBe(4);
    expect(readFileSync(file, "utf8")).toBe(repaired);
  });

  // Each program has a tile one edit from its tag, so a planner that read the tag as a misspelt
  // tile would propose that tile.
  it.each([
    [
      "a route that names a variant tag",
      `tile Main = text("main")
tile Sone = text("sone")
app A
    caps   = []
    routes = {"/" -> Main, "/x" -> Some, "/404" -> Main}
    init   = []
`,
      "e0105-variant-tag-is-a-value",
    ],
    [
      "a sub-route that names a variant tag",
      `tile Main = text("main")
tile Nome = text("nome")
tile Settings
    sub-routes = {
        "/settings/none" -> None
    }
    = column(route-outlet())
app A
    caps   = []
    routes = {"/" -> Main, "/settings/*" -> Settings, "/404" -> Main}
    init   = []
`,
      "e0105-variant-tag-is-a-value",
    ],
    [
      "a tile-test that names a built-in tile, with no tile of a close name",
      `tile Header = text("h")
tile App = column(Header)
${APP_A}
test text-shows =
    tile-test text
        given  = {slots: {}}
        expect = text("h")
`,
      "no-close-name-suggestion",
    ],
  ])("proposes no repair for the target of %s (E0105)", (_, source, reason) => {
    const store = load(seed(source));
    const errors = check(store.program);
    expect(errors.map((e) => e.code)).toEqual(["E0105"]);
    const { patches, skipped } = planFixesExplained(store, errors);
    expect(patches).toEqual([]);
    expect(skipped.map((s) => [s.code, s.reason])).toEqual([["E0105", reason]]);
  });

  it.each([
    ["no tile close to it", "Zzzzzzzz", "no-close-name-suggestion"],
    ["a variant tag", "None", "e0105-variant-tag-is-a-value"],
  ])("proposes no repair for an error-boundary that names %s", (_, target, reason) => {
    const store = load(seed(boundaryOf("Guarded", target)));
    const { patches, skipped } = planFixesExplained(store, check(store.program));
    expect(patches).toEqual([]);
    expect(skipped.map((s) => [s.code, s.reason])).toEqual([["E0105", reason]]);
  });

  it("suggests a close variant tag for E0209 on a user union, not a tile of a similar name", () => {
    const file = seed(`type Light = Red | Green
fn label(l: Light) -> Text = match l with
  | Red -> "STOP"
  | Grn -> "GO"
slot x : Int = 0
tile Grn0 = text("hi")
tile App = column(text(x.show), Grn0)
${APP_A}`);
    const e0209 = planOf(file).filter((p) => p.code === "E0209");
    expect(e0209).toHaveLength(1);
    expect(e0209[0]?.description).toContain(`replace "Grn" with "Green"`);
    expect(e0209[0]?.description).not.toContain("Grn0");
  });

  it("proposes the standard library's tag under a reserved name, not the program's own union's, which the checker never reads", () => {
    const file = seed(`type FormValue = Txt(Text) | Num(Float)
slot v : FormValue = Txtt("a")
tile App = column(text("x"))
${APP_A}`);
    expect(descriptionsOf(file).filter((d) => d.includes('"Txtt"'))).toEqual([
      'replace "Txtt" with "TextV" at 2:22',
    ]);
  });

  it("E0106 does not fall back to unrelated top-level names (scoped candidate set)", () => {
    const store = storeOf(`slot note  : Int = 0
slot count : Int = 0
reducer step on=timer(100ms, name=tick) do= count := count + 1
reducer stop on=ui.click(StopBtn) do= stop-timer(nope)
tile StopBtn = button(text="Stop", onClick=stop)
tile App = column(heading("hi"), StopBtn)
${APP_A}`);
    expect(collectTimerNames(store.program)).toEqual(new Set(["tick"]));
    const errors = check(store.program);
    expect(errors.some((e) => e.code === "E0106")).toBe(true);
    const patches = planFixes(store, errors);
    expect(patches.some((p) => p.code === "E0106")).toBe(false);
    expect(patches.some((p) => /"note"|"count"/.test(p.description))).toBe(false);
  });

  it("E0209 does not fall back to unrelated top-level names (scoped candidate set)", () => {
    const store = storeOf(`type Direction = North | South
fn describe(d: Direction) -> Text = match d with
  | North -> "n"
  | South -> "s"
  | Qqq   -> "?"
slot x : Int = 0
tile Qqq0 = text("hi")
tile App = column(text(x.show), Qqq0)
${APP_A}`);
    expect(variantTagsOf("Direction", store.program)).toEqual(["North", "South"]);
    const errors = check(store.program);
    expect(errors.some((e) => e.code === "E0209")).toBe(true);
    const patches = planFixes(store, errors);
    expect(patches.some((p) => p.code === "E0209")).toBe(false);
    expect(patches.some((p) => p.description.includes("Qqq0"))).toBe(false);
  });
});

describe("planFixesExplained: skip-reason classification", () => {
  const synth = (code: string, message: string, kind = "type-error") => ({
    code,
    kind,
    message,
    pos: { line: 1, col: 1 },
  });
  const LONE_TILE = 'tile A = heading("hi")\n';
  const withApp = (caps: string) => `tile App = heading("hi")\n${APP_A.replace("[]", caps)}`;

  it.each([
    ["quoted-name-extract-failed", LONE_TILE, "E0102", "reducer name is undefined"],
    [
      "no-close-name-suggestion",
      LONE_TILE,
      "E0102",
      'reducer refers to undefined name "ZZZZZZZZZZ"',
    ],
    ["no-close-name-suggestion", LONE_TILE, "E0102", 'reducer refers to undefined name "A"'],
    ["e0106-quoted-name-extract-failed", LONE_TILE, "E0106", "stop-timer bad"],
    [
      "e0106-empty-timer-namespace",
      LONE_TILE,
      "E0106",
      'stop-timer refers to undefined timer name "x"',
    ],
    [
      "e0106-no-close-timer",
      'slot count : Int = 0\nreducer step on=timer(100ms, name=tick) do= count := count + 1\ntile App = heading("hi")\n',
      "E0106",
      'stop-timer refers to undefined timer name "ZZZZZZZZZZ"',
    ],
    ["e0209-quoted-name-extract-failed", LONE_TILE, "E0209", 'Variant "X" is bad'],
    [
      "e0209-unresolved-variant-type",
      LONE_TILE,
      "E0209",
      'Variant "X" is not a member of scrutinee type "NoSuchType"',
    ],
    [
      "e0209-no-close-tag",
      'type Light = Red | Green\nslot x : Int = 0\ntile App = heading("hi")\n',
      "E0209",
      'Variant "ZZZZZZZZZZ" is not a member of scrutinee type "Light"',
    ],
    ["e0116-quoted-name-extract-failed", LONE_TILE, "E0116", "call to something undefined"],
    [
      "e0116-no-close-callee",
      'fn double(x: Int) -> Int = x * 2\ntile App = heading("hi")\n',
      "E0116",
      'Call to undefined function "ZZZZZZZZZZ"',
    ],
    [
      "e0116-no-close-callee",
      'slot doubel-value : Int = 0\ntile App = heading("hi")\n',
      "E0116",
      'Call to undefined function "doubel-value"',
    ],
    [
      "e0116-no-close-variant",
      LONE_TILE,
      "E0116",
      'Reference to undefined variant "ZZZZZZZZZZ"',
      "undef-variant",
    ],
    [
      "e0116-no-close-qualifier",
      LONE_TILE,
      "E0116",
      'Reference to undefined qualifier "ZZZZZZZZZZ" in "ZZZZZZZZZZ.show"',
      "undef-qualifier",
    ],
    [
      "e0116-no-close-callee",
      'slot at : Time = nwo()\ntile App = heading("hi")\n',
      "E0116",
      'Call to undefined function "nwo"',
    ],
    [
      "e0117-no-close-type",
      'type Filter = All | Done\ntile App = heading("hi")\n',
      "E0117",
      'Reference to undefined type "ZZZZZZZZZZ"',
    ],
    [
      "e0117-no-close-type",
      'slot Filtar : Int = 0\ntile App = heading("hi")\n',
      "E0117",
      'Reference to undefined type "Filtar"',
    ],
    [
      "e0124-type-arguments-unknown",
      'slot l : List(Int) = List.fresh()\ntile App = heading("hi")\n',
      "E0124",
      'Type "List" takes 1 type argument, so it is not a type on its own — "List.fresh" needs one that takes none',
    ],
    ["e0216-quoted-name-extract-failed", LONE_TILE, "E0216", 'Variant "Zork" is unknown'],
    [
      "e0216-unresolved-variant-type",
      'type N = Int\ntile App = heading("hi")\n',
      "E0216",
      'Variant "Zork" is not a member of type "N"',
    ],
    [
      "e0216-no-close-tag",
      'type S = Idle | Busy\ntile App = heading("hi")\n',
      "E0216",
      'Variant "ZZZZZZZZZZ" is not a member of type "S"',
    ],
    ["e0301-quoted-name-extract-failed", withApp("[]"), "E0301", "capability not declared"],
    [
      "e0301-no-app-def",
      LONE_TILE,
      "E0301",
      'Effect "e" requires capability "log.write" which is not declared',
    ],
    [
      "e0301-cap-already-present-or-no-caps-field",
      withApp("[log.write]"),
      "E0301",
      'Effect "e" requires capability "log.write" which is not declared',
    ],
    ["no-repair-branch", LONE_TILE, "E0999", "some future diagnostic"],
  ])("%s: %s / %s %s", (reason, source, code, message, kind?: string) => {
    const { patches, skipped } = planFixesExplained(storeOf(source), [synth(code, message, kind)]);
    expect(patches).toEqual([]);
    expect(skipped).toEqual([expect.objectContaining({ code, reason })]);
  });

  it("self-match does not eclipse a close alternative candidate", () => {
    const { patches } = planFixesExplained(
      storeOf("reducer go on=app.start do= ()\nreducer goo on=app.start do= ()\n"),
      [{ ...synth("E0102", 'Reference to undefined reducer "go"'), pos: { line: 1, col: 9 } }],
    );
    expect(patches).toHaveLength(1);
    expect(patches[0]?.description).toContain('replace "go" with "goo"');
  });

  describe("close-names-tied: two names equally close, so nothing is written", () => {
    // `defs(a, b)` declares `a` first; the quoted name is one edit from each.
    const TIES: {
      code: string;
      defs: (a: string, b: string) => string[];
      message: string;
      tied: [string, string];
    }[] = [
      {
        code: "E0102",
        defs: (a, b) => [
          `reducer ${a} on=app.start do= n := 1`,
          `reducer ${b} on=app.start do= n := 2`,
        ],
        message: 'Reference to undefined reducer "count"',
        tied: ["countA", "countB"],
      },
      {
        code: "E0103",
        defs: (a, b) => [`slot ${a} : Int = 0`, `slot ${b} : Int = 0`],
        message: 'Reference to undefined name "count"',
        tied: ["countA", "countB"],
      },
      {
        code: "E0107",
        defs: (a, b) => [
          `motion ${a} = {keyframes: {from: {opacity: 0}, to: {opacity: 1}}}`,
          `motion ${b} = {keyframes: {from: {opacity: 1}, to: {opacity: 0}}}`,
        ],
        message: 'Reference to undefined motion "fade"',
        tied: ["fadeA", "fadeB"],
      },
      {
        code: "E0106",
        defs: (a, b) => [
          `reducer a on=timer(100ms, name=${a}) do= n := n + 1`,
          `reducer b on=timer(100ms, name=${b}) do= n := n + 1`,
        ],
        message: 'stop-timer refers to undefined timer name "tick"',
        tied: ["tickA", "tickB"],
      },
      {
        code: "E0116",
        defs: (a, b) => [`fn ${a}(x: Int) -> Int = x`, `fn ${b}(x: Int) -> Int = x`],
        message: 'Call to undefined function "score"',
        tied: ["scoreA", "scoreB"],
      },
      {
        code: "E0104",
        defs: (a, b) => [
          `effect ${a} cap=log.write in=Text out=Unit`,
          `effect ${b} cap=log.write in=Text out=Unit`,
        ],
        message: 'Reference to undefined effect "save"',
        tied: ["saveA", "saveB"],
      },
      {
        code: "E0118",
        defs: (a, b) => [`slot ${a} : Text = "a"`, `slot ${b} : Text = "b"`],
        message: 'Reference to undefined theme "mode"',
        tied: ["modeA", "modeB"],
      },
      {
        code: "E0216",
        defs: (a, b) => [`type S = ${a} | ${b}`],
        message: 'Variant "Idle" is not a member of type "S"',
        tied: ["IdleA", "IdleB"],
      },
      {
        code: "E0209",
        defs: (a, b) => [`type S = ${a} | ${b}`],
        message: 'Variant "Idle" is not a member of scrutinee type "S"',
        tied: ["IdleA", "IdleB"],
      },
    ];

    // Each branch is asked with its two tied definitions in both orders: a branch that keeps the
    // first name it meets passes one order and fails the other.
    it.each(
      TIES.flatMap((t) => [
        { ...t, first: t.tied[0], second: t.tied[1] },
        { ...t, first: t.tied[1], second: t.tied[0] },
      ]),
    )("$code, with $first declared first", ({ code, defs, message, tied, first, second }) => {
      const store = storeOf(["slot n : Int = 0", ...defs(first, second), ""].join("\n"));
      const diagnostic = synth(code, message);
      const { patches, skipped } = planFixesExplained(store, [diagnostic]);
      expect(patches).toEqual([]);
      expect(skipped).toEqual([
        { code, reason: "close-names-tied", message, diagnostic, candidates: tied },
      ]);
    });

    // These are written by what the diagnostic suggests, so the program is checked for it.
    it.each([
      ["E0105", "Pane", (n: string) => `tile ${n} = heading("a")`, 'column(text("a"), Pane)'],
      ["E0105", "Pane", (n: string) => `tile ${n} = heading("a")`, "column(Pane())"],
      [
        "E0211",
        "Pane",
        (n: string) => `tile ${n} = heading("a")`,
        'text("a")\nreducer go on=ui.click(Pane) do= ()',
      ],
      ["E0117", "Shape", (n: string) => `type ${n} = Int`, 'text("a")\nslot s : Shape = 1'],
      ["E0108", "nam", (n: string) => `type T${n} = {namA: Text, namB: Text}`, "text(user.nam)"],
      ["E0801", "toInt", () => "", "text(user.namA.toNumber().show)"],
    ])("%s: a tie in what it suggests for %s", (code, name, declare, app) => {
      const own = (order: string[]) =>
        `slot user : {namA: Text, namB: Text} = {namA: "", namB: ""}\n${order.map(declare).join("\n")}\ntile App = ${app}\n${APP_A}`;
      const names = code === "E0801" ? ["parse-float", "parse-int"] : [`${name}A`, `${name}B`];
      for (const order of [names, [...names].reverse()]) {
        const store = storeOf(own(order));
        const errors = check(store.program).filter((e) => e.severity !== "warning");
        const { patches, skipped } = planFixesExplained(store, errors);
        expect(patches).toEqual([]);
        expect(skipped.map((s) => [s.code, s.reason, [...(s.candidates ?? [])].sort()])).toEqual([
          [code, "close-names-tied", names],
        ]);
      }
    });

    it.each([
      ["countA", "countB"],
      ["countB", "countA"],
    ])("plans the program `check` reports the tie in, with %s declared first", (first, second) => {
      const store = storeOf(tiedCounts(first, second));
      const errors = check(store.program);
      expect(errors.map((e) => e.code)).toEqual(["E0103"]);
      const { patches, skipped } = planFixesExplained(store, errors);
      expect(patches).toEqual([]);
      expect(skipped.map((s) => [s.reason, s.candidates])).toEqual([
        ["close-names-tied", ["countA", "countB"]],
      ]);
    });

    it("refuses a tie among built-in names too", () => {
      // Writing one of the four units would change how long something waits by a factor nothing
      // in the program chose.
      const { patches, skipped } = planFixesExplained(storeOf(LONE_TILE), [
        synth("E0116", 'Call to undefined function "Duration.x"'),
      ]);
      expect(patches).toEqual([]);
      expect(skipped.map((s) => [s.reason, s.candidates])).toEqual([
        ["close-names-tied", ["Duration.d", "Duration.h", "Duration.m", "Duration.s"]],
      ]);
    });

    it("lets a declared fn outrank a built-in call at the same distance", () => {
      // `randm` is one edit from the declared `rando` and from the built-in `random`.
      expect(
        planSource(`slot n : Int = randm(1)\nfn rando(x: Int) -> Int = x\n${withApp("[]")}`),
      ).toMatchObject({ skipped: [], patches: ['replace "randm" with "rando" at 1:16'] });
    });
  });
});

describe("planFixesExplained: a read outside the scope that declares the name (E0103)", () => {
  // `idx` is one edit from the slot `id`, so a rename would type-check and read `id`.
  const scoped = (body: string): string => `slot id    : Int = 0
slot total : Int = 0
slot count : Int = 0
slot flag  : Bool = true
reducer tally on=ui.click(Btn)
    do= ${body}
tile Btn = button(text="go")
tile App = column(Btn, text(total.show))
${APP_A}`;
  const FOR_BODY = "for idx in [1] { () }\n        total := idx";

  // `v` is one edit from the app's name `A`.
  const inApp = (tile: string) => scoped("()").replace("column(Btn, text(total.show))", tile);

  it.each([
    ["a `for` body", scoped(FOR_BODY)],
    ["an `if` branch", scoped("if flag then { let idx = 1 } else { () }\n        total := idx")],
    [
      "a match arm",
      scoped(
        "match Some(1) with\n          | Some(idx) -> { () }\n          | None      -> { () }\n        total := idx",
      ),
    ],
    ["a `let … in`", scoped("id := let idx = 1 in idx\n        total := idx")],
    ["a tile's `for`", inApp("column(Btn, for idx in [1] text(idx.show), text(idx.show))")],
    [
      "a tile's `match` arm",
      inApp(
        'column(Btn, match Some(1) with | Some(v) -> text(v.show) | None -> text("none"), text(v.show))',
      ),
    ],
  ])("proposes no rename for a name %s declared, read after it", (_form, source) => {
    const { patches, skipped } = planSource(source);
    expect(patches).toEqual([]);
    expect(skipped).toEqual([["E0103", "e0103-read-after-scope-ended"]]);
  });

  const withMisspelling = scoped(`${FOR_BODY}\n        count := cont`);
  const ONE_OF_EACH = {
    patches: ['replace "cont" with "count" at 8:18'],
    skipped: [["E0103", "e0103-read-after-scope-ended"]],
  };

  it("still renames a misspelling beside it", () => {
    expect(planSource(withMisspelling)).toMatchObject(ONE_OF_EACH);
  });

  it("tells the two apart by the diagnostic's field, not its message", () => {
    const reworded = planSource(withMisspelling, (m) => m.replace(/ — .*/, ""));
    expect(reworded.messages).toEqual([
      'Reference to undefined name "idx"',
      'Reference to undefined name "cont"',
    ]);
    expect(reworded).toMatchObject(ONE_OF_EACH);
  });

  it("still renames a misspelling beside a sibling's read", () => {
    const source = inApp(
      "column(Btn, for idx in [1] text(idx.show), text(idx.show), text(cont.show))",
    );
    expect(planSource(source)).toMatchObject({
      patches: ['replace "cont" with "count" at 8:76'],
      skipped: [["E0103", "e0103-read-after-scope-ended"]],
    });
  });

  it.each([
    ["a `let … in`", scoped("total := idx\n        id := let idx = 1 in idx")],
    ["a `for` statement", scoped("total := idx\n        for idx in [1] { () }")],
    ["an `if` branch", scoped("total := idx\n        if flag then { let idx = 1 } else { () }")],
    [
      "a match arm",
      scoped(
        "total := idx\n        match Some(1) with\n          | Some(idx) -> { () }\n          | None      -> { () }",
      ),
    ],
    ["a tile's `for`", inApp("column(Btn, text(idx.show), for idx in [1] text(idx.show))")],
    [
      // A bare name in tile position is read as a tile call, and `Iten` is one edit from it.
      "a tile's `for`, named alone in tile position",
      inApp('column(Btn, when(flag, item), for item in ["a"] text(item))').replace(
        "tile Btn",
        'tile Iten = text("x")\ntile Btn',
      ),
    ],
    [
      "a tile's `match` arm",
      inApp(
        'column(Btn, text(v.show), match Some(1) with | Some(v) -> text(v.show) | None -> text("none"))',
      ),
    ],
  ])("proposes no rename for a name %s declares, read before it", (_form, source) => {
    const { patches, skipped } = planSource(source);
    expect(patches).toEqual([]);
    expect(skipped).toEqual([["E0103", "e0103-read-before-scope-begins"]]);
  });

  const misspeltBefore = scoped(
    "total := idx\n        count := cont\n        for idx in [1] { () }",
  );
  const ONE_OF_EACH_BEFORE = {
    patches: ['replace "cont" with "count" at 7:18'],
    skipped: [["E0103", "e0103-read-before-scope-begins"]],
  };

  it("still renames a misspelling beside a read before the scope", () => {
    expect(planSource(misspeltBefore)).toMatchObject(ONE_OF_EACH_BEFORE);
  });

  it("tells a read before the scope apart by the diagnostic's field, not its message", () => {
    const reworded = planSource(misspeltBefore, (m) => m.replace(/ — .*/, ""));
    expect(reworded.messages).toEqual([
      'Reference to undefined name "idx"',
      'Reference to undefined name "cont"',
    ]);
    expect(reworded).toMatchObject(ONE_OF_EACH_BEFORE);
  });
});

// `Nope` is one edit from `None`, which an `Int` slot no more takes than `Nope`.
const typedNope = (body: string): string => `slot n     : Int  = 0
slot label : Text = ""
reducer r on=ui.click(B) do= ${body}
reducer q on=ui.click(B) do= label := lable
tile B = button(text="b")
tile App = column(B, text(label))
${APP_A}`;

describe("planFixesExplained: a tag no union declares, where a type that is no union is declared (E0116)", () => {
  const ONE_OF_EACH = {
    patches: ['replace "lable" with "label" at 4:39'],
    skipped: [["E0116", "e0116-tag-in-untagged-type"]],
  };

  it("proposes no tag, and still renames a misspelling beside it", () => {
    expect(planSource(typedNope("n := Nope"))).toMatchObject(ONE_OF_EACH);
  });

  it("tells the two apart by the diagnostic's field, not its message", () => {
    const reworded = planSource(typedNope("n := Nope"), (m) => m.replace(/ — .*/, ""));
    expect(reworded.messages).toEqual([
      'Reference to undefined variant "Nope"',
      'Reference to undefined name "lable"',
    ]);
    expect(reworded).toMatchObject(ONE_OF_EACH);
  });

  it("still proposes the closest tag where no type is declared", () => {
    expect(planSource(typedNope("if Nope == None then n := 1"))).toMatchObject({
      patches: ['replace "Nope" with "None" at 3:33', 'replace "lable" with "label" at 4:39'],
      skipped: [],
    });
  });

  it("proposes no tag for a name a definition has, which is spelled right", () => {
    expect(planSource(typedNope("if B == None then n := 1"))).toMatchObject({
      messages: ['Reference to undefined variant "B"', 'Reference to undefined name "lable"'],
      patches: ['replace "lable" with "label" at 4:39'],
      skipped: [["E0116", "e0116-names-a-definition"]],
    });
  });
});

describe("planFixesExplained: a `$` name, which no top-level definition has (E0103)", () => {
  // Each `$` name is one edit from a slot of a type the read accepts, so a rename would
  // type-check and read the slot.
  const unbound = (
    body: string,
    app = "column(Btn, text(s1 + after))",
  ): string => `slot s1    : Text = "draft"
slot s2    : Int = 0
slot count : Int = 0
slot after : Text = ""
reducer go on=ui.click(Btn)
    do= ${body}
tile Btn = button(text="go")
tile App = ${app}
${APP_A}`;
  const FRAGMENT = 's1 := ["a"].map($1).head.get-or("")\n        after := $1';

  it.each([
    ["`$1` after the fragment that bound it", unbound(FRAGMENT)],
    [
      "`$2` after the fold that bound it",
      unbound("s2 := [1].fold(0, $1 + $2)\n        after := $2.show"),
    ],
    ["`$1` in a tile that declares no `in=`", unbound("after := s1", "column(Btn, text(s1 + $1))")],
    ["the `$2` of a fragment handed one value", unbound("s2 := [1].map($1 + $2).head.get-or(0)")],
    [
      "`$1` in a `fn` with no parameters",
      unbound("after := pick()").replace("reducer go", "fn pick() -> Text = $1\nreducer go"),
    ],
    ["a `$` name written for a slot", unbound("count := $count + 1")],
  ])("proposes no rename for %s", (_form, source) => {
    const { patches, skipped } = planSource(source);
    expect(patches).toEqual([]);
    expect(skipped).toEqual([["E0103", "e0103-positional-unbound"]]);
  });

  // `$el` is one edit from the slot `el`, and `el.x := "x"` type-checks.
  const withEl = (body: string): string =>
    unbound(body).replace("slot after", 'slot el    : { x: Text } = { x: "" }\nslot after');

  it.each([
    ["`$el.x := …`", withEl('$el.x := "x"')],
    ["`$1 := …`", unbound('$1 := "x"')],
  ])("proposes no rename for the `$` name an assignment's target starts with: %s", (_form, source) => {
    const { patches, skipped } = planSource(source);
    expect(patches).toEqual([]);
    expect(skipped).toEqual([["E0103", "e0103-positional-not-a-slot"]]);
  });

  const withMisspelling = unbound(`${FRAGMENT}\n        count := cont`);
  const ONE_OF_EACH = {
    patches: ['replace "cont" with "count" at 8:18'],
    skipped: [["E0103", "e0103-positional-unbound"]],
  };

  it("still renames a misspelling beside it", () => {
    expect(planSource(withMisspelling)).toMatchObject(ONE_OF_EACH);
  });

  it("still renames a misspelling on the same line as a bound `$1`", () => {
    const { patches, skipped } = planSource(
      unbound('after := ["a"].map($1 + aftr).head.get-or("")'),
    );
    expect(patches).toEqual(['replace "aftr" with "after" at 6:33']);
    expect(skipped).toEqual([]);
  });

  it("tells the two apart by what the diagnostic points at, not its message", () => {
    const reworded = planSource(withMisspelling, (m) => m.replace('"$1"', '"one"'));
    expect(reworded.messages).toEqual([
      'Reference to undefined name "one"',
      'Reference to undefined name "cont"',
    ]);
    expect(reworded).toMatchObject(ONE_OF_EACH);
  });
});

describe("applyFixPlan: regression gate", () => {
  it("clean patch: writes through and reports not-blocked", () => {
    const file = seed(
      'tile App = heading("hi")\napp A\n    caps   = []\n    routes = {"/" -> Ap}\n    init   = []\n',
    );
    const before = readFileSync(file, "utf8");
    const result = applyFixPlan(file, "E0105");
    expect(result.regressionBlocked).toBeFalsy();
    expect(result.applied).toBeGreaterThan(0);
    expect(readFileSync(file, "utf8")).not.toBe(before);
  });

  it("corrects a misspelt capability, which app.caps then lacks by its right name", () => {
    const file = seed(`effect logHello cap=log.wirte
                in=Text
                out=Unit

reducer greet on=app.start do= emit logHello("hi")
tile App = heading("hi")
${APP_A}`);
    const codes = () => applyFixPlan(file, undefined).remaining.map((e) => e.code);
    expect(codes()).toEqual(["E0301"]);
    expect(readFileSync(file, "utf8")).toContain("cap=log.write\n");
    expect(codes()).toEqual([]);
    expect(readFileSync(file, "utf8")).toContain("caps   = [log.write]");
  });

  it("leaves a positional nothing binds as written, rather than renaming it to a slot (E0103)", () => {
    const file = seed(`slot s1    : Text = "draft"
slot after : Text = ""
reducer go on=ui.click(Btn)
    do= s1 := ["a"].map($1).head.get-or("")
        after := $1
tile Btn = button(text="go")
tile App = column(Btn, text(s1 + after))
${APP_A}`);
    const before = readFileSync(file, "utf8");
    const result = applyFixPlan(file, "E0103");
    expect(result.applied).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(result.remaining.map((e) => e.code)).toEqual(["E0103"]);
  });

  it("a rename inside a for target keeps the E0218 that remains, not blocked (E0103)", () => {
    const file = seed(`slot rows : List(Int) = [1]
fn idx(ys: List(Int)) -> Map(Text, Int) = {"k": 1}
tile App = column(for x in idx(rws) text("row"))
${APP_A}`);
    const result = applyFixPlan(file, "E0103");
    expect(result.regressionBlocked).toBeFalsy();
    expect(result.applied).toBe(1);
    expect(readFileSync(file, "utf8")).toContain("for x in idx(rows) text");
  });

  it("writes a rename beside a tag no union declares where an Int is declared (E0116)", () => {
    const file = seed(typedNope("n := Nope"));
    const result = applyFixPlan(file, undefined);
    expect(result.regressionBlocked).toBeFalsy();
    expect(result.applied).toBe(1);
    expect(readFileSync(file, "utf8")).toBe(typedNope("n := Nope").replace("lable", "label"));
    expect(result.remaining.map((e) => [e.code, e.untaggedType])).toEqual([["E0116", "Int"]]);
  });

  it("no resolutions: rolled back even when nothing new is introduced", () => {
    const file = seed(`slot count : Int = 0
reducer bad on=ui.click(B) do=
    count := 1
    count := 2
tile B = button(text="+")
tile App = column(heading("hi"), B)
${APP_A}`);
    const before = readFileSync(file, "utf8");
    expect(applyFixPlan(file, undefined).applied).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(before);
  });
});

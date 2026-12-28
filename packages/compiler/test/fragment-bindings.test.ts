import { check, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { FRAGMENT_ARGUMENTS } from "../src/stdlib-members.ts";
import { pointedErrorsOf, summariesOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const program = (defs: string, rhs: string, resType: string, init = "[]") => `${defs}
slot res : ${resType} = ${init}
reducer act on=ui.click(Btn)
    do= res := ${rhs}
tile Btn = button(text="go")
tile App = column(Btn)
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []`;

const diagnostics = (defs: string, rhs: string, resType: string, init = "[]") =>
  check(parse(lex(program(defs, rhs, resType, init)))).map((e) => `${e.code} ${e.message}`);

/** The `fragmentShape` the checker recorded on every `.method(…)` call in `node`. */
function shapesOf(node: unknown, method: string): unknown[] {
  if (Array.isArray(node)) return node.flatMap((n) => shapesOf(n, method));
  if (node === null || typeof node !== "object") return [];
  const own =
    "kind" in node && node.kind === "MethodCall" && "method" in node && node.method === method
      ? ["fragmentShape" in node ? node.fragmentShape : undefined]
      : [];
  return [...own, ...Object.values(node).flatMap((v) => shapesOf(v, method))];
}

const LOUD = `fn loud(t: Text) -> Text = t + "!"`;

describe("$1 is the element a List hands its fragment", () => {
  it("binds an element that is itself a List whole", () => {
    const defs = `${LOUD}\nslot xss : List(List(Int)) = []`;
    expect(diagnostics(defs, "xss.map(loud($1))", "List(Text)")).toEqual([
      "E0201 Expected Text but got List(Int)",
    ]);
  });

  it("reports an element passed where the fn wants another type", () => {
    const defs = `${LOUD}\nslot xs : List(Int) = [1, 2]`;
    expect(diagnostics(defs, "xs.map(loud($1))", "List(Text)")).toEqual([
      "E0201 Expected Text but got Int",
    ]);
  });

  it("accepts an element of the type the fn wants", () => {
    const defs = `${LOUD}\nslot xs : List(Text) = ["a"]`;
    expect(diagnostics(defs, "xs.map(loud($1))", "List(Text)")).toEqual([]);
  });

  it("binds the element of a List a fn with no -> answers, which is its body's type", () => {
    const defs = `${LOUD}\nfn anything(n: Int) = [n]`;
    expect(diagnostics(defs, "anything(1).map(loud($1))", "List(Text)")).toEqual([
      "E0201 Expected Text but got Int",
    ]);
  });

  it("binds the element to $2 of fold, and the accumulator to the init's type", () => {
    const defs = `${LOUD}\nslot xs : List(Int) = [1, 2]`;
    expect(diagnostics(defs, `xs.fold("", loud($2))`, "Text", '""')).toEqual([
      "E0201 Expected Text but got Int",
    ]);
    expect(diagnostics(defs, "xs.fold(0, $1 + $2)", "Int", "0")).toEqual([]);
    expect(diagnostics(defs, `xs.fold("", loud($1))`, "Text", '""')).toEqual([]);
    expect(diagnostics(defs, "xs.fold(0, loud($1))", "Text", '""')).toEqual([
      "E0201 Expected Text but got Int",
      "E0201 Expected Int but got Text",
    ]);
  });
});

describe("$1 / $2 are a Map's key and value, and the halves of an entry", () => {
  const KEEP = (k: string) => `fn keep(k: ${k}, v: Int) -> Bool = v > 0`;

  it("accepts a predicate over the key and value types", () => {
    const defs = `${KEEP("Text")}\nslot m : Map(Text, Int) = {}`;
    expect(diagnostics(defs, "m.filter(keep($1, $2))", "Map(Text, Int)", "{}")).toEqual([]);
  });

  it("reports a predicate whose key parameter is not the key type", () => {
    const defs = `${KEEP("Int")}\nslot m : Map(Text, Int) = {}`;
    expect(diagnostics(defs, "m.filter(keep($1, $2))", "Map(Text, Int)", "{}")).toEqual([
      "E0201 Expected Int but got Text",
    ]);
  });

  it("binds the key and value of Map.map's expression", () => {
    const defs = `fn label(k: Int, v: Text) -> Text = v\nslot m : Map(Text, Text) = {}`;
    expect(diagnostics(defs, "m.map(label($1, $2))", "Map(Text, Text)", "{}")).toEqual([
      "E0201 Expected Int but got Text",
    ]);
  });

  it("records Map.map's fragment as handed the key and the value", () => {
    const ast = parse(
      lex(`slot m : Map(Int, Int) = {}
slot res : Map(Int, Int) = {}
reducer act on=ui.click(Btn)
    do= res := m.map($1 * 10 + $2)
tile Btn = button(text="go")
tile App = column(Btn)
app A
    caps   = []
    routes = {"/" -> App, "/404" -> App}
    init   = []`),
    );
    expect(check(ast)).toEqual([]);
    expect(shapesOf(ast, "map")).toEqual(["key-value"]);
  });

  it("takes an entry apart the way the lowering does", () => {
    const defs = `${KEEP("Int")}\nslot m : Map(Text, Int) = {}`;
    expect(diagnostics(defs, "m.entries.filter(keep($1, $2))", "List(Tuple(Text, Int))")).toEqual([
      "E0201 Expected Int but got Text",
    ]);
  });
});

describe("$1 is the member a Set's filter hands its fragment", () => {
  const SET = "slot s : Set(Int) = [10, 20]";
  const IDS = "type Ids = Set(Int)\nslot ids : Ids = [10, 20]";
  const PAIRS = "slot p : Set(Tuple(Int, Text)) = []";
  const WHOLE = 'a Set\'s .filter hands each member whole, as "$1"';

  it.each([
    { name: "a Set", defs: SET, rhs: "s.filter($1.size > 0)", res: "Set(Int)" },
    { name: "an alias of a Set", defs: IDS, rhs: "ids.filter($1.size > 0)", res: "Ids" },
  ])("reports a member of $name used as a value it is not", ({ defs, rhs, res }) => {
    expect(diagnostics(defs, rhs, res)).toEqual([
      'E0108 Type "Int" has no member ".size" — it is a member of Map / Set',
    ]);
  });

  it.each([
    { name: "a Set", defs: SET, rhs: "s.filter($1 > 15)", res: "Set(Int)" },
    { name: "an alias of a Set", defs: IDS, rhs: "ids.filter($1 > 12)", res: "Ids" },
  ])("records the fragment over $name as handed an entry's key alone", ({ defs, rhs, res }) => {
    const ast = parse(lex(program(defs, rhs, res)));
    expect(check(ast)).toEqual([]);
    expect(shapesOf(ast, "filter")).toEqual(["key"]);
  });

  it.each([
    { name: "a member", res: "Set(Int)", rhs: "s.filter($1 > 15 & $2)" },
    {
      name: "a pair member, which is not taken apart",
      res: "Set(Tuple(Int, Text))",
      rhs: `p.filter($2 == "a")`,
    },
  ])("binds no second positional beside $name", ({ res, rhs }) => {
    expect(diagnostics(`${SET}\n${PAIRS}`, rhs, res)).toEqual([
      `E0103 "$2" is not bound here — ${WHOLE}`,
    ]);
  });

  it.each([
    {
      name: "a member",
      defs: SET,
      params: "n: Int, b: Bool",
      rhs: "s.filter(keep)",
      res: "Set(Int)",
    },
    {
      name: "a pair member, which is not taken apart",
      defs: PAIRS,
      params: "n: Int, t: Text",
      rhs: "p.filter(keep)",
      res: "Set(Tuple(Int, Text))",
    },
  ])("refuses a fn that takes a second positional beside $name", ({ defs, params, rhs, res }) => {
    expect(diagnostics(`fn keep(${params}) -> Bool = true\n${defs}`, rhs, res)).toEqual([
      `E0213 Function "keep" expects 2 argument(s) but .filter on "${res}" supplies 1 — ${WHOLE}`,
    ]);
  });
});

describe("fold's accumulator is the wider of the init's type and the fragment's result", () => {
  const PS = "slot ps : List(Float) = [1.5, 2.5]";
  const XS = "slot xs : List(Int) = [1, 2, 3]";

  it.each([
    {
      name: "an Int init and a Float result, which is a Float",
      defs: PS,
      rhs: "ps.fold(0, $1 + $2)",
      res: "Float",
      slotInit: "0.0",
    },
    {
      name: "an Int init and an Int result",
      defs: XS,
      rhs: "xs.fold(0, $1 + $2)",
      res: "Int",
      slotInit: "0",
    },
    {
      name: "a Float init and an Int result, which fits it",
      defs: XS,
      rhs: "xs.fold(0.5, $2)",
      res: "Float",
      slotInit: "0.0",
    },
    {
      name: "an Int init and an if whose branches are an Int and a Float",
      defs: PS,
      rhs: "ps.fold(0, if $2 > 2.0 then $1 + $2 else $1)",
      res: "Float",
      slotInit: "0.0",
    },
    {
      name: "an Int init and an if whose branches are a Float and an Int",
      defs: PS,
      rhs: "ps.fold(0, if $2 > 2.0 then $1 else $1 + $2)",
      res: "Float",
      slotInit: "0.0",
    },
    {
      name: "a record init whose Int field the fn's record widens to a Float",
      defs: `type Sum = {n: Float}\nfn step(acc: Sum, p: Float) -> Sum = {n: acc.n + p}\n${PS}`,
      rhs: "ps.fold({n: 0}, step)",
      res: "Sum",
      slotInit: "{n: 0.0}",
    },
    {
      name: "a widened record whose next reading widens it again",
      defs: PS,
      rhs: "ps.fold({a: 0, b: 0}, let r = $1 in {a: r.b, b: r.a + $2}).a",
      res: "Float",
      slotInit: "0.0",
    },
  ])("accepts $name", ({ defs, rhs, res, slotInit }) => {
    expect(diagnostics(defs, rhs, res, slotInit)).toEqual([]);
  });

  it.each([
    {
      name: "an if answering [] or a push onto a List(Text) init, which stays a List(Text)",
      defs: `slot names : List(Text) = []\n${XS}`,
      rhs: "xs.fold(names, if $2 > 0 then [] else $1.push($2))",
      res: "List(Text)",
      slotInit: "[]",
      want: ["E0201 Expected Text but got Int"],
    },
    {
      name: "an if answering None or a Some onto an Option(Text) init, which stays an Option(Text)",
      defs: `slot o : Option(Text) = None\n${XS}`,
      rhs: "xs.fold(o, if $2 > 0 then None else Some($2))",
      res: "Option(Text)",
      slotInit: "None",
      want: ["E0201 Expected Text but got Int"],
    },
    {
      name: "the show of a Map init, a Text the Map is not",
      defs: `slot m : Map(Text, Int) = {"a": 1}\n${XS}`,
      rhs: "xs.fold(m, $1.show)",
      res: "Text",
      slotInit: '""',
      want: ["E0201 Expected Map(Text, Int) but got Text"],
    },
  ])("reports $name", ({ defs, rhs, res, slotInit, want }) => {
    expect(diagnostics(defs, rhs, res, slotInit)).toEqual(want);
  });

  it("reports a result neither type fits, at the fragment or at the fn's name", () => {
    const step = "fn step(acc: Int, x: Int) -> Text = (acc + x).show";
    const at = (rhs: string) => pointedErrorsOf(program(`${step}\n${XS}`, rhs, "Text", '""'));
    const mismatch = (text: string) => [
      { code: "E0201", message: "Expected Int but got Text", text },
    ];
    expect(at("xs.fold(0, $1.show)")).toEqual(mismatch("$1.show)"));
    expect(at("xs.fold(0, step)")).toEqual(mismatch("step)"));
    expect(at("xs.fold(0, step($1, $2))")).toEqual(mismatch("step($1, $2))"));
  });
});

describe("a fn named as the fragment is checked as the call it stands for", () => {
  const XS = "slot xs : List(Int) = [1, 2]";
  const STEP = (acc: string, x: string) => `fn step(acc: ${acc}, x: ${x}) -> Int = 0\n${XS}`;
  const KEEP = (k: string, v = "Int") => `fn keep(k: ${k}, v: ${v}) -> Bool = true`;

  it.each([
    {
      name: "a List element the fn's parameter does not take",
      defs: `${LOUD}\n${XS}`,
      inline: "xs.map(loud($1))",
      bare: "xs.map(loud)",
      res: "List(Text)",
      slotInit: "[]",
      want: ["E0201 Expected Text but got Int"],
    },
    {
      name: "a fn over a Map's key and value types",
      defs: `${KEEP("Text")}\nslot m : Map(Text, Int) = {}`,
      inline: "m.filter(keep($1, $2))",
      bare: "m.filter(keep)",
      res: "Map(Text, Int)",
      slotInit: "{}",
      want: [],
    },
    {
      name: "a fn over another key type",
      defs: `${KEEP("Int")}\nslot m : Map(Text, Int) = {}`,
      inline: "m.filter(keep($1, $2))",
      bare: "m.filter(keep)",
      res: "Map(Text, Int)",
      slotInit: "{}",
      want: ["E0201 Expected Int but got Text"],
    },
    {
      name: "a one-parameter fn on a Map's filter, which is handed the key",
      defs: "fn keyOnly(k: Int) -> Bool = true\nslot m : Map(Text, Int) = {}",
      inline: "m.filter(keyOnly($1))",
      bare: "m.filter(keyOnly)",
      res: "Map(Text, Int)",
      slotInit: "{}",
      want: ["E0201 Expected Int but got Text"],
    },
    {
      name: "a Bytes key, which is not read back as its type, so only the value is checked",
      defs: `${KEEP("Int", "Text")}\nslot m : Map(Bytes, Int) = {}`,
      inline: "m.filter(keep($1, $2))",
      bare: "m.filter(keep)",
      res: "Map(Bytes, Int)",
      slotInit: "{}",
      want: ["E0201 Expected Text but got Int"],
    },
    {
      name: "a Set's member, which its filter hands the fn",
      defs: `fn loud(x: Text) -> Bool = x != ""\nslot s : Set(Int) = [10, 20]`,
      inline: "s.filter(loud($1))",
      bare: "s.filter(loud)",
      res: "Set(Int)",
      slotInit: "[]",
      want: ["E0201 Expected Text but got Int"],
    },
    {
      name: "a fn over a Set's member type",
      defs: "fn big(n: Int) -> Bool = n > 15\nslot s : Set(Int) = [10, 20]",
      inline: "s.filter(big($1))",
      bare: "s.filter(big)",
      res: "Set(Int)",
      slotInit: "[]",
      want: [],
    },
    {
      name: "a Set member that is a pair, which is handed whole, as a Map's key is",
      defs: "fn big(n: Int) -> Bool = n > 15\nslot s : Set(Tuple(Int, Text)) = []",
      inline: "s.filter(big($1))",
      bare: "s.filter(big)",
      res: "Set(Tuple(Int, Text))",
      slotInit: "[]",
      want: ["E0201 Expected Int but got Tuple(Int, Text)"],
    },
    {
      name: "a Bytes Set member, which is not read back as its type, so nothing is checked",
      defs: "fn big(n: Int) -> Bool = n > 15\nslot s : Set(Bytes) = []",
      inline: "s.filter(big($1))",
      bare: "s.filter(big)",
      res: "Set(Bytes)",
      slotInit: "[]",
      want: [],
    },
    {
      name: "fold's parameters of the init's type and the element's",
      defs: STEP("Int", "Int"),
      inline: "xs.fold(0, step($1, $2))",
      bare: "xs.fold(0, step)",
      res: "Int",
      slotInit: "0",
      want: [],
    },
    {
      name: "fold's first parameter of another type than the init's",
      defs: STEP("Text", "Int"),
      inline: "xs.fold(0, step($1, $2))",
      bare: "xs.fold(0, step)",
      res: "Int",
      slotInit: "0",
      want: ["E0201 Expected Text but got Int"],
    },
    {
      name: "fold's second parameter of another type than the element's",
      defs: STEP("Int", "Text"),
      inline: "xs.fold(0, step($1, $2))",
      bare: "xs.fold(0, step)",
      res: "Int",
      slotInit: "0",
      want: ["E0201 Expected Text but got Int"],
    },
    {
      name: "fold's init of another type than its first parameter",
      defs: STEP("Int", "Int"),
      inline: 'xs.fold("", step($1, $2))',
      bare: 'xs.fold("", step)',
      res: "Int",
      slotInit: "0",
      want: ["E0201 Expected Int but got Text", "E0201 Expected Text but got Int"],
    },
    {
      name: "fold's fn answering a Text from an Int init, which fit neither way",
      defs: `fn step(acc: Int, x: Int) -> Text = (acc + x).show\n${XS}`,
      inline: "xs.fold(0, step($1, $2))",
      bare: "xs.fold(0, step)",
      res: "Text",
      slotInit: '""',
      want: ["E0201 Expected Int but got Text"],
    },
    {
      name: "fold's fn answering the Float an Int init widens to, which its first parameter must take",
      defs: "fn step(acc: Int, p: Float) -> Float = p\nslot ps : List(Float) = []",
      inline: "ps.fold(0, step($1, $2))",
      bare: "ps.fold(0, step)",
      res: "Float",
      slotInit: "0.0",
      want: ["E0201 Expected Int but got Float"],
    },
    {
      name: "fold's fn whose Int parameter a Float init does not narrow to",
      defs: `fn step(acc: Int, x: Int) -> Int = x\n${XS}`,
      inline: "xs.fold(0.5, step($1, $2))",
      bare: "xs.fold(0.5, step)",
      res: "Float",
      slotInit: "0.5",
      want: ["E0201 Expected Int but got Float"],
    },
    {
      name: "fold's fn answering the List(Int) that fills an empty List init",
      defs: `fn step(acc: List(Text), x: Int) -> List(Int) = [x]\n${XS}`,
      inline: "xs.fold([], step($1, $2))",
      bare: "xs.fold([], step)",
      res: "List(Int)",
      slotInit: "[]",
      want: ["E0201 Expected List(Text) but got List(Int)"],
    },
    {
      name: "fold's fn answering the Option(Int) that fills a None init",
      defs: `fn step(acc: Option(Text), x: Int) -> Option(Int) = Some(x)\n${XS}`,
      inline: "xs.fold(None, step($1, $2))",
      bare: "xs.fold(None, step)",
      res: "Option(Int)",
      slotInit: "None",
      want: ["E0201 Expected Option(Text) but got Option(Int)"],
    },
    {
      name: "fold from an Int into a nominal Int",
      defs: "type Cents = nominal Int\nfn addC(acc: Cents, c: Cents) -> Cents = acc\nslot cs : List(Cents) = []",
      inline: "cs.fold(0, addC($1, $2))",
      bare: "cs.fold(0, addC)",
      res: "Cents",
      slotInit: "0",
      want: [],
    },
    {
      name: "fold from an Int into a Float",
      defs: "fn addF(acc: Float, x: Float) -> Float = acc + x\nslot fs : List(Float) = []",
      inline: "fs.fold(0, addF($1, $2))",
      bare: "fs.fold(0, addF)",
      res: "Float",
      slotInit: "0.0",
      want: [],
    },
    {
      name: "fold from an Int into a refined Float",
      defs: "type Price = Float where between(0.0, 100.0)\nfn addP(acc: Price, p: Price) -> Price = acc\nslot ps : List(Price) = []",
      inline: "ps.fold(0, addP($1, $2))",
      bare: "ps.fold(0, addP)",
      res: "Price",
      slotInit: "0.0",
      want: [],
    },
    {
      name: "fold from a record literal into the named record type",
      defs: `type Tally = {n: Int}\nfn bump(t: Tally, x: Int) -> Tally = t\n${XS}`,
      inline: "xs.fold({n: 0}, bump($1, $2))",
      bare: "xs.fold({n: 0}, bump)",
      res: "Tally",
      slotInit: "{n: 0}",
      want: [],
    },
    {
      name: "fold from [] into a List",
      defs: `fn addT(acc: List(Text), x: Int) -> List(Text) = acc.push(x.show)\n${XS}`,
      inline: "xs.fold([], addT($1, $2))",
      bare: "xs.fold([], addT)",
      res: "List(Text)",
      slotInit: "[]",
      want: [],
    },
    {
      name: "fold from None into an Option",
      defs: `fn firstOf(acc: Option(Int), x: Int) -> Option(Int) = acc.or(Some(x))\n${XS}`,
      inline: "xs.fold(None, firstOf($1, $2))",
      bare: "xs.fold(None, firstOf)",
      res: "Option(Int)",
      slotInit: "None",
      want: [],
    },
    {
      name: "fold into a Set from [], which is a List, not a Set",
      defs: `fn into(acc: Set(Int), x: Int) -> Set(Int) = acc.add(x)\n${XS}`,
      inline: "xs.fold([], into($1, $2))",
      bare: "xs.fold([], into)",
      res: "Set(Int)",
      slotInit: "[]",
      want: ["E0201 Expected Set(Int) but got List(?)", "E0201 Expected List(?) but got Set(Int)"],
    },
    {
      name: "fold into a Set from a typed Set",
      defs: `fn into(acc: Set(Int), x: Int) -> Set(Int) = acc.add(x)\n${XS}\nslot seen : Set(Int) = []`,
      inline: "xs.fold(seen, into($1, $2))",
      bare: "xs.fold(seen, into)",
      res: "Set(Int)",
      slotInit: "[]",
      want: [],
    },
    {
      name: "the value Map.update hands its fn, and the value the fn answers",
      defs: `${LOUD}\nslot m : Map(Text, Int) = {}`,
      inline: 'm.update("a", loud($1))',
      bare: 'm.update("a", loud)',
      res: "Map(Text, Int)",
      slotInit: "{}",
      want: ["E0201 Expected Text but got Int", "E0201 Expected Int but got Text"],
    },
    {
      name: "a Result's error under map-err",
      defs: "fn errI(e: Int) -> Int = e\nslot r : Result(Int, Text) = Ok(1)",
      inline: "r.map-err(errI($1))",
      bare: "r.map-err(errI)",
      res: "Result(Int, Int)",
      slotInit: "Ok(1)",
      want: ["E0201 Expected Int but got Text"],
    },
    {
      name: "a Result's value under flat-map",
      defs: "fn next(t: Text) -> Result(Int, Text) = Ok(t.length)\nslot r : Result(Int, Text) = Ok(1)",
      inline: "r.flat-map(next($1))",
      bare: "r.flat-map(next)",
      res: "Result(Int, Text)",
      slotInit: "Ok(1)",
      want: ["E0201 Expected Text but got Int"],
    },
  ])("checks $name in both spellings alike", ({ defs, inline, bare, res, slotInit, want }) => {
    expect(diagnostics(defs, inline, res, slotInit)).toEqual(want);
    expect(diagnostics(defs, bare, res, slotInit)).toEqual(want);
  });

  it("reports at the fn's name, as the inline spelling does at the positional", () => {
    const at = (rhs: string) => pointedErrorsOf(program(`${LOUD}\n${XS}`, rhs, "List(Text)"));
    expect(at("xs.map(loud)")).toEqual([
      { code: "E0201", message: "Expected Text but got Int", text: "loud)" },
    ]);
    expect(at("xs.map(loud($1))")).toEqual([
      { code: "E0201", message: "Expected Text but got Int", text: "$1))" },
    ]);
  });

  it("binds each positional FRAGMENT_ARGUMENTS lists to its type, in both spellings", () => {
    // A parameter no positional has (`Bool`), over receivers whose type arguments differ, and a
    // `fold` from a `Text`, so each mismatch names the type its positional is bound to. A row for a
    // receiver that lacks the method would show up as E0108 here. `probe` answers a `fold`
    // from `{}`, which has no type, so nothing is checked against what it returns.
    const receivers: Record<string, string> = {
      List: "List(Int)",
      Option: "Option(Int)",
      Result: "Result(Int, Text)",
      Map: "Map(Text, Int)",
      Set: "Set(Int)",
    };
    const bound: Record<string, readonly string[]> = {
      "List.filter": ["Int"],
      "List.find": ["Int"],
      "List.fold": ["Text", "Int"],
      "List.map": ["Int"],
      "List.sort-by": ["Int"],
      "List.to-map": ["Int"],
      "List.group-by": ["Int"],
      "Map.filter": ["Text", "Int"],
      "Map.map": ["Text", "Int"],
      "Map.update": ["Int"],
      "Option.filter": ["Int"],
      "Option.flat-map": ["Int"],
      "Option.map": ["Int"],
      "Result.flat-map": ["Int"],
      "Result.map": ["Int"],
      "Result.map-err": ["Text"],
      "Set.filter": ["Int"],
    };
    const rows: string[] = [];
    for (const [method, fragment] of Object.entries(FRAGMENT_ARGUMENTS)) {
      for (const receiver of Object.keys(fragment.on)) {
        const row = `${receiver}.${method}`;
        rows.push(row);
        const types = bound[row] ?? [];
        const params = types.map((_, i) => `p${i + 1}: Bool`).join(", ");
        const args = types.map((_, i) => `$${i + 1}`).join(", ");
        // The argument ahead of the fragment: `fold`'s init, `update`'s key.
        const lead = ["", method === "fold" ? '"", ' : '"k", '][fragment.index];
        const errors = (f: string) =>
          summariesOf(
            withApp(`fn probe(${params}) = [true].fold({}, $2)
fn run(c: ${receivers[receiver]}) = c.${method}(${lead}${f})
tile App = text("x")`),
          );
        const want = types.map((t) => `E0201 Expected Bool but got ${t}`);
        expect(errors(`probe(${args})`), `${row}(probe(${args}))`).toEqual(want);
        expect(errors("probe"), `${row}(probe)`).toEqual(want);
      }
    }
    // Every fragment method, on each receiver language.md lists it for.
    expect(rows.sort()).toEqual(Object.keys(bound).sort());
  });
});

describe("where the lowering's reading is not certain, nothing is bound", () => {
  it("a receiver whose type is not decided", () => {
    const defs = `${LOUD}\nfn anything(n: Int) = [n].fold({}, [$2])`;
    expect(diagnostics(defs, "anything(1).map(loud($1))", "List(Text)")).not.toContain(
      "E0201 Expected Text but got Int",
    );
    expect(diagnostics(defs, "anything(1).map(loud)", "List(Text)")).not.toContain(
      "E0201 Expected Text but got Int",
    );
  });

  it("an accumulator whose init is `{}`, which is the empty Map and the empty Set alike", () => {
    // Typed as either, the init would refuse a fn written for the other.
    for (const acc of ["Map(Text, Int)", "Set(Int)"]) {
      const defs = `fn step(acc: ${acc}, x: Int) -> ${acc} = acc\nslot xs : List(Int) = [1, 2]`;
      expect(diagnostics(defs, "xs.fold({}, step)", acc, "{}"), acc).toEqual([]);
      expect(diagnostics(defs, "xs.fold({}, step($1, $2))", acc, "{}"), acc).toEqual([]);
    }
  });
});

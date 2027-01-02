import { basename } from "node:path";
import { buildDefIndex, lex, parse, type Reference, referencesIn } from "@kumikijs/compiler";
import { readProgram } from "@kumikijs/compiler/node";
import { allFiles } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";
import { checkSource, codesOf } from "./helpers/diagnostics.ts";

/** Every reference the definition named `qname` makes, as `layer.name@line:col`. */
function refsOf(src: string, qname: string): string[] {
  const program = parse(lex(src));
  const index = buildDefIndex(program);
  const [layer, name] = [qname.slice(0, qname.indexOf(".")), qname.slice(qname.indexOf(".") + 1)];
  const def = program.defs.find(
    (d) => "name" in d && d.name === name && d.kind.toLowerCase().startsWith(layer),
  );
  if (!def) throw new Error(`no ${qname} in fixture`);
  return referencesIn(def, index).map(fmt);
}

function fmt(r: Reference): string {
  const at = r.pos ? `${r.layer}.${r.name}@${r.pos.line}:${r.pos.col}` : `${r.layer}.${r.name}@-`;
  return r.builtin ? `${at} (builtin)` : at;
}

describe("reference walker", () => {
  it("reports each reference with the position of its own identifier", () => {
    const src = `slot count : Int = 0
tile Btn = button(text="count", onClick=bump)
reducer bump on=ui.click(Btn) do= count := count + 1
`;
    // The string "count" is not a reference; the two `count`s in the body are.
    expect(refsOf(src, "reducer.bump")).toEqual([
      "tile.Btn@3:26",
      "slot.count@3:35",
      "slot.count@3:44",
    ]);
    // `onClick=bump` names a reducer, not a slot — and `text="count"` names
    // nothing at all.
    expect(refsOf(src, "tile.Btn")).toEqual(["reducer.bump@2:41"]);
  });

  it("does not treat a record field name as a reference", () => {
    const src = `type ItemId = nominal Text where len-eq(3)
type Item = {id: ItemId, label: Text}
slot label : Text = ""
`;
    expect(refsOf(src, "type.Item")).toEqual(["type.ItemId@2:18"]);
  });

  describe("a qualified call", () => {
    it("names the type a type-member call is qualified by, at the qualifier", () => {
      const src = `type ItemId = nominal Text where uuid
slot last : Option(ItemId) = None
slot shown : Text = ""
reducer add on=ui.click(B) do=
    let id = ItemId.fresh()
    shown := ItemId.show(id) + Int.show(1)
    last := ItemId.parse(shown)
tile B = button(text="b")
`;
      expect(refsOf(src, "reducer.add").filter((r) => r.startsWith("type."))).toEqual([
        "type.ItemId@5:14",
        "type.ItemId@6:14",
        "type.ItemId@7:13",
      ]);
    });

    // A program's `type Decoder` is E0231, so this fixture does not check; the index still reads
    // it, and a reserved name's type member names the built-in type, never the program's.
    describe("with a program's own `type Decoder`, a call on the namespace", () => {
      it.each([
        { call: "Decoder.Text", why: "a built-in call names no type", edges: [] },
        // The case that fails if the namespace exclusion is dropped: `fresh` is a type member on
        // any other qualifier.
        { call: "Decoder.fresh()", why: "an argless fresh names no type", edges: [] },
        { call: "Decoder.show(raw)", why: "show given its argument names the built-in", edges: [] },
        {
          call: "Decoder.parse(raw)",
          why: "parse given its argument names the built-in",
          edges: [],
        },
      ])("$call: $why", ({ call, edges }) => {
        const src = `type Decoder = nominal Text
slot raw : Text = ""
reducer r on=ui.click(B) do=
    raw := ${call}
tile B = button(text="b")
`;
        expect(refsOf(src, "reducer.r").filter((r) => r.startsWith("type."))).toEqual(edges);
      });
    });
  });

  it("names the types a Decoder.Json argument spells, at each name", () => {
    // The argument parses as a value, but codegen decodes by it as a type.
    const src = `type ItemId = nominal Text where uuid
type Item = {id: ItemId, label: Text}
effect load cap=storage.read
    in=Unit
    out=Result(Option(Map(ItemId, Item)), Text)
    policy=once
    map-request={key: "items", decode: Decoder.Json(Map(ItemId, Item))}
`;
    expect(refsOf(src, "effect.load").filter((r) => r.includes("@7:"))).toEqual([
      "type.ItemId@7:57",
      "type.Item@7:65",
    ]);
  });

  it("names the types in a Decoder.Json argument that also holds a value, and the value", () => {
    const src = `type Item = {label: Text}
slot limit : Int = 1
effect load cap=storage.read
    in=Unit
    out=Result(Option(Text), Text)
    policy=once
    map-request={key: "items", decode: Decoder.Json({item: Item, n: limit}), extra: limit}
`;
    expect(refsOf(src, "effect.load").filter((r) => r.includes("@7:"))).toEqual([
      "type.Item@7:60",
      "slot.limit@7:69",
      "slot.limit@7:85",
    ]);
  });

  it("names the types a tuple in a Decoder.Json argument holds, and its values", () => {
    const src = `type Item = {label: Text}
slot limit : Int = 1
effect load cap=storage.read
    in=Unit
    out=Result(Option(Text), Text)
    policy=once
    map-request={key: "items", decode: Decoder.Json(List((Item, Int, limit)))}
`;
    expect(refsOf(src, "effect.load").filter((r) => r.includes("@7:"))).toEqual([
      "type.Item@7:59",
      "slot.limit@7:70",
    ]);
  });

  it("walks an argument after a Decoder.Json's first as a value", () => {
    const src = `type Item = {label: Text}
slot limit : Int = 1
effect load cap=storage.read
    in=Unit
    out=Result(Option(Text), Text)
    policy=once
    map-request={key: "items", decode: Decoder.Json(Item, limit)}
`;
    expect(refsOf(src, "effect.load").filter((r) => r.includes("@7:"))).toEqual([
      "type.Item@7:53",
      "slot.limit@7:59",
    ]);
  });

  describe("a local binding shadows a definition of the same name", () => {
    const decl = `slot label : Text = ""
slot items : List(Text) = []
fn shout(label: Text) -> Text = label
`;

    it("for a `for` statement's bind", () => {
      const src = `${decl}reducer r on=ui.click(B) do= for label in items { items := [label] }
tile B = button(text="b")
`;
      expect(refsOf(src, "reducer.r")).toEqual([
        "tile.B@4:23",
        "slot.items@4:43",
        "slot.items@4:51",
      ]);
    });

    it("for a tile `for` bind", () => {
      const src = `${decl}tile L = column(for label in items text(label))
`;
      expect(refsOf(src, "tile.L")).toEqual(["slot.items@4:30"]);
    });

    it("for a `let`", () => {
      const src = `${decl}reducer r on=ui.click(B) do= let label = "x"
                             items := [label]
tile B = button(text="b")
`;
      expect(refsOf(src, "reducer.r")).toEqual(["tile.B@4:23", "slot.items@5:30"]);
    });

    it.each([
      [
        "a branch of an `if`",
        "if flag then { let count = 2; total := count } else { total := count }",
      ],
      ["a loop's body", "for x in [1] { let count = 2; total := count }\n  total := count"],
      ["a block", "{ let count = 2; total := count }\n  total := count"],
    ])("for a `let` in %s, to its end", (_, body) => {
      const src = `slot flag : Bool = true
slot count : Int = 0
slot total : Int = 0
reducer r on=ui.click(Btn) do=
  ${body}
`;
      const reads = refsOf(src, "reducer.r").filter((ref) => ref.startsWith("slot.count"));
      const last = src.lastIndexOf("count") - src.lastIndexOf("\n  ");
      expect(reads).toEqual([expect.stringMatching(new RegExp(`:${last}$`))]);
    });

    it("for an fn parameter", () => {
      expect(refsOf(decl, "fn.shout")).toEqual([]);
    });

    it("for a `$` name, which names no definition even where a slot takes it", () => {
      const src = `${decl}slot $el : Text = ""
slot $1 : Text = ""
effect save cap=storage.write in=Text out=Unit policy=latest-per-key($1) map-request={key: $1, value: $1}
reducer r on=ui.click(T) do= label := $el
tile T in=Text = text($1)
`;
      expect(refsOf(src, "reducer.r")).toEqual(["tile.T@7:23", "slot.label@7:30"]);
      expect(refsOf(src, "effect.save")).toEqual([]);
      expect(refsOf(src, "tile.T")).toEqual([]);
    });

    it("but not for a record key, which is never a binding either way", () => {
      const src = `${decl}fn wrap(x: Text) -> Text = {label: label}.label
`;
      // The key `label` is a field name; the VALUE `label` is the slot.
      expect(refsOf(src, "fn.wrap")).toEqual(["slot.label@4:36"]);
    });
  });

  describe("a name where a tile belongs is the tile", () => {
    const decl = `slot leaf : Text = "hello"
tile leaf = column(text("tile"))
tile Card in=Text = text($1)
`;

    it("is the tile beside a slot of the same name", () => {
      expect(refsOf(`${decl}tile App = column(leaf)\n`, "tile.App")).toEqual(["tile.leaf@4:19"]);
    });

    it("leaves a value builtin's content and a user tile's input to the slot", () => {
      const src = `${decl}tile App = column(leaf, text(leaf), Card(leaf), column(gap=leaf))\n`;
      expect(refsOf(src, "tile.App")).toEqual([
        "tile.leaf@4:19",
        "slot.leaf@4:30",
        "tile.Card@4:37",
        "slot.leaf@4:42",
        "slot.leaf@4:60",
      ]);
    });

    it("is the tile beside a fn of the same name, which a call still names", () => {
      const src = `fn leaf() -> Text = "f"
tile leaf = column(text("tile"))
tile App = column(leaf, text(leaf()))
`;
      expect(refsOf(src, "tile.App")).toEqual(["tile.leaf@3:19", "fn.leaf@3:30"]);
    });

    it("is the tile called, beside a fn of the same name, and reads its input where it is written", () => {
      const src = `fn leaf() -> Text = "f"
slot n : Int = 1
tile leaf = column(text("tile"))
tile needs in=Int = text($1.show)
tile App = column(leaf(), text(leaf()), needs(n))
`;
      expect(refsOf(src, "tile.App")).toEqual([
        "tile.leaf@5:19",
        "fn.leaf@5:32",
        "tile.needs@5:41",
        "slot.n@5:47",
      ]);
    });

    it("marks the builtin's call where the program defines a tile of a builtin's name", () => {
      const src = `slot c : Bool = true
tile divider = text("mine")
tile App = column(divider(), divider, when(c, divider))
`;
      expect(refsOf(src, "tile.App")).toEqual([
        "tile.divider@3:19 (builtin)",
        "tile.divider@3:30",
        "slot.c@3:44",
        "tile.divider@3:47 (builtin)",
      ]);
    });

    it("reads a loop variable passed to a called tile as the variable, not a slot of its name", () => {
      const src = `slot n : Int = 1
slot xs : List(Int) = []
tile needs in=Int = text($1.show)
tile App = column(for n in xs column(needs(n)))
`;
      expect(refsOf(src, "tile.App")).toEqual(["slot.xs@4:28", "tile.needs@4:38"]);
    });

    it("is the tile under a loop variable of the same name", () => {
      const src = `${decl}slot items : List(Text) = []
tile App = column(for leaf in items column(leaf, text(leaf)))
`;
      expect(refsOf(src, "tile.App")).toEqual(["slot.items@5:31", "tile.leaf@5:44"]);
    });
  });

  describe("a name written alone where a tile is rendered", () => {
    // The definition under test is on line 7, and a case's `extra` definitions follow it.
    const decl = `slot total : Int = 2
slot c : Bool = true
slot xs : List(Int) = []
slot pick : Option(Int) = None
fn twice(n: Int) -> Int = n * 2
tile Header = text("h")
`;
    const sourceOf = (def: string, extra = ""): string => `${decl}${def}\n${extra}`;
    /** The references `def` makes to the definition `qname`. */
    const refsTo = (src: string, def: string, qname: string): string[] =>
      refsOf(src, def.startsWith("test ") ? "test.t" : "tile.P").filter((r) =>
        r.startsWith(`${qname}@`),
      );

    it.each([
      { place: "a `when` arm", def: "tile P = column(when(c, total))" },
      { place: "an `if` arm", def: "tile P = column(if c then total else Header)" },
      { place: "a `for` arm", def: "tile P = column(for x in xs total)" },
      {
        place: "a `match` arm",
        def: "tile P = column(match pick with | Some(n) -> total | None -> Header)",
      },
      { place: "a tile's body", def: "tile P = total" },
      {
        place: "a tile-test's `expect`",
        def: "test t = tile-test Header given={slots:{}} expect=total",
      },
      { place: "an arm, with a prop block", def: 'tile P = column(when(c, total {id: "t"}))' },
      { place: "an arm, as a call", def: "tile P = column(when(c, twice(1)))", read: "fn.twice" },
      {
        place: "an arm, as a builtin's name a slot has",
        def: "tile P = column(when(c, divider))",
        extra: "slot divider : Int = 2\n",
        read: "slot.divider",
      },
      {
        place: "an arm, as a builtin's name a `fn` has",
        def: "tile P = column(when(c, divider))",
        extra: 'fn divider() -> Text = "d"\n',
        read: "fn.divider",
      },
      {
        place: "an arm, as a builtin's name a slot has, after a loop variable's scope ended",
        def: "tile P = column(for divider in xs Header, when(c, divider))",
        extra: "slot divider : Int = 2\n",
        read: "slot.divider",
      },
      { place: "an `if` arm's alternate", def: "tile P = column(if c then Header else total)" },
      {
        place: "an arm, as a name a slot and a fn share",
        def: "tile P = column(when(c, both))",
        extra: "slot both : Int = 1\nfn both() -> Int = 1\n",
        read: "slot.both",
      },
      {
        place: "a container's positional argument, as a fn's capitalised name",
        def: "tile P = column(Twice)",
        extra: "fn Twice() -> Int = 2\n",
        read: "fn.Twice",
      },
    ])("is the value the checker reads in $place", ({ def, extra, read = "slot.total" }) => {
      const src = sourceOf(def, extra);
      const at = `7:${def.lastIndexOf(read.slice(read.indexOf(".") + 1)) + 1}`;
      expect(refsTo(src, def, read)).toEqual([`${read}@${at}`]);
      const valueAsTile = checkSource(src).filter((e) => e.code === "E0128");
      expect(valueAsTile.map((e) => `${e.pos.line}:${e.pos.col}`)).toEqual([at]);
    });

    // Each case lists every reference `tile.P` makes, so a misspelled `qname` cannot pass.
    it.each([
      {
        place: "a builtin's call, beside a slot of its name",
        def: "tile P = column(when(c, divider()))",
        extra: "slot divider : Int = 2\n",
        qname: "slot.divider",
        refs: ["slot.c@7:22"],
      },
      {
        place: "a builtin's prop block, beside a slot of its name",
        def: 'tile P = column(when(c, divider {id: "d"}))',
        extra: "slot divider : Int = 2\n",
        qname: "slot.divider",
        refs: ["slot.c@7:22"],
      },
      {
        place: "a builtin's name a theme has, which is no value",
        def: "tile P = column(when(c, divider))",
        extra: "theme divider = {}\n",
        qname: "theme.divider",
        refs: ["slot.c@7:22"],
      },
      {
        place: "a tile call where nothing is rendered, which is a tile only",
        def: "tile P = column(button(Twice))",
        extra: "fn Twice() -> Int = 2\n",
        qname: "fn.Twice",
        refs: [],
      },
      {
        place: "a handler's call with arguments in a container",
        def: "tile P = column(onClick=Twice(1))",
        extra: "fn Twice(n: Int) -> Int = 2\n",
        qname: "fn.Twice",
        refs: [],
      },
      {
        place: "a loop variable",
        def: "tile P = column(for total in xs total)",
        qname: "slot.total",
        refs: ["slot.xs@7:30"],
      },
      {
        place: "a match binding",
        def: "tile P = column(match pick with | Some(total) -> total | None -> Header)",
        qname: "slot.total",
        refs: ["slot.pick@7:23", "tile.Header@7:66"],
      },
    ])("records no $qname for $place", ({ def, extra, refs }) => {
      expect(refsOf(sourceOf(def, extra), "tile.P")).toEqual(refs);
    });

    it("follows a read inside the arguments of a value call in an arm", () => {
      // The checker reports the call and stops there, but `rename` has to rewrite `total` too.
      expect(refsOf(sourceOf("tile P = column(when(c, twice(total)))"), "tile.P")).toEqual([
        "slot.c@7:22",
        "fn.twice@7:25",
        "slot.total@7:31",
      ]);
    });

    it("is the program's tile of the name, beside a slot of it", () => {
      const src = sourceOf(
        "tile P = column(when(c, leaf))",
        'tile leaf = text("t")\nslot leaf : Text = ""\n',
      );
      expect(refsOf(src, "tile.P")).toEqual(["slot.c@7:22", "tile.leaf@7:25"]);
    });
  });

  describe("names that live outside an ordinary expression position", () => {
    it("resolves a link's prefetch prop to a reducer", () => {
      const src = `slot n : Int = 0
reducer load on=route.enter("/x") do= n := 1
tile Home = link(to="/x") {text: "go", prefetch: load}
`;
      expect(refsOf(src, "tile.Home")).toEqual(["reducer.load@3:50"]);
    });

    it("resolves a link's prefetch argument to a reducer", () => {
      const src = `slot n : Int = 0
reducer load on=route.enter("/x") do= n := 1
tile Home = link("go", to="/x", prefetch=load)
`;
      expect(refsOf(src, "tile.Home")).toEqual(["reducer.load@3:42"]);
    });

    it("resolves confirm's onYes / onNo to reducers", () => {
      const src = `slot n : Int = 0
reducer yes on=ui.click(B) do= n := 1
reducer ask on=ui.click(B) do= emit confirm({title: "t", message: "m", onYes: yes})
tile B = button(text="b")
`;
      expect(refsOf(src, "reducer.ask")).toEqual(["tile.B@3:25", "reducer.yes@3:79"]);
    });

    it("resolves them in app.init, in an emit whose id is kept and in expect.effects", () => {
      const call = `confirm({title: "t", onYes: yes, onNo: yes})`;
      const src = `reducer ask on=ui.click(B) do= asked := emit ${call}
app A caps=[] routes={} init=[${call}]
test t =
  reducer-test ask
    given  = {slots: {}, event: {type: ui.click, target: B}}
    expect = {effects: [${call}]}
reducer yes on=ui.click(B) do= n := 1
`;
      const named = (qname: string) =>
        refsOf(src, qname).filter((r) => r.startsWith("reducer.yes"));
      expect(named("reducer.ask")).toEqual(["reducer.yes@1:74", "reducer.yes@1:85"]);
      expect(named("app.A")).toEqual(["reducer.yes@2:59", "reducer.yes@2:70"]);
      expect(named("test.t")).toEqual(["reducer.yes@6:53", "reducer.yes@6:64"]);
    });

    it.each([
      ["an if", (a: string, b: string) => `if n > 0 then ${a} else ${b}`],
      ["a match", (a: string, b: string) => `match Some(n) with | Some(_) -> ${a} | None -> ${b}`],
      ["a let", (a: string, b: string) => `let yes = 1 in if n > yes then ${a} else ${b}`],
    ])("resolves them in each branch of %s", (_, branched) => {
      const src = `slot n : Int = 0
reducer yes on=ui.click(B) do= n := 1
reducer no  on=ui.click(B) do= n := 2
reducer ask on=ui.click(B) do= emit confirm(${branched('{title: "t", onYes: yes}', '{title: "t", onNo: no}')})
tile B = button(text="b")
`;
      const named = refsOf(src, "reducer.ask").map((r) => r.replace(/@.*/, ""));
      expect(named.filter((r) => r.startsWith("reducer."))).toEqual(["reducer.yes", "reducer.no"]);
    });

    it("resolves a motion prop, which is a string literal, at the name inside the quotes", () => {
      const src = `motion Spin = {from: {rotate: "0deg"}, to: {rotate: "360deg"}, duration: "1s"}
tile S = box() {motion: "Spin"}
`;
      expect(refsOf(src, "tile.S")).toEqual(["motion.Spin@2:26"]);
    });

    it("resolves a motion argument at the name inside the quotes, as the prop", () => {
      const src = `motion Spin = {from: {rotate: "0deg"}, to: {rotate: "360deg"}, duration: "1s"}
tile S = box(motion="Spin")
`;
      expect(refsOf(src, "tile.S")).toEqual(["motion.Spin@2:22"]);
    });

    it("resolves a link's prefetch written as a string literal at the name inside the quotes", () => {
      const src = `slot n : Int = 0
reducer load on=route.enter("/x") do= n := 1
tile Home = link(to="/x") {text: "go", prefetch: "load"}
`;
      expect(refsOf(src, "tile.Home")).toEqual(["reducer.load@3:51"]);
    });

    it("resolves a tile.mount lifecycle event at the tile name, not the pattern", () => {
      const src = `slot n : Int = 0
tile Panel = card(text("p"))
reducer on-panel on=tile.mount(Panel) do= n := 1
`;
      expect(refsOf(src, "reducer.on-panel")).toEqual(["tile.Panel@3:32", "slot.n@3:43"]);
    });

    it("resolves an app.init callee as an effect and never as a fn", () => {
      const src = `slot n : Int = 0
effect load cap=storage.read in=Unit out=Result(Option(Text), Text)
fn load(x: Int) -> Int = x + 1
reducer got on=load.ok($v, _) do= n := 1
tile App = column(text(load(n).show))
app A
    caps   = [storage.read]
    routes = {"/" -> App, "/404" -> App}
    init   = [load()]
`;
      expect(refsOf(src, "app.A")).toEqual(["tile.App@8:22", "tile.App@8:37", "effect.load@9:15"]);
    });

    it("resolves a capitalised app.init callee as the effect it names", () => {
      const src = `slot n : Int = 0
effect Audit cap=storage.read in=Int out=Result(Option(Text), Text)
reducer got on=Audit.ok($v, _) do= n := 1
tile App = column(text(n.show))
app A
    caps   = [storage.read]
    routes = {"/" -> App, "/404" -> App}
    init   = [Audit(n)]
`;
      expect(refsOf(src, "app.A")).toEqual([
        "tile.App@7:22",
        "tile.App@7:37",
        "effect.Audit@8:15",
        "slot.n@8:21",
      ]);
    });

    it("resolves run-reducer's argument inside a property-test invariant", () => {
      const src = `slot count : Int = 0
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="b")
test round-trips =
    property-test
        for-all   = {count: Int}
        given     = {slots: {count: count}, event: {type: ui.click, target: B}}
        invariant = run-reducer(inc).slots.count == count
`;
      expect(refsOf(src, "test.round-trips")).toContain("reducer.inc@8:33");
    });

    it("reads a call to a declared fn run-reducer as a call to the fn", () => {
      // A declared fn wins over the builtin of its name, so the argument is a value, not a reducer.
      const src = `slot count : Int = 0
fn run-reducer(x: Int) -> Int = x + 1
reducer inc on=ui.click(B) do= count := run-reducer(count)
tile B = button(text="b")
`;
      expect(refsOf(src, "reducer.inc")).toEqual([
        "tile.B@3:25",
        "slot.count@3:32",
        "fn.run-reducer@3:41",
        "slot.count@3:53",
      ]);
    });

    it("reads the chained `.run-reducer(r)` as no reducer once a fn has the name", () => {
      const src = `slot count : Int = 0
fn run-reducer(x: Int) -> Int = x + 1
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="b")
test chain =
    property-test
        for-all   = {n: Int}
        given     = {slots: {count: n}, event: {type: ui.click, target: B}}
        invariant = run-reducer(n).run-reducer(inc).slots.count >= 0
`;
      // The receiver is the fn's call, and `inc` is a value the walker finds no definition for.
      expect(refsOf(src, "test.chain")).toEqual([
        "slot.count@8:30",
        "tile.B@8:73",
        "fn.run-reducer@9:21",
      ]);
    });
  });

  describe("the app definition", () => {
    const app = (theme: string, extra: string) => `${extra}tile App = column(text("hi"))
reducer onUnauth on=app.start do= n := 1
slot n : Int = 0
app A
    caps   = [http.get]
    routes = {"/" -> App, "/404" -> App}
    init   = []
    theme  = ${theme}
    http   = {base-url: "/api", on-401: onUnauth}
`;

    it("names a theme definition the theme clause selects", () => {
      const src = app(
        "Light",
        `theme Light = {colors: {bg: "#fff"}}
`,
      );
      expect(refsOf(src, "app.A")).toContain("theme.Light@9:14");
    });

    it("names the slot the theme clause reads the name from", () => {
      const src = app(
        "themeName",
        `slot themeName : Text = "Light"
`,
      );
      expect(refsOf(src, "app.A")).toContain("slot.themeName@9:14");
    });

    it("names an app.http handler at the handler, not at the app", () => {
      const src = app(
        "Light",
        `theme Light = {colors: {bg: "#fff"}}
`,
      );
      expect(refsOf(src, "app.A")).toContain("reducer.onUnauth@10:41");
    });
  });

  describe("the test layer", () => {
    const src = `slot count : Int = 0
reducer inc on=ui.click(IncBtn) do= count := count + 1
tile IncBtn = button(text="+", onClick=inc)
test inc-increments =
    reducer-test inc
        given  = {slots: {count: 1}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: 2}, effects: []}
`;

    it("names the reducer it drives, at a rewritable position", () => {
      expect(refsOf(src, "test.inc-increments")).toContain("reducer.inc@5:18");
    });

    it("names the tile its event targets", () => {
      expect(refsOf(src, "test.inc-increments").filter((r) => r.startsWith("tile."))).toEqual([
        "tile.IncBtn@6:70",
      ]);
    });

    it("names the slots its given/expect blocks key on, at each key", () => {
      expect(refsOf(src, "test.inc-increments").filter((r) => r.startsWith("slot."))).toEqual([
        "slot.count@6:27",
        "slot.count@7:27",
      ]);
    });
  });

  // Where a fn and an effect share a name, a position read in the wrong namespace shows up as the
  // wrong layer rather than as nothing.
  describe("the names inside a test body", () => {
    const decls = `slot draft : Text = ""
slot items : List(Text) = []
effect persist cap=storage.write in=List(Text) out=Result(Int, Text) map-request={key: "k", value: $1}
effect shout cap=storage.write in=Text out=Result(Int, Text) map-request={key: "k", value: $1}
fn persist(x: List(Text)) -> List(Text) = x
fn shout(t: Text) -> Text = t + "!"
reducer add on=ui.submit(F) do= items := items.push(shout(draft))
tile F = form(input(bind=draft))
`;
    const src = `${decls}test t =
    reducer-test add
        given  = {slots: {draft: shout("x")}, event: {type: ui.submit, target: F}}
        expect = {effects: [persist(<slots.items>), persist]}
`;
    const named = (name: string, from = src) =>
      refsOf(from, "test.t").filter((r) => r.slice(r.indexOf(".") + 1).startsWith(`${name}@`));

    it("names an expect.effects entry as the effect, at its callee", () => {
      // A call and a bare name alike. Neither is the fn of the same name.
      expect(named("persist")).toEqual(["effect.persist@12:29", "effect.persist@12:53"]);
    });

    // A capitalised effect name parses as a variant, bare or called.
    it.each([
      { entry: "Audit", refs: ["effect.Audit@12:29"] },
      { entry: "Audit()", refs: ["effect.Audit@12:29"] },
      { entry: "Audit(<slots.items>)", refs: ["effect.Audit@12:29", "slot.items@12:42"] },
      { entry: 'Audit([shout("x")])', refs: ["effect.Audit@12:29", "fn.shout@12:36"] },
      { entry: "Some(<slots.items>)", refs: ["slot.items@12:41"] },
    ])("reads the entry $entry as $refs", ({ entry, refs }) => {
      const capitalised = `${decls.replace("effect shout", "effect Audit")}test t =
    reducer-test add
        given  = {event: {type: ui.submit, target: F}}
        expect = {effects: [${entry}]}
`;
      expect(refsOf(capitalised, "test.t").filter((r) => /^(effect|slot|fn)\./.test(r))).toEqual(
        refs,
      );
    });

    it("resolves a call in a given value as the fn it calls, at its callee", () => {
      expect(named("shout")).toEqual(["fn.shout@11:34"]);
    });

    it("names the slot a <slots.X> wildcard reads, at X", () => {
      expect(named("items")).toEqual(["slot.items@12:44"]);
    });

    it("names no slot for a wildcard outside a test, which reads nothing", () => {
      // E0109 there, and a sentinel once lowered. An edge would be a read, and
      // a slot initializer's slot edges are what E0304 reports.
      const src = `slot b : Int = 0
slot a : Int = <slots.b>
`;
      expect(refsOf(src, "slot.a")).toEqual([]);
      // E0003 aside, which only says the fixture has no app.
      expect(codesOf(src).filter((c) => c !== "E0003")).toEqual(["E0109"]);
    });

    it("reads only the expect's own `effects` section as a list of effects", () => {
      // `effects` here is a slot the expect asserts, and its value a call.
      const slotNamedEffects = `slot effects : List(Text) = []
${decls}test t =
    reducer-test add
        given  = {event: {type: ui.submit, target: F}}
        expect = {slots: {effects: [shout("x")]}}
`;
      expect(named("shout", slotNamedEffects)).toEqual(["fn.shout@13:37"]);
    });

    it("reads an `effects` key as a list of effects only in a kind whose expect has it", () => {
      // An episode-test's expect has no `effects` section, so the key is E0714
      // and nothing in it is read: not `persist` as the effect, not as the fn,
      // and not the slot in its argument. Its `slots-equal` is read.
      const episode = `${decls}test t =
    episode-test
        load   = "log.jsonl"
        mocks  = {}
        expect = {slots-equal: {items: []}, effects: [persist(items)]}
`;
      expect(refsOf(episode, "test.t")).toEqual(["slot.items@13:33"]);
      expect(codesOf(episode)).toContain("E0714");
    });

    // `delay` / `ok` / `err` / `ignore` are the mock's own vocabulary, even
    // with a fn or a slot of that name in scope; only the delay and the
    // payloads are expressions.
    describe("a mock", () => {
      const mockDecls = `slot n : Int = 0
slot ignore : Int = 0
effect persist cap=storage.write in=Int out=Result(Int, Text) map-request={key: "k", value: $1}
effect load cap=storage.read in=Unit out=Result(Option(Int), Text)
fn ok(x: Int) -> Int = x
fn err(x: Int) -> Int = x
fn delay(x: Int) -> Int = x
fn twice(x: Int) -> Int = x * 2
reducer inc on=ui.click(B) do= emit persist(n)
tile B = button(text="b", onClick=inc)
`;
      /** What the mock contributes: everything but the test's target and its event's. */
      const mockRefs = (from: string) =>
        refsOf(from, "test.t").filter((r) => !r.startsWith("reducer.") && !r.startsWith("tile."));

      it("in a reducer-test's given names its effect by key, and fns only in its values", () => {
        const src = `${mockDecls}test t =
    reducer-test inc
        given  = {mocks: {persist: delay(twice(5), ok(twice(1)))}, event: {type: ui.click, target: B}}
        expect = {effects: []}
`;
        expect(mockRefs(src)).toEqual(["effect.persist@13:27", "fn.twice@13:42", "fn.twice@13:55"]);
      });

      it("in an episode-test names its effect by key, and fns only in its values", () => {
        const src = `${mockDecls}test t =
    episode-test
        load   = "log.jsonl"
        mocks  = {persist: err(twice(1)), load: ignore}
        expect = {no-errors: true}
`;
        expect(mockRefs(src)).toEqual([
          "effect.persist@14:19",
          "fn.twice@14:32",
          "effect.load@14:43",
        ]);
      });
    });

    // A section name is a section only where the test's kind has it, at the
    // top of the `given` or `expect` it belongs to: one level down it is a
    // slot, or a field of a slot's value, like any other key.
    describe("section by section", () => {
      it("reads a slot named `mocks` as a slot, and the call in its value as a fn", () => {
        const src = `effect save cap=storage.write in=Int out=Result(Int, Text) map-request={key: "k", value: $1}
slot mocks : {save: Int} = {save: 0}
fn ok(x: Int) -> Int = x
reducer r on=ui.click(B) do= mocks := {save: mocks.save + 1}
tile B = button(text="b", onClick=r)
test t =
    reducer-test r
        given  = {slots: {mocks: {save: ok(1)}}, event: {type: ui.click, target: B}}
        expect = {slots: {mocks: {save: 2}}, effects: []}
`;
        expect(refsOf(src, "test.t")).toEqual([
          "reducer.r@7:18",
          "slot.mocks@8:27",
          "fn.ok@8:41",
          "tile.B@8:82",
          "slot.mocks@9:27",
        ]);
      });

      it("reads nothing under a key that names no section of the test's kind", () => {
        // `mocks` is a section of a reducer-test's given only. In its expect,
        // and in a property-test's given, it is E0714, and neither its key nor
        // its value is read.
        const decls = `effect save cap=storage.write in=Int out=Result(Int, Text) map-request={key: "k", value: $1}
slot n : Int = 0
fn twice(x: Int) -> Int = x * 2
reducer r on=ui.click(B) do= n := n + 1
tile B = button(text="b", onClick=r)
`;
        const inExpect = `${decls}test t =
    reducer-test r
        given  = {event: {type: ui.click, target: B}}
        expect = {slots: {n: 1}, mocks: {save: ok(twice(1))}}
`;
        expect(refsOf(inExpect, "test.t")).toEqual([
          "reducer.r@7:18",
          "tile.B@8:51",
          "slot.n@9:27",
        ]);
        const inPropertyGiven = `${decls}test t =
    property-test
        for-all   = {k: Int}
        given     = {slots: {n: k}, mocks: {save: ok(twice(1))}}
        invariant = run-reducer(r).slots.n == k + 1
`;
        expect(refsOf(inPropertyGiven, "test.t")).toEqual(["slot.n@9:30", "reducer.r@10:33"]);
        for (const src of [inExpect, inPropertyGiven]) expect(codesOf(src)).toContain("E0714");
      });

      it("reads an episode-test's `slots-equal` keys as slots, each at its key", () => {
        const src = `slot seen : Text = ""
fn root() -> Text = "/"
test replay =
    episode-test
        load   = "log.jsonl"
        mocks  = {}
        expect = {slots-equal: {seen: root()}, no-panics: true}
`;
        expect(refsOf(src, "test.replay")).toEqual(["slot.seen@7:33", "fn.root@7:39"]);
      });

      it("binds the `for-all` names in the given, as it does in the invariant", () => {
        // `size` is a fn and `total` a slot, and in this test both are the
        // generated values: neither is a reference where the test reads it.
        const src = `slot total : Int = 0
fn size(x: Int) -> Int = x
reducer r on=ui.click(B) do= total := total + 1
tile B = button(text="b", onClick=r)
test p =
    property-test
        for-all   = {size: Int where between(0, 5), total: Int}
        given     = {slots: {total: size + total}, event: {type: ui.click, target: B}}
        invariant = run-reducer(r).slots.total == size + total + 1
`;
        expect(refsOf(src, "test.p")).toEqual(["slot.total@8:30", "tile.B@8:84", "reducer.r@9:33"]);
      });

      it("reads a ui or timer event's `type` as no name, and its `target` as a tile only for a ui event", () => {
        // `ui` is a slot, and `ui.click` still names the event. A timer's
        // event is aimed at no tile, whatever its `target` says.
        const src = `slot ui : Int = 0
reducer r on=ui.click(B) do= ui := ui + 1
reducer tick on=timer(1s) do= ui := ui + 1
tile B = button(text="b", onClick=r)
test t =
    reducer-test r
        given  = {event: {type: ui.click, target: B}}
        expect = {slots: {ui: 1}}
test timed =
    reducer-test tick
        given  = {event: {type: timer, target: B}}
        expect = {slots: {ui: 1}}
`;
        expect(refsOf(src, "test.t")).toEqual(["reducer.r@6:18", "tile.B@7:51", "slot.ui@8:27"]);
        expect(refsOf(src, "test.timed")).toEqual(["reducer.tick@10:18", "slot.ui@12:27"]);
      });

      it("reads an effect outcome's `type` as the effect, at the effect's name", () => {
        // `persist` is a fn as well, and a capitalised effect's outcome parses as a field of a
        // variant: the trigger grammar names the effect either way.
        const src = `slot n : Int = 0
fn persist(x: Int) -> Int = x
effect persist cap=storage.write in=Int out=Result(Unit, Text) map-request={key: "k", value: $1}
effect Audit cap=storage.write in=Int out=Result(Unit, Text) map-request={key: "k", value: $1}
reducer saved on=persist.ok(_, _) do= n := 1
reducer audited on=Audit.err(_, _) do= n := 2
test ok =
    reducer-test saved
        given  = {event: {type: persist.ok}}
        expect = {slots: {n: 1}}
test err =
    reducer-test audited
        given  = {event: {type: Audit.err, el: "x"}}
        expect = {slots: {n: 2}}
`;
        expect(refsOf(src, "test.ok")).toEqual([
          "reducer.saved@8:18",
          "effect.persist@9:33",
          "slot.n@10:27",
        ]);
        expect(refsOf(src, "test.err")).toEqual([
          "reducer.audited@12:18",
          "effect.Audit@13:33",
          "slot.n@14:27",
        ]);
      });

      it("reads a tile lifecycle event's `type` as the tile it names, at the tile's name", () => {
        // An app or route event names no definition; the tile a tile event is about is one.
        const src = `slot n : Int = 0
reducer shown on=tile.mount(Card) do= n := 1
reducer crashed on=app.error do= n := 2
tile Card = text("card")
test mounted =
    reducer-test shown
        given  = {event: {type: tile.mount(Card)}}
        expect = {slots: {n: 1}}
test crashed =
    reducer-test crashed
        given  = {event: {type: app.error, message: "boom"}}
        expect = {slots: {n: 2}}
`;
        expect(refsOf(src, "test.mounted")).toEqual([
          "reducer.shown@6:18",
          "tile.Card@7:44",
          "slot.n@8:27",
        ]);
        expect(refsOf(src, "test.crashed")).toEqual(["reducer.crashed@10:18", "slot.n@12:27"]);
      });

      it("reads a `target` field inside a slot's value as the value it is", () => {
        // `Home` is a variant of `Screen` here, and a tile as well.
        const src = `type Screen = Home | Settings
slot nav : {target: Screen} = {target: Settings}
tile Home = text("home")
reducer go on=ui.click(B) do= nav := {target: Home}
tile B = button(text="b", onClick=go)
test t =
    reducer-test go
        given  = {event: {type: ui.click, target: B}}
        expect = {slots: {nav: {target: Home}}}
`;
        expect(refsOf(src, "test.t")).toEqual(["reducer.go@7:18", "tile.B@8:51", "slot.nav@9:27"]);
      });
    });

    // `{count}` is `{count: count}` written as one token: the key and its value
    // at once. Rewriting the token rewrites both.
    describe("a key written as its own value", () => {
      const decls = `slot count : Int = 0
effect ignore cap=storage.write in=Int out=Result(Unit, Text) map-request={key: "k", value: $1}
reducer inc on=ui.click(B) do= count := count + 1
tile B = button(text="b", onClick=inc)
`;

      it("is one reference, at the token, when the value is the same slot", () => {
        const src = `${decls}test t =
    reducer-test inc
        given  = {slots: {count}, event: {type: ui.click, target: B}}
        expect = {slots: {count: 1}}
`;
        expect(refsOf(src, "test.t")).toEqual([
          "reducer.inc@6:18",
          "slot.count@7:27",
          "tile.B@7:67",
          "slot.count@8:27",
        ]);
        expect(codesOf(src)).toEqual(["E0003"]);
      });

      it("has no position when the value is a `for-all` name", () => {
        // The token is the slot as the key and the generated value as the
        // value: rewritten for the slot, it would stop reading the generator.
        const src = `${decls}test p =
    property-test
        for-all   = {count: Int}
        given     = {slots: {count}, event: {type: ui.click, target: B}}
        invariant = run-reducer(inc).slots.count == count + 1
`;
        expect(refsOf(src, "test.p")).toEqual(["slot.count@-", "tile.B@8:70", "reducer.inc@9:33"]);
        expect(codesOf(src)).toEqual(["E0003"]);
      });

      it("is at the key when the value is written out, though it spells the same name", () => {
        // `{count: count}` is two tokens: the key is the slot, the value the
        // generated one, and a rewrite of the key leaves the value as it is.
        const src = `${decls}test p =
    property-test
        for-all   = {count: Int}
        given     = {slots: {count: count}, event: {type: ui.click, target: B}}
        invariant = run-reducer(inc).slots.count == count + 1
`;
        expect(refsOf(src, "test.p")).toEqual([
          "slot.count@8:30",
          "tile.B@8:77",
          "reducer.inc@9:33",
        ]);
      });

      it("has no position as a mock key, whose value is the mock's script", () => {
        // `{ignore}` mocks the effect `ignore` with the script `ignore`.
        const src = `${decls}test replay =
    episode-test
        load   = "log.jsonl"
        mocks  = {ignore}
        expect = {no-errors: true}
`;
        expect(refsOf(src, "test.replay")).toEqual(["effect.ignore@-"]);
        expect(codesOf(src)).toEqual(["E0003"]);
      });
    });
  });
});

describe("a reference's position", () => {
  // `rename` rewrites the text at each position and the content hash labels the token there, so
  // both rely on the source spelling the name exactly where its reference says.
  it("is where the source spells the name, in every example", () => {
    const misplaced: string[] = [];
    for (const file of allFiles()) {
      const source = readProgram(file);
      const lines = source.split("\n");
      const program = parse(lex(source));
      const index = buildDefIndex(program);
      for (const r of program.defs.flatMap((d) => referencesIn(d, index))) {
        if (!r.pos) continue;
        const at = lines[r.pos.line - 1]?.slice(r.pos.col - 1, r.pos.col - 1 + r.name.length);
        if (at !== r.name)
          misplaced.push(`${basename(file)} ${fmt(r)} reads ${JSON.stringify(at)}`);
      }
    }
    expect(misplaced).toEqual([]);
  });
});

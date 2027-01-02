import { compile } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { jsBinding } from "../src/codegen/context.ts";
import { RESERVED_BIND_NAMES } from "../src/reserved-binds.ts";
import { checkSource, codesOf, posOf, summariesOf } from "./helpers/diagnostics.ts";
import { LOADABLE, loadReducer } from "./helpers/module.ts";
import { withButtonApp, withRoot } from "./helpers/programs.ts";

function program(on: string, body: string): string {
  const usesEffect = on.startsWith("ping.");
  const effect = usesEffect
    ? `effect ping cap=http.get
            in=Unit
            out=Result(Text, HttpError)
            map-request={url: "/ping", decode: Decoder.Text}

`
    : "";
  return `slot seen  : Text = ""
slot after : Text = ""
slot flag  : Bool = true
slot total : Int  = 0

${effect}reducer subject
    on=${on}
    do= ${body}

tile Go   = button(text="go") {id: "a", variant: "b"}
tile Page = column(Go, text(seen))

app A
    caps   = [${usesEffect ? "http.get" : ""}]
    routes = {"/" -> Page, "/404" -> Page}
    init   = []
`;
}

async function apply(
  source: string,
  payload: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const reducer = await loadReducer(source, "subject");
  return reducer.apply({ seen: "", after: "" }, payload).slots;
}

/** What the `seen` slot holds after one application of `subject`. */
async function seenAfter(source: string, payload: Record<string, unknown> = {}): Promise<unknown> {
  return (await apply(source, payload)).seen;
}

const LOADS = { timeout: 30_000 } as const;

describe("a top-level `let` over a positional binding", () => {
  for (const name of RESERVED_BIND_NAMES.keys()) {
    it(`shadows ${name} instead of colliding with it`, LOADS, async () => {
      expect(
        await seenAfter(program("app.start", `let ${name} = "x"\n        seen := ${name}`)),
      ).toBe("x");
    });
  }

  it("leaves one declaration of each reserved name its body names", LOADS, async () => {
    const result = compile(
      program("ui.click(Go)", 'let $route = "x"\n        seen := $route + $el.id + $event.variant'),
      LOADABLE,
    );
    if (result.kind !== "ok") expect.fail(result.errors.map((e) => e.code).join("\n"));
    for (const name of RESERVED_BIND_NAMES.keys()) {
      expect(result.js.split(`const ${jsBinding(name)} =`).length - 1).toBe(1);
    }
  });
});

describe("a top-level `let` over a trigger's bind", () => {
  it("shadows the bind for the reads that follow it", LOADS, async () => {
    const src = program("ping.ok($m, _)", 'let $m = "shadow"\n        seen := $m');
    expect(await seenAfter(src, { $1: "payload" })).toBe("shadow");
  });

  it("leaves the reads before it reading the payload", LOADS, async () => {
    const src = program(
      "ping.ok($m, _)",
      'seen := $m\n        let $m = "shadow"\n        after := $m',
    );
    expect(await apply(src, { $1: "payload" })).toEqual({ seen: "payload", after: "shadow" });
  });

  it("evaluates its own right-hand side against the binding it shadows", LOADS, async () => {
    const src = program("ping.ok($m, _)", 'let $m = $m + "!"\n        seen := $m');
    expect(await seenAfter(src, { $1: "payload" })).toBe("payload!");
  });

  it("shadows a plain bind, not just a `$`-prefixed one", LOADS, async () => {
    const src = program("ping.ok(m, _)", 'let m = "shadow"\n        seen := m');
    expect(await seenAfter(src, { $1: "payload" })).toBe("shadow");
  });
});

describe("a top-level `let` over an earlier `let`", () => {
  it("shadows it for the reads that follow", LOADS, async () => {
    const src = program(
      "app.start",
      'let n = "first"\n        let n = "second"\n        seen := n',
    );
    expect(await seenAfter(src)).toBe("second");
  });

  it("reads the earlier one on its own right-hand side", LOADS, async () => {
    const src = program(
      "app.start",
      'let n = "first"\n        let n = n + "/second"\n        seen := n',
    );
    expect(await seenAfter(src)).toBe("first/second");
  });

  it("gives each `let` of a chain the value of the one before it", LOADS, async () => {
    const src = program(
      "app.start",
      `let s = "a"
        let s = s + "b"
        let s = s + "c"
        let s = s + "d"
        let s = s + "e"
        seen := s`,
    );
    expect(await seenAfter(src)).toBe("abcde");
  });

  it.each([
    {
      where: "in an arm in a loop, over the arm's bind and the loop's",
      body: `for a in ["x"] {
          match Some(a + "1") with
            | Some(a) -> { let a = a + "2"
                           let a = a + "3"
                           seen := a }
            | None    -> { () }
        }`,
      slots: { seen: "x123" },
    },
    {
      where: "in an `if`, over two outside it",
      body: `let a = "1"
        let a = a + "2"
        if flag then { let a = a + "3"
                       let a = a + "4"
                       seen := a } else { () }
        after := a`,
      slots: { seen: "1234", after: "12" },
    },
  ])("gives two `let`s of one name $where", LOADS, async ({ body, slots }) => {
    expect(await apply(program("app.start", body))).toEqual(slots);
  });
});

describe("the nested forms shadow as they always did", () => {
  it("binds a `for` over a name already in scope", LOADS, async () => {
    const src = program("ping.ok($m, _)", 'for $m in ["a", "b"]\n          seen := seen + $m');
    expect(await seenAfter(src, { $1: "payload" })).toBe("ab");
  });

  it("binds a match arm over a name already in scope", LOADS, async () => {
    const src = program(
      "ping.ok($m, _)",
      'match Some("arm") with\n          | Some($m) -> seen := $m\n          | None     -> seen := "none"',
    );
    expect(await seenAfter(src, { $1: "payload" })).toBe("arm");
  });

  it("binds a `let … in` expression over a name already in scope", LOADS, async () => {
    const src = program("ping.ok($m, _)", 'seen := let $m = "inner" in $m');
    expect(await seenAfter(src, { $1: "payload" })).toBe("inner");
  });

  it("evaluates a `let … in` right-hand side against the binding it shadows", LOADS, async () => {
    const src = program("ping.ok($m, _)", 'seen := let $m = $m + "!" in $m');
    expect(await seenAfter(src, { $1: "payload" })).toBe("payload!");
  });
});

describe("a shadow ends with the scope that declared it", () => {
  it("gives the name back after a `for` body", LOADS, async () => {
    const src = program("ping.ok($m, _)", 'for $m in ["a"] { seen := $m }\n        after := $m');
    expect(await apply(src, { $1: "payload" })).toEqual({ seen: "a", after: "payload" });
  });

  it("gives the name back after a match arm", LOADS, async () => {
    const src = program(
      "ping.ok($m, _)",
      'match Some("arm") with\n          | Some($m) -> { seen := $m }\n          | None     -> { seen := "none" }\n        after := $m',
    );
    expect(await apply(src, { $1: "payload" })).toEqual({ seen: "arm", after: "payload" });
  });

  it("gives the name back after a block", LOADS, async () => {
    const src = program(
      "ping.ok($m, _)",
      '{ let $m = "block"\n  seen := $m }\n        after := $m',
    );
    expect(await apply(src, { $1: "payload" })).toEqual({ seen: "block", after: "payload" });
  });

  it("keeps a top-level `let` visible to the nested scopes that follow it", LOADS, async () => {
    const src = program(
      "ping.ok($m, _)",
      'let $m = "shadow"\n        for x in ["a"]\n          seen := $m + x',
    );
    expect(await seenAfter(src, { $1: "payload" })).toBe("shadowa");
  });
});

describe("a binding declared inside a branch stays inside it", () => {
  it("gives the name back after an `if`", LOADS, async () => {
    const src = program(
      "app.start",
      'let n = "outer"\n        if flag then { let n = "inner"\n                       seen := n }\n                else { seen := "no" }\n        after := n',
    );
    expect(await apply(src)).toEqual({ seen: "inner", after: "outer" });
  });

  it("gives the name back after a catch-all match arm", LOADS, async () => {
    const src = program(
      "app.start",
      'let n = "outer"\n        match Some("some") with\n          | Some(v) -> { seen := v }\n          | _       -> { let n = "inner"\n                         seen := n }\n        after := n',
    );
    expect(await apply(src)).toEqual({ seen: "some", after: "outer" });
  });
});

function matching(body: string): string {
  return `type Pair = Both(Text, Text) | Neither

slot note : Text     = ""
slot p    : Pair     = Both("first", "second")
slot pair : Tuple(Text, Text) = ("a", "b")

reducer subject on=app.start
    do= ${body}

tile Page = column(text(note))

app A
    caps   = []
    routes = {"/" -> Page, "/404" -> Page}
    init   = []
`;
}

describe("a pattern's binds are peers, not a shadowing pair", () => {
  it("reports a name bound twice in one variant pattern", () => {
    expect(
      codesOf(
        matching(`match p with
          | Both(a, a) -> { note := a }
          | Neither    -> { note := "none" }`),
      ),
    ).toEqual(["E0122"]);
  });

  it("reports one bound twice across a tuple pattern's items", () => {
    expect(
      codesOf(
        matching(`match pair with
          | (dup, dup) -> { note := dup }`),
      ),
    ).toEqual(["E0122"]);
  });

  it("leaves `_` alone, however many times it is written", () => {
    expect(
      codesOf(
        matching(`match p with
          | Both(_, _) -> { note := "both" }
          | Neither    -> { note := "none" }`),
      ),
    ).toEqual([]);
  });

  it("leaves a bind that shadows a name outside the pattern alone", () => {
    expect(
      codesOf(
        matching(`let outer = "x"
        match p with
          | Both(outer, b) -> { note := outer + b }
          | Neither        -> { note := "none" }`),
      ),
    ).toEqual([]);
  });

  it("leaves two arms that bind the same name alone", () => {
    expect(
      codesOf(
        matching(`match p with
          | Both(a, _) -> { note := a }
          | Neither    -> { note := "none" }`),
      ),
    ).toEqual([]);
  });
});

function diagnostics(source: string): { code: string; name: string; at: string }[] {
  const lines = source.split("\n");
  return checkSource(source).map((e) => ({
    code: e.code,
    name: /"([^"]+)"/.exec(e.message)?.[1] ?? "",
    at: e.pos ? (lines[e.pos.line - 1]?.slice(e.pos.col - 1) ?? "") : "",
  }));
}

describe("the checker scopes each `if` branch as codegen does", () => {
  it("reports a branch-local `let` read after the `if` as E0103 at the read", () => {
    const src = program(
      "app.start",
      'if flag then { let n = "inner" } else { let n = "other" }\n        seen := n',
    );
    expect(diagnostics(src)).toEqual([{ code: "E0103", name: "n", at: "n" }]);
  });

  it("reports one declared in only one branch and read after the `if`", () => {
    const src = program(
      "app.start",
      'if flag then { let n = "inner" } else { () }\n        seen := n',
    );
    expect(diagnostics(src)).toEqual([{ code: "E0103", name: "n", at: "n" }]);
  });

  it("does not carry a `let` from the `then` branch into the `else` branch", () => {
    const src = program("app.start", 'if flag then { let n = "inner" } else { seen := n }');
    expect(diagnostics(src)).toEqual([{ code: "E0103", name: "n", at: "n }" }]);
  });
});

describe("a nested body's writes count as the reducer's (E0601)", () => {
  const BOTH_ARMS =
    "match Some(1) with\n          | Some(v) -> { total := v }\n          | None    -> { total := 0 }";

  it.each([
    [
      "both branches of an `if`",
      'if flag then { seen := "a" } else { seen := "b" }\n        seen := "c"',
    ],
    ["a `for` body", "for x in [1] { total := x }\n        total := 2"],
    ["both arms of a match", `${BOTH_ARMS}\n        total := 2`],
    ["a block", "{ total := 1 }\n        total := 2"],
    ["the statements before it", "total := 1\n        { total := 2 }"],
  ])("counts a slot written in %s as written after it", (_where, body) => {
    expect(codesOf(program("app.start", body))).toEqual(["E0601"]);
  });

  it.each([
    ["each branch of an `if`", 'if flag then { seen := "a" } else { seen := "b" }'],
    ["each arm of a match", BOTH_ARMS],
  ])("lets %s write the slot another one writes", (_where, body) => {
    expect(codesOf(program("app.start", body))).toEqual([]);
  });
});

describe("an E0103 for a name read outside its scope names the scope", () => {
  // A rename to a close name can type-check and read another value, so the diagnostic says which
  // scope holds the name: in `endedScope` (a read after it) or `laterScope` (a read before it) for
  // `kumiki fix`, in the message for the author.
  const undefinedNames = (source: string) =>
    checkSource(source)
      .filter((e) => e.code === "E0103")
      .map((e) => ({
        name: /"([^"]+)"/.exec(e.message)?.[1],
        endedScope: e.endedScope,
        laterScope: e.laterScope,
        declaredAt: /declared later, at (\d+:\d+)/.exec(e.message)?.[1],
        message: e.message,
      }));
  // Where each hint says the name was declared and the repair it gives, enough to tell every hint
  // from the others: a statement's from its expression twin, and a sibling's from an ended scope's.
  const LET_IN = 'by a "let … in", whose body ended before this read: move the read into that body';
  const REPAIR = {
    for: 'in a "for" loop, and a name carries no value out of a loop: move the read into the loop\'s body, or write the value to a slot there',
    if: 'in an "if" branch, which ended before this read: declare it once before the "if"',
    match: 'in a match arm, which ended before this read: declare it once before the "match"',
    block:
      'in a block, which ended before this read: move the "let" before the block, or the read into it',
    "if sibling": 'in the other branch of this "if": declare it once before the "if"',
    "match sibling": 'in another arm of this match: declare it once before the "match"',
    "let-in": `${LET_IN}, or bind it with a "let" statement where both reads see it`,
    "let-in around both reads": `${LET_IN}, or bind it with one "let … in" around both reads`,
    "let-in in a tile": `${LET_IN}, or move both reads into a tile that declares "in=" and pass it the value`,
    "let-in alone": `${LET_IN} (see`,
    "for-expr":
      "in a tile's \"for\", and a name carries no value out of a loop: move the read into the loop's body (see",
    "match-expr":
      'in an arm of a "match" expression, which ended before this read: move the read into that arm',
    "match-expr sibling":
      'in another arm of this "match" expression: move the read into the arm that declares it',
    "for later": 'in a "for" loop: move the read into the loop\'s body, after the declaration',
    "if later": 'in an "if" branch: move the read into that branch, after the declaration',
    "match later": "in a match arm: move the read into that arm, after the declaration",
    "block later": "in a block: move the read into that block, after the declaration",
    "let-in later":
      'by a "let … in": move the read into its body, or bind it with a "let" statement where both reads see it',
    "let-in later around both reads":
      'by a "let … in": move the read into its body, or bind it with one "let … in" around both reads',
    "let-in later in a tile":
      'by a "let … in": move the read into its body, or move both reads into a tile that declares "in=" and pass it the value',
    "let-in later alone": 'by a "let … in": move the read into its body (see',
    "for-expr later": "in a tile's \"for\": move the read into the loop's body (see",
    "match-expr later": 'in an arm of a "match" expression: move the read into that arm (see',
  } as const;
  type Hint = keyof typeof REPAIR;
  const hinted = (name: string, hint: Hint) => ({
    name,
    endedScope: hint.split(" ")[0],
    message: expect.stringContaining(REPAIR[hint]),
  });
  const pingLike = (name: string) =>
    `effect ${name} cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/ping", decode: Decoder.Text}`;
  /** The program with `tile` as its page's body, beside a reducer that reads nothing. */
  const page = (tile: string) => program("app.start", "()").replace("column(Go, text(seen))", tile);
  /** The program with `fn` declared beside its reducer. */
  const withFn = (fn: string) =>
    program("app.start", "()").replace("tile Page", `${fn}\n\ntile Page`);
  /** The program with `after` initialized to `init`. */
  const afterIs = (init: string) =>
    program("app.start", "()").replace('slot after : Text = ""', `slot after : Text = ${init}`);
  /** The program with `init` as its `app.init`, beside an effect `say` that takes a `Text`. */
  const initIs = (init: string) =>
    program("app.start", "()")
      .replace(
        "reducer subject",
        "effect say cap=http.get\n    in=Text\n    out=Result(Text, HttpError)\n    map-request={url: $1, decode: Decoder.Text}\n\nreducer subject",
      )
      .replace("caps   = []", "caps   = [http.get]")
      .replace("init   = []", `init   = ${init}`);
  /** The program with an `http` block of `fields`. */
  const httpIs = (fields: string) => `${program("app.start", "()")}    http   = {${fields}}\n`;
  /** The program with `effect` declared beside its reducer, granted the cap it uses. */
  const withEffect = (effect: string) =>
    program("app.start", "()")
      .replace("reducer subject", `${effect}\n\nreducer subject`)
      .replace("caps   = []", "caps   = [http.get]");
  /** The program with `test`, of the effects `ping` and `pong`, declared after it. */
  const withTest = (test: string) =>
    `${withEffect(`${pingLike("ping")}\n${pingLike("pong")}`)}\ntest probe =\n    ${test}\n`;

  it.each<{ reads: string; body: string; name: string; hint: Hint }>([
    {
      reads: "a loop variable after the loop",
      body: "for idx in [1] { () }\n        total := idx",
      name: "idx",
      hint: "for",
    },
    {
      reads: "a `let` a `for` body declared",
      body: "for x in [1] { let n = x }\n        total := n",
      name: "n",
      hint: "for",
    },
    {
      reads: "a loop variable read as a receiver",
      body: "for idx in [1] { () }\n        seen := idx.show",
      name: "idx",
      hint: "for",
    },
    {
      reads: "a `let` after the `if`",
      body: "if flag then { let n = 1 } else { () }\n        total := n",
      name: "n",
      hint: "if",
    },
    {
      reads: "a `let` after the block",
      body: "{ let n = 1 }\n        total := n",
      name: "n",
      hint: "block",
    },
    {
      reads: "a `let` the `else` branch declared",
      body: "if flag then { () } else { let n = 1 }\n        total := n",
      name: "n",
      hint: "if",
    },
    {
      reads: "a `let` the `then` branch declared, in the `else` branch",
      body: "if flag then { let n = 1 } else { total := n }",
      name: "n",
      hint: "if sibling",
    },
    {
      reads: "a pattern variable after the match",
      body: "match Some(1) with\n          | Some(v) -> { () }\n          | None    -> { () }\n        total := v",
      name: "v",
      hint: "match",
    },
    {
      reads: "a `let` a catch-all arm declared",
      body: "match Some(1) with\n          | Some(v) -> { () }\n          | _       -> { let n = 2 }\n        total := n",
      name: "n",
      hint: "match",
    },
    {
      reads: "a pattern variable in a later arm",
      body: "match Some(1) with\n          | Some(v) -> { () }\n          | None    -> { total := v }",
      name: "v",
      hint: "match sibling",
    },
    {
      reads: "a `let` of an `if` in a `for` body, after the `for`",
      body: "for x in [1] {\n          if flag then { let n = x } else { () }\n        }\n        total := n",
      name: "n",
      hint: "for",
    },
    {
      reads: "a `let` of an `if` in a `for` body, after the `if` in that body",
      body: "for x in [1] {\n          if flag then { let n = x } else { () }\n          total := n\n        }",
      name: "n",
      hint: "if",
    },
    {
      reads: "a pattern variable of a match in an `if` branch, after the `if`",
      body: "if flag then {\n          match Some(1) with\n            | Some(v) -> { () }\n            | None    -> { () }\n        } else { () }\n        total := v",
      name: "v",
      hint: "if",
    },
    {
      reads: "a name a body nested in a branch declared, later in that branch",
      body: "if flag then {\n          for i in [1] { () }\n          total := i\n        } else { () }",
      name: "i",
      hint: "for",
    },
    {
      reads: "a name two bodies declared, by the later one",
      body: "for idx in [1] { () }\n        if flag then { let idx = 2 } else { total := idx }",
      name: "idx",
      hint: "if sibling",
    },
    {
      // `seed` is one edit from the slot `seen`: a close name in scope silences the arithmetic
      // hint, not this one.
      reads: "a name one edit from a name in scope",
      body: 'for seed in ["a"] { () }\n        seen := seed',
      name: "seed",
      hint: "for",
    },
    {
      // The `else` branch's `n` shadows the loop variable and hands it back.
      reads: "a name two scopes that end together declare, naming the outer one",
      body: "for n in [1] { if flag then { () } else { let n = 2 } }\n        total := n",
      name: "n",
      hint: "for",
    },
  ])("names the body for $reads", ({ body, name, hint }) => {
    expect(undefinedNames(program("app.start", body))).toEqual([hinted(name, hint)]);
  });

  it.each<{ reads: string; source: string; name: string; hint: Hint }>([
    {
      reads: "a `let … in` name in a later statement",
      source: program("app.start", 'seen := let n = "a" in n\n        after := n'),
      name: "n",
      hint: "let-in",
    },
    {
      reads: "a `let … in` name, not a statement body around it",
      source: program("app.start", 'for x in [1] { seen := let n = "a" in n }\n        after := n'),
      name: "n",
      hint: "let-in",
    },
    {
      reads: "a `let … in` name after it in a `fn`",
      source: withFn("fn twice(x: Int) -> Int = (let n = x in n) + n"),
      name: "n",
      hint: "let-in around both reads",
    },
    {
      reads: "a `let … in` name in a slot initializer",
      source: afterIs('(let n = "a" in n) + n'),
      name: "n",
      hint: "let-in around both reads",
    },
    {
      reads: "a `let … in` name in a sibling argument of a tile",
      source: page('column(text(let n = "a" in n), text(n))'),
      name: "n",
      hint: "let-in in a tile",
    },
    {
      reads: "a `let … in` name in a later entry of `app.init`",
      source: initIs('[say(let n = "a" in n), say(n)]'),
      name: "n",
      hint: "let-in alone",
    },
    {
      reads: "a `let … in` name in a later field of the app's `http` block",
      source: httpIs('base-url: let host = "a" in host, credentials: host'),
      name: "host",
      hint: "let-in alone",
    },
    {
      reads: "a `let … in` name of a test's `given`, in its `expect`",
      source: withTest(
        "reducer-test subject\n        given  = {slots: {total: let k = 1 in k}}\n        expect = {slots: {total: k}}",
      ),
      name: "k",
      hint: "let-in alone",
    },
    {
      reads: "a `let … in` name of an episode-test's `mocks`, in its `expect`",
      source: withTest(
        'episode-test\n        load   = "probe.fixture.jsonl"\n        mocks  = {ping: ok(let m = "a" in m)}\n        expect = {slots-equal: {seen: m}, no-panics: true}',
      ),
      name: "m",
      hint: "let-in alone",
    },
    {
      // Following a statement's hint would move the read after the `let … in` still.
      reads: "a `let … in` name a statement before it in the body ended too",
      source: program(
        "app.start",
        'for x in [1] {\n          if flag then { let n = "b" } else { () }\n          seen := let n = "a" in n\n        }\n        after := n',
      ),
      name: "n",
      hint: "let-in",
    },
    {
      reads: "a `match` expression's arm variable in a later statement",
      source: program(
        "app.start",
        'seen := match Some("a") with | Some(v) -> v | None -> ""\n        after := v',
      ),
      name: "v",
      hint: "match-expr",
    },
    {
      reads: "a `match` expression's arm variable in a later arm",
      source: program("app.start", 'seen := match Some("a") with | Some(v) -> v | None -> v'),
      name: "v",
      hint: "match-expr sibling",
    },
    {
      reads: "a `match` expression's arm variable after it in a `fn`",
      source: withFn(
        "fn pick(o: Option(Int)) -> Int = (match o with | Some(v) -> v | None -> 0) + v",
      ),
      name: "v",
      hint: "match-expr",
    },
    {
      reads: "a `match` expression's arm variable in a later arm, in a slot initializer",
      source: afterIs('match Some("a") with | Some(v) -> v | None -> v'),
      name: "v",
      hint: "match-expr sibling",
    },
    {
      reads: "a `match` expression's arm variable after it in a slot initializer",
      source: afterIs('(match Some("a") with | Some(v) -> v | None -> "") + v'),
      name: "v",
      hint: "match-expr",
    },
    {
      reads: "a value `match`'s arm variable in a sibling argument of a tile",
      source: page('column(text(match Some("a") with | Some(v) -> v | None -> ""), text(v))'),
      name: "v",
      hint: "match-expr",
    },
    {
      reads: "a tile `for` variable in a sibling",
      source: page("column(for idx in [1] text(idx.show), text(idx.show))"),
      name: "idx",
      hint: "for-expr",
    },
    {
      reads: "a tile `match` arm's variable in a sibling",
      source: page(
        'column(match Some(1) with | Some(v) -> text(v.show) | None -> text("none"), text(v.show))',
      ),
      name: "v",
      hint: "match-expr",
    },
    {
      reads: "a tile `match` arm's variable in a later arm",
      source: page("column(match Some(1) with | Some(v) -> text(v.show) | None -> text(v.show))"),
      name: "v",
      hint: "match-expr sibling",
    },
  ])("names the expression for $reads", ({ source, name, hint }) => {
    expect(undefinedNames(source)).toEqual([hinted(name, hint)]);
  });

  it("keeps the message of a misspelling beside a sibling's read", () => {
    const src = page("column(for idx in [1] text(idx.show), text(idx.show), text(sen))");
    expect(undefinedNames(src)).toEqual([
      hinted("idx", "for-expr"),
      { name: "sen", endedScope: undefined, message: 'Reference to undefined name "sen"' },
    ]);
  });

  it.each([
    {
      case: "a misspelling no body declared",
      source: program("app.start", "for x in [1] { () }\n        total := totl"),
      name: "totl",
    },
    {
      case: "a body's name read in another reducer",
      source: program("app.start", "for idx in [1] { () }").replace(
        "tile Page",
        "reducer other on=app.stop do= total := idx\n\ntile Page",
      ),
      name: "idx",
    },
    {
      case: "an expression's name read in another tile",
      source: page("column(for idx in [1] text(idx.show))").replace(
        "app A",
        "tile Other = text(idx.show)\n\napp A",
      ),
      name: "idx",
    },
    {
      case: "a later definition's name read in an earlier one",
      source: page("column(for idx in [1] text(idx.show))").replace(
        "tile Page",
        "tile Other = text(idx.show)\n\ntile Page",
      ),
      name: "idx",
    },
  ])("keeps the plain message for $case", ({ source, name }) => {
    expect(undefinedNames(source)).toEqual([
      { name, endedScope: undefined, message: `Reference to undefined name "${name}"` },
    ]);
  });

  it("names no scope for a binding the expression's own scope took from around it", () => {
    // The fragment binds `$1`, and the `let … in` inside it sees that `$1` as well as its `n`.
    const src = program(
      "app.start",
      'seen := ["a"].map(let n = $1 in n).head.get-or("")\n        after := $1',
    );
    expect(checkSource(src).map((e) => e.endedScope)).toEqual([undefined]);
  });

  it.each([
    [
      "an outer `let` a `let … in` shadowed",
      program("app.start", 'let n = 1\n        seen := let n = "a" in n\n        total := n'),
    ],
    [
      "a `fn` parameter a `let … in` shadowed",
      withFn("fn twice(n: Int) -> Int = (let n = 2 in n) + n"),
    ],
    [
      "a tile `for` variable a nested `for` over the same name shadowed",
      page("column(for idx in [1] column(for idx in [2] text(idx.show), text(idx.show)))"),
    ],
    [
      "a slot named like a tile `for` variable",
      page("column(for total in [1] text(total.show), text(total.show))"),
    ],
    [
      "a slot named like a `let … in` name",
      program("app.start", 'seen := let total = "a" in total\n        after := total.show'),
    ],
    [
      "a slot named like a `match` expression's arm variable",
      program(
        "app.start",
        'seen := match Some("a") with | Some(total) -> total | None -> ""\n        after := total.show',
      ),
    ],
  ])("still reads %s after the expression", (_case, src) => {
    expect(summariesOf(src)).toEqual([]);
  });

  it("accepts the hinted repair: a `let` statement both reads see binds the value", () => {
    const src = program(
      "app.start",
      'let n = "a"\n        for x in [1] {\n          if flag then { let n = "b" } else { () }\n          seen := n\n        }\n        after := n',
    );
    expect(summariesOf(src)).toEqual([]);
  });

  it("reads the slot a branch's `let` shadowed once the branch ends", () => {
    const src = program(
      "app.start",
      "if flag then { let total = 5\n                       seen := total.show } else { () }\n        total := total + 1",
    );
    expect(codesOf(src)).toEqual([]);
  });

  describe("before the scope that declares it", () => {
    /** A read ahead of the scope `declaration` opens in `source`, whose message says where. */
    const ahead = (source: string, name: string, hint: Hint, declaration: string) => {
      const at = posOf(source, declaration);
      return {
        name,
        laterScope: hint.split(" ")[0],
        declaredAt: `${at.line}:${at.col}`,
        message: expect.stringContaining(REPAIR[hint]),
      };
    };
    const plain = (name: string) => ({
      name,
      endedScope: undefined,
      laterScope: undefined,
      message: `Reference to undefined name "${name}"`,
    });

    type Ahead = { reads: string; source: string; name: string; hint: Hint; declaration: string };
    // `declaration` starts where the message says the name is declared: at the name, or at the
    // variant pattern that binds it.
    it.each<Ahead>([
      {
        reads: "a loop variable before the loop",
        source: program("app.start", "total := idx\n        for idx in [1] { () }"),
        name: "idx",
        hint: "for later",
        declaration: "idx in [1]",
      },
      {
        reads: "a `let` a `for` body declares",
        source: program("app.start", "total := n\n        for x in [1] { let n = x }"),
        name: "n",
        hint: "for later",
        declaration: "n = x }",
      },
      {
        reads: "a `let` before the `if`",
        source: program("app.start", "total := n\n        if flag then { let n = 1 } else { () }"),
        name: "n",
        hint: "if later",
        declaration: "n = 1 }",
      },
      {
        reads: "a `let` before the block",
        source: program("app.start", "total := n\n        { let n = 1 }"),
        name: "n",
        hint: "block later",
        declaration: "n = 1 }",
      },
      {
        reads: "a `let` in the branch before it",
        source: program("app.start", "if flag then { total := n } else { let n = 1 }"),
        name: "n",
        hint: "if later",
        declaration: "n = 1 }",
      },
      {
        reads: "a `let` in a branch, in the `if`'s condition",
        source: program("app.start", "if n then { let n = true } else { () }"),
        name: "n",
        hint: "if later",
        declaration: "n = true }",
      },
      {
        reads: "a pattern variable before the match",
        source: program(
          "app.start",
          "total := v\n        match Some(1) with\n          | Some(v) -> { () }\n          | None    -> { () }",
        ),
        name: "v",
        hint: "match later",
        declaration: "Some(v)",
      },
      {
        reads: "a pattern variable in an earlier arm",
        source: program(
          "app.start",
          "match Some(1) with\n          | None    -> { total := v }\n          | Some(v) -> { () }",
        ),
        name: "v",
        hint: "match later",
        declaration: "Some(v)",
      },
      {
        reads: "a `let` a match arm's body declares",
        source: program(
          "app.start",
          "total := n\n        match Some(1) with\n          | Some(v) -> { let n = v }\n          | None    -> { () }",
        ),
        name: "n",
        hint: "match later",
        declaration: "n = v }",
      },
      {
        reads: "a `let` in an arm, in the `match`'s scrutinee",
        source: program(
          "app.start",
          "match n with\n          | Some(v) -> { let n = Some(1) }\n          | None    -> { () }",
        ),
        name: "n",
        hint: "match later",
        declaration: "n = Some(1) }",
      },
      {
        reads: "a `let … in` name in an earlier statement",
        source: program("app.start", 'after := n\n        seen := let n = "a" in n'),
        name: "n",
        hint: "let-in later",
        declaration: 'n = "a"',
      },
      {
        reads: "a `match` expression's arm variable in an earlier statement",
        source: program(
          "app.start",
          'after := v\n        seen := match Some("a") with | Some(v) -> v | None -> ""',
        ),
        name: "v",
        hint: "match-expr later",
        declaration: "Some(v)",
      },
      {
        reads: "a `match` expression's arm variable in an earlier arm",
        source: program("app.start", 'seen := match Some("a") with | None -> v | Some(v) -> v'),
        name: "v",
        hint: "match-expr later",
        declaration: "Some(v)",
      },
      {
        reads: "a tile `for` variable in an earlier sibling",
        source: page("column(text(idx.show), for idx in [1] text(idx.show))"),
        name: "idx",
        hint: "for-expr later",
        declaration: "idx in [1]",
      },
      {
        // A bare name in tile position is read as a tile call, and `Iten` is one edit from it.
        reads: "a tile `for` variable named alone in tile position, in an earlier sibling",
        source: page('column(when(flag, item), for item in ["a"] text(item))').replace(
          "tile Page",
          'tile Iten = text("x")\n\ntile Page',
        ),
        name: "item",
        hint: "for-expr later",
        declaration: 'item in ["a"]',
      },
      {
        reads: "a tile `for` variable of a `when`, in an earlier sibling",
        source: page("column(text(idx.show), when(flag, for idx in [1] text(idx.show)))"),
        name: "idx",
        hint: "for-expr later",
        declaration: "idx in [1]",
      },
      {
        reads: "a tile `for` variable of a tile `if`'s `then`, in an earlier sibling",
        source: page(
          'column(text(idx.show), if flag then for idx in [1] text(idx.show) else text("none"))',
        ),
        name: "idx",
        hint: "for-expr later",
        declaration: "idx in [1]",
      },
      {
        reads: "a tile `for` variable of a tile `if`'s `else`, in an earlier sibling",
        source: page(
          'column(text(idx.show), if flag then text("none") else for idx in [1] text(idx.show))',
        ),
        name: "idx",
        hint: "for-expr later",
        declaration: "idx in [1]",
      },
      {
        reads: "a tile `match` arm's variable in an earlier sibling",
        source: page(
          'column(text(v.show), match Some(1) with | Some(v) -> text(v.show) | None -> text("none"))',
        ),
        name: "v",
        hint: "match-expr later",
        declaration: "Some(v)",
      },
      {
        reads: "a `let` of the innermost scope, nested in a later one",
        source: program(
          "app.start",
          "total := n\n        for x in [1] {\n          if flag then { let n = x } else { () }\n        }",
        ),
        name: "n",
        hint: "if later",
        declaration: "n = x }",
      },
      {
        // A read moved into the loop's body sees the loop's `k`.
        reads:
          "a name a `for` and a `let` in its body declare, naming the `for`, which begins first",
        source: program(
          "app.start",
          "total := k\n        for k in [1] {\n          if flag then { let k = 2 } else { () }\n        }",
        ),
        name: "k",
        hint: "for later",
        declaration: "k in [1]",
      },
      {
        reads: "a name two `let`s of one body declare, naming the earlier",
        source: program(
          "app.start",
          "total := n\n        if flag then { let n = 1\n                       let n = 2 } else { () }",
        ),
        name: "n",
        hint: "if later",
        declaration: "n = 1",
      },
    ])("names the scope for $reads", ({ source, name, hint, declaration }) => {
      expect(undefinedNames(source)).toEqual([ahead(source, name, hint, declaration)]);
    });

    const EFFECT = "cap=http.post out=Result(Text, HttpError)";
    const EPISODE = 'episode-test\n        load   = "probe.fixture.jsonl"';
    // Each definition builds the table its check reads from its own expressions.
    it.each<Omit<Ahead, "reads"> & { place: string }>([
      {
        place: "a `fn`",
        source: withFn("fn twice(x: Int) -> Int = n + (let n = x in n)"),
        name: "n",
        hint: "let-in later around both reads",
        declaration: "n = x in",
      },
      {
        place: "a slot initializer",
        source: afterIs('n + (let n = "a" in n)'),
        name: "n",
        hint: "let-in later around both reads",
        declaration: 'n = "a"',
      },
      {
        place: "`app.init`",
        source: initIs('[say(n), say(let n = "a" in n)]'),
        name: "n",
        hint: "let-in later alone",
        declaration: 'n = "a"',
      },
      {
        place: "the app's `http` block",
        source: httpIs('base-url: host, credentials: let host = "same-origin" in host'),
        name: "host",
        hint: "let-in later alone",
        declaration: 'host = "same',
      },
      {
        place: "the `map-request` of an effect that declares `in=Unit`",
        source: withEffect(
          `effect probe ${EFFECT} in=Unit map-request={url: n, body: let n = "info" in n}`,
        ),
        name: "n",
        hint: "let-in later around both reads",
        declaration: 'n = "info"',
      },
      {
        place: "the `map-request` of an effect that declares `in=Text`",
        source: withEffect(
          `effect probe ${EFFECT} in=Text map-request={url: n, body: let n = $1 in n}`,
        ),
        name: "n",
        hint: "let-in later around both reads",
        declaration: "n = $1",
      },
      {
        place: "an effect's policy key",
        source: withEffect(
          `effect probe ${EFFECT} in=Text map-request={url: $1, decode: Decoder.Text} policy=latest-per-key(k + (let k = $1 in k))`,
        ),
        name: "k",
        hint: "let-in later around both reads",
        declaration: "k = $1",
      },
      {
        place: "a tile-test's expected tree",
        source: withTest(
          'tile-test Page\n        given  = {slots: {}}\n        expect = column(text(v), text(let v = "a" in v))',
        ),
        name: "v",
        hint: "let-in later in a tile",
        declaration: 'v = "a"',
      },
      {
        place: "a test's `given`",
        source: withTest(
          'reducer-test subject\n        given  = {slots: {after: g, seen: let g = "a" in g}}\n        expect = {slots: {total: 1}}',
        ),
        name: "g",
        hint: "let-in later alone",
        declaration: 'g = "a"',
      },
      {
        place: "a test's `expect`, read in its `given`",
        source: withTest(
          "reducer-test subject\n        given  = {slots: {total: k}}\n        expect = {slots: {total: let k = 1 in k}}",
        ),
        name: "k",
        hint: "let-in later alone",
        declaration: "k = 1 in",
      },
      {
        place: "a property-test's `invariant`",
        source: withTest(
          "property-test\n        for-all   = {k: Int}\n        given     = {slots: {total: k}}\n        invariant = m == (let m = k in m)",
        ),
        name: "m",
        hint: "let-in later alone",
        declaration: "m = k in",
      },
      {
        place: "an episode-test's `mocks`",
        source: withTest(
          `${EPISODE}\n        mocks  = {ping: ok(m), pong: ok(let m = "a" in m)}\n        expect = {no-panics: true}`,
        ),
        name: "m",
        hint: "let-in later alone",
        declaration: 'm = "a"',
      },
      {
        place: "an episode-test's `expect`, read in its `mocks`",
        source: withTest(
          `${EPISODE}\n        mocks  = {ping: ok(m)}\n        expect = {slots-equal: {seen: let m = "a" in m}, no-panics: true}`,
        ),
        name: "m",
        hint: "let-in later alone",
        declaration: 'm = "a"',
      },
    ])("names the scope for a read before it in $place", ({ source, name, hint, declaration }) => {
      expect(undefinedNames(source)).toEqual([ahead(source, name, hint, declaration)]);
    });

    // Each read is in the declaration's own right-hand side, or in the body that declares the
    // name ahead of its `let`: the name is not in scope there yet, and is not declared later.
    it.each([
      [
        "ahead of its `let` in the same body",
        program("app.start", "for x in [1] { total := n\n                       let n = 1 }"),
        "n",
      ],
      [
        "in the index of a write ahead of its `let` in the same body",
        program(
          "app.start",
          "for x in [1] { rows[n].f := 1\n                       let n = 2 }",
        ).replace(
          "slot total : Int  = 0",
          "slot total : Int  = 0\nslot rows  : List({f: Int}) = []",
        ),
        "n",
      ],
      ["in a `for`'s own list", program("app.start", "for idx in [idx] { () }"), "idx"],
      ["in a tile `for`'s own list", page("column(for idx in [idx] text(idx.show))"), "idx"],
      ["in a `let … in`'s own value", program("app.start", "seen := let n = n in n"), "n"],
      [
        "in the scrutinee its arms' patterns bind from",
        program(
          "app.start",
          "match v with\n          | Some(v) -> { total := v }\n          | None    -> { () }",
        ),
        "v",
      ],
      [
        "in a `match` expression's scrutinee its arms' patterns bind from",
        program("app.start", 'seen := match v with | Some(v) -> v | None -> ""'),
        "v",
      ],
      [
        "in a tile `match`'s scrutinee its arms' patterns bind from",
        page('column(match v with | Some(v) -> text(v) | None -> text("none"))'),
        "v",
      ],
    ])("names no scope for a read %s", (_where, source, name) => {
      expect(undefinedNames(source)).toEqual([plain(name)]);
    });

    it("names the scope that ended when another declares the name later", () => {
      const src = program(
        "app.start",
        "for idx in [1] { () }\n        total := idx\n        for idx in [2] { () }",
      );
      expect(undefinedNames(src)).toEqual([hinted("idx", "for")]);
    });

    it("keeps the message of a misspelling beside it", () => {
      const src = program(
        "app.start",
        "total := idx\n        seen := sen\n        for idx in [1] { () }",
      );
      expect(undefinedNames(src)).toEqual([
        ahead(src, "idx", "for later", "idx in [1]"),
        plain("sen"),
      ]);
    });

    it("reads the slot of the same name before a scope that shadows it", () => {
      const src = page('column(text(seen), for seen in ["a"] text(seen))');
      expect(codesOf(src)).toEqual([]);
    });
  });
});

describe("a branch's `let` leaves the type of the name after the `if` alone", () => {
  const shadowed = (write: string): string =>
    program(
      "app.start",
      `let n = 5\n        if flag then { let n = "s"\n                       seen := n }\n                else { () }\n        ${write}`,
    );

  it("accepts the outer Int written to an Int slot after the `if`", LOADS, async () => {
    const src = shadowed("total := n");
    expect(codesOf(src)).toEqual([]);
    expect(await apply(src)).toMatchObject({ seen: "s", total: 5 });
  });

  it("reports the outer Int written to a Text slot after the `if` as E0201", () => {
    expect(diagnostics(shadowed("after := n")).map((d) => d.code)).toEqual(["E0201"]);
  });

  it("ends a branch's `$route` shadow with the branch (E0119)", () => {
    const src = program(
      "app.start",
      'if flag then { let $route = "x"\n                       seen := $route }\n                else { () }\n        after := $route',
    );
    expect(codesOf(src)).toEqual(["E0119"]);
  });
});

describe("a bind with no type of its own, over a slot of its name", () => {
  // A `.fold` that starts from `{}` answers no type, and a `log.write` effect's failure is not
  // typed from its `out=`, so each `name` / `key` below is a bind with no type, over the slot
  // `name : Text` / `key : Text`. Each row reads it into an `Int` slot and a `Text` one: a bind
  // that took the slot's `Text` is reported at the first, and one that has a type of its own at
  // the second.
  const SLOTS = `slot n    : Int       = 0
slot t    : Text      = ""
slot name : Text      = ""
slot key  : Text      = ""
slot xs   : List(Int) = []
effect e cap=log.write in=Unit out=Result(Unit, Text)`;
  const summaries = (defs: string) =>
    summariesOf(withButtonApp(`${SLOTS}\n${defs}`, { caps: "log.write" }));
  const onClick = (body: string) => `reducer r on=ui.click(B) do= ${body}`;

  it.each([
    [
      "a `let … in`",
      onClick(`n := let name = {v: xs}["v" + ""] in name
    t := let name = {v: xs}["v" + ""] in name`),
    ],
    [
      "a `let` statement",
      onClick(`let name = {v: xs}["v" + ""]
    n := name
    t := name`),
    ],
    [
      "a `for`",
      onClick(`for name in {v: xs}["v" + ""] {
      n := name
      t := name
    }`),
    ],
    [
      "a match arm",
      onClick(`n := match {v: xs}["v" + ""].head with | Some(name) -> name | None -> n
    t := match {v: xs}["v" + ""].head with | Some(name) -> name | None -> t`),
    ],
    [
      "an effect trigger's failure",
      `reducer r on=e.err(key, _) do= n := key
    t := key`,
    ],
    ["a `for` in a tile", 'tile T = column(for name in {v: xs}["v" + ""] text(name.size.show))'],
  ])("reports nothing when %s binds it", (_, defs) => {
    expect(summaries(defs)).toEqual([]);
  });

  it("is no receiver of the slot's type, so a member `Text` lacks is not E0108", () => {
    const defs = "reducer r on=ui.click(_) do= t := (let name = $event in name).size.show";
    expect(summaries(defs)).toEqual([]);
  });

  it.each([
    [
      "a `let … in`",
      onClick(`t := let name = {v: xs}["v" + ""] in name
    n := name`),
      "E0201 Expected Int but got Text",
    ],
    [
      "a `for`",
      onClick(`for name in {v: xs}["v" + ""] {
      t := name
    }
    n := name`),
      "E0201 Expected Int but got Text",
    ],
    [
      "a tile's `for`",
      `tile T = column(for name in {v: xs}["v" + ""] text("x"), text(name.size.show))`,
      'E0108 Type "Text" has no member ".size" — it is a member of Map / Set; did you mean ".length"?',
    ],
  ])("reads the slot again once %s ends", (_, defs, expected) => {
    expect(summaries(defs)).toEqual([expected]);
  });
});

describe("a `bind=` root that a local shadows", () => {
  // The lowering writes a bind's root slot whatever shadows it, so the checker refuses a local
  // root whether or not the local has a type; its type is never what the bind is checked by.
  it.each([
    ["input", "no type", "slot draft : List(Int) = []", "draft", '{v: xs}["v" + ""]'],
    ["input", "a type", "slot draft : List(Int) = []", "draft", "ys"],
    ["check", "no type", 'slot flag : Text = ""', "flag", '{v: xs}["v" + ""]'],
    ["check", "a type", 'slot flag : Text = ""', "flag", "bs"],
    ["editable", "no type", "slot id : EffectId = EffectId.none", "id", '{v: xs}["v" + ""]'],
    ["editable", "a type", "slot id : EffectId = EffectId.none", "id", "ys"],
  ])("is E0229 on %s, for a `for` variable with %s", (control, _, slot, name, list) => {
    const defs = `${slot}
slot xs : List(Int)  = [1]
slot ys : List(Text) = ["a"]
slot bs : List(Bool) = [true]
tile R = column(for ${name} in ${list} ${control}(bind=${name}))`;
    expect(codesOf(withRoot("R", defs))).toEqual(["E0229"]);
  });
});

describe("a body that declares one name thousands of times", () => {
  const CALL = 'text(xs.map($1 + "b").join(","))';
  const lowered = (calls: number): string =>
    withRoot(
      "R",
      `slot xs : List(Text) = ["a"]\ntile R = column(${Array(calls).fill(CALL).join(", ")})`,
    );

  it("is lowered in time that grows with their number, not its square", () => {
    const [one, eight] = [lowered(500), lowered(4000)];
    const timed = (source: string): number => {
      const start = performance.now();
      expect(compile(source, { runtimeSpecifier: "./runtime.js" }).kind).toBe("ok");
      return performance.now() - start;
    };
    timed(one);
    let short = Number.POSITIVE_INFINITY;
    let long = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 3; i += 1) {
      short = Math.min(short, timed(one));
      long = Math.min(long, timed(eight));
    }
    expect(long).toBeLessThan(Math.max(24 * short, 500));
  }, 60_000);
});

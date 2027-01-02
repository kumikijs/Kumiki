import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";

const DEFS = `type User  = {name: Text, nick: Option(Text), boss: Option(Text)}
type Todo  = {title: Text, due: Option(Time)}
type Score = Some(Int) | None
slot o     : Option(Text)           = None
slot p     : Option(Text)           = None
slot user  : Option(User)           = None
slot saved : Result(Int, Text)      = Err("none yet")
slot score : Score                  = None
slot todos : List(Todo)             = []
slot byId  : Map(Text, Option(Int)) = {}
slot id    : Text                   = ""
slot open  : Bool                   = false
reducer fill on=app.start do=
    o     := p
    user  := user.map($1)
    score := None
    saved := saved.map($1 + 1)
    byId  := {}
`;

const program = (defs: string, routes = `{"/" -> Home}`) =>
  `${DEFS}${defs}
app A caps=[] routes=${routes} init=[]`;

/** What is reported of each `.get`: where it stands, and the value that may be empty there. */
const reported = (source: string) =>
  pointedDiagnosticsOf(source).map(({ code, message, text }) => ({
    code,
    at: text.match(/^\S*\.get(-err)?/)?.[0],
    while: message.match(/^Drawing (".*?" panics while .*? is (?:None|Err|Ok)):/)?.[1],
  }));

const home = (body: string, defs = "") => program(`${defs}\ntile Home = ${body}`);

describe("a `.get` that a tile draws", () => {
  it("says what the value is when it panics, and what to write", () => {
    expect(pointedDiagnosticsOf(home("text(o.get)"))).toEqual([
      expect.objectContaining({
        code: "W0238",
        message:
          'Drawing "Home" panics while o is None: "o.get" needs a match on o, a check of o.is-some around it, or o.get-or(…) in its place',
      }),
    ]);
  });

  it.each([
    ["an argument", "text(o.get)", "o.get", "o is None"],
    ["a call with parentheses", "text(o.get())", "o.get", "o is None"],
    ["a prop", 'text("a") {color: o.get}', "o.get", "o is None"],
    ["a condition", 'when(o.get == "a", text("a"))', "o.get", "o is None"],
    ["an unrelated check", "when(open, text(o.get))", "o.get", "o is None"],
    ["a check of another value", "when(p.is-some, text(o.get))", "o.get", "o is None"],
    ["the branch of the empty case", "when(o.is-none, text(o.get))", "o.get", "o is None"],
    ["the other side of an or", "when(o.is-some || open, text(o.get))", "o.get", "o is None"],
    [
      "the arm of the empty case",
      'match o with | None -> text(o.get) | Some(x) -> text("a")',
      "o.get",
      "o is None",
    ],
    ["a Result", "text(saved.get.show)", "saved.get", "saved is Err"],
    ["the error of a Result", "text(saved.get-err)", "saved.get-err", "saved is Ok"],
    ["a union that reads as an Option", "text(score.get.show)", "score.get", "score is None"],
    ["a lookup", "text(byId.get(id).show + o.get)", "o.get", "o is None"],
    [
      "a field",
      "when(user.is-some, text(user.get.nick.get))",
      "user.get.nick.get",
      "user.get.nick is None",
    ],
    [
      "an element",
      'column(for t in todos text(t.due.get.format("dd")))',
      "t.due.get",
      "t.due is None",
    ],
    [
      "the element of a fragment",
      "text(todos.map($1.due.get.to-ms).length.show)",
      "$1.due.get",
      "$1.due is None",
    ],
    ["the first of a list", "text(todos.head.get.title)", "todos.head.get", "todos.head is None"],
    ["a bind", 'input(bind=user.get.name, id="n", aria-label="n")', "user.get", "user is None"],
  ])("is reported as %s", (_, body, at, empty) => {
    expect(reported(home(body))).toEqual([
      { code: "W0238", at, while: `"Home" panics while ${empty}` },
    ]);
  });

  it("names no default for a bind, which writes to a place", () => {
    const [found] = pointedDiagnosticsOf(home('input(bind=user.get.name, id="n", aria-label="n")'));
    expect(found?.message).toBe(
      'Drawing "Home" panics while user is None: "user.get" needs a match on user or a check of user.is-some around it',
    );
  });

  it("is reported once for the same value in one tile", () => {
    expect(reported(home("column(text(user.get.name), text(user.get.name), text(o.get))"))).toEqual(
      [
        { code: "W0238", at: "user.get", while: '"Home" panics while user is None' },
        { code: "W0238", at: "o.get", while: '"Home" panics while o is None' },
      ],
    );
  });

  it.each([
    ["when is-some", "when(o.is-some, text(o.get))"],
    ["when is-some()", "when(o.is-some(), text(o.get))"],
    ["when not is-none", "when(!o.is-none, text(o.get))"],
    ["when not None", "when(o != None, text(o.get))"],
    ["when a Some", 'when(o == Some("a"), text(o.get))'],
    ["when both", "when(open && o.is-some && p.is-some, text(o.get + p.get))"],
    ["in the condition itself", 'when(o.is-some && o.get != "", text(o.get))'],
    ["in the other side of an or", 'when(o.is-none || o.get == "a", text("a"))'],
    ["an if", 'if o.is-none then text("none") else text(o.get)'],
    ["an if in a value", 'text(if o.is-some then o.get else "none")'],
    ["a match", 'match o with | None -> text("none") | Some(_) -> text(o.get)'],
    ["a match whose rest is full", 'match o with | None -> text("none") | _ -> text(o.get)'],
    [
      "a match of two",
      'match (o, p) with | (Some(_), Some(_)) -> text(o.get + p.get) | _ -> text("a")',
    ],
    ["a match in a value", 'text(match o with | Some(_) -> o.get | None -> "none")'],
    ["is-ok", "when(saved.is-ok, text(saved.get.show))"],
    ["is-err", "when(saved.is-err, text(saved.get-err))"],
    ["an Err arm", "match saved with | Err(_) -> text(saved.get-err) | Ok(n) -> text(n.show)"],
    ["a union", "when(score.is-some, text(score.get.show))"],
    ["has", "when(todos.to-map($1.title).has(id), text(todos.to-map($1.title).get(id).get.title))"],
    ["is-empty", "when(!todos.is-empty, text(todos.head.get.title + todos.last.get.title))"],
    ["length", "when(todos.length > 0, text(todos.head.get.title))"],
    ["a mapped value", 'when(o.is-some, text(o.map($1 + "!").get))'],
    ["a test of what it holds", 'when(o.map($1 == "a").get-or(false), text(o.get))'],
    ["a let", 'text(let x = o in if x.is-some then x.get else "none")'],
    ["a let of the check", 'text(let full = o.is-some in if full then o.get else "none")'],
    ["a name for the rest", 'match o with | None -> text("none") | x -> text(x.get)'],
    [
      "a filtered list",
      'column(for t in todos.filter($1.due.is-some).reverse text(t.due.get.format("dd")))',
    ],
    [
      "a fragment after a filter",
      "text(todos.filter($1.due.is-some).map($1.due.get.to-ms).length.show)",
    ],
    [
      "the keys of a map",
      "text(todos.to-map($1.title).keys.sort-by(todos.to-map($1.title).get($1).get.title).length.show)",
    ],
    ["a value that reads nothing", 'text(Time.parse("2026-01-01").get.format("yyyy"))'],
    ["another fallback", 'text(o.or(Some("none")).get)'],
  ])("is not reported behind %s", (_, body) => {
    expect(reported(home(body))).toEqual([]);
  });

  it("is not reported in a reducer, whose panic puts its writes back", () => {
    expect(
      reported(
        program(`reducer r on=app.stop do= o := Some(p.get)
tile Home = text("a")`),
      ),
    ).toEqual([]);
  });

  it("is not reported where an `error` names the place", () => {
    expect(
      reported(
        home(
          'column(when(user.is-some, input(bind=user.get.name, id="n", aria-label="n")), error(field=user.get.name))',
        ),
      ),
    ).toEqual([]);
  });

  it("is not reported of a value that is never empty", () => {
    expect(
      reported(
        program(`type Draft = {reply: Option(Text), title: Text}
slot draft : Draft = {reply: Some(""), title: ""}
slot chosen : Option(Int) = Some(1)
reducer more on=app.stop do= chosen := Some(2)
    draft.title := "a"
    draft.reply.get := "b"
tile Home = column(text(chosen.get.show), input(bind=draft.reply.get, id="n", aria-label="n"))`),
      ),
    ).toEqual([]);
  });

  it("is not reported of an error that is always there", () => {
    expect(
      reported(
        program(`slot failed : Result(Int, Text) = Err("a")
tile Home = text(failed.get-err)`),
      ),
    ).toEqual([]);
  });

  it.each([
    ["to the value itself", "radio(bind=draft.reply, value=None)"],
    ["to what holds it", 'radio(bind=draft, value={reply: None, title: ""})'],
  ])("is reported of a value that starts full and has a control bound %s", (_, control) => {
    expect(
      reported(
        program(`type Draft = {reply: Option(Text), title: Text}
slot draft : Draft = {reply: Some(""), title: ""}
tile Home = column(text(draft.reply.get), ${control} {label: "None"})`),
      ),
    ).toEqual([
      { code: "W0238", at: "draft.reply.get", while: '"Home" panics while draft.reply is None' },
    ]);
  });

  it("is reported of a value that starts full and is emptied", () => {
    expect(
      reported(
        program(`slot chosen : Option(Int) = Some(1)
reducer none on=app.stop do= chosen := None
tile Home = text(chosen.get.show)`),
      ),
    ).toEqual([{ code: "W0238", at: "chosen.get", while: '"Home" panics while chosen is None' }]);
  });
});

describe("a `.get` in a tile that another draws", () => {
  const field = 'tile Name = input(bind=user.get.name, id="n", aria-label="n")';

  it("is guarded where the tile is drawn", () => {
    expect(
      reported(home('match user with | None -> text("a") | Some(_) -> column(Name)', field)),
    ).toEqual([]);
  });

  it("is reported where one of the places that draw it has no guard", () => {
    expect(
      reported(
        program(
          `${field}
tile Home = when(user.is-some, Name)
tile Edit = column(Name)`,
          '{"/" -> Home, "/edit" -> Edit}',
        ),
      ),
    ).toEqual([{ code: "W0238", at: "user.get", while: '"Edit" panics while user is None' }]);
  });

  it("is judged by what the tile is handed", () => {
    const row = "tile Row in=Option(Text) = text($1.get)";
    expect(reported(home('column(Row(Some("a")), when(o.is-some, Row(o)))', row))).toEqual([]);
    expect(reported(home("column(Row(p))", row))).toEqual([
      { code: "W0238", at: "$1.get", while: '"Home" panics while p is None' },
    ]);
  });

  describe("in the tile that a route shows in an outlet", () => {
    const shell = (body: string) =>
      program(
        `tile Name = text(user.get.name)
tile Sorry = text("sorry")
tile Frame = column(route-outlet())
tile Gate = when(user.is-some, Frame)
tile Gated in=Bool = when($1, Frame)
tile Unless in=Bool = if $1 then () else Gated(true)
tile Within in=Bool = Gated($1 && open)
tile Given in=Option(User) = match $1 with | Some(_) -> Frame | None -> ()
tile Safe error-boundary=Sorry = column(route-outlet())
tile Shell sub-routes={"/a/name" -> Name} = ${body}`,
        '{"/a/*" -> Shell}',
      );

    it.each([
      "column(route-outlet())",
      "column(Frame)",
      "when(user.is-none, route-outlet())",
      "column(when(user.is-some, route-outlet()), when(user.is-none, Frame))",
      // The child is put into the outlet once the boundary of the tile that holds it is done.
      "column(Safe)",
      "column(Gated(user.is-none))",
      "column(Unless(user.is-some))",
      "column(Given(user), Within(open))",
    ])("is judged where the outlet of %s is", (body) => {
      expect(reported(shell(body))).toEqual([
        { code: "W0238", at: "user.get", while: '"Shell" panics while user is None' },
      ]);
    });

    it.each([
      "when(user.is-some, route-outlet())",
      'if user.is-some then column(Frame) else text("log in")',
      'match user with | Some(_) -> route-outlet() | None -> text("log in")',
      "column(Gate)",
      "column(Gated(user.is-some))",
      "column(Unless(user.is-none))",
      "column(Within(user.is-some))",
      "column(Given(user))",
    ])("is answered by a check around the outlet, as in %s", (body) => {
      expect(reported(shell(body))).toEqual([]);
    });

    // Each tile draws the next one twice, so there are 2^18 ways to the outlet.
    it.each([
      ["with another input", "column(T_NEXT($1 + 1), T_NEXT($1 * 2))"],
      [
        "with an input of a `match`",
        "column(T_NEXT(match Some($1) with | Some(n) -> n + 1 | None -> 0), T_NEXT(2))",
      ],
      ["each under a check", "when(m.has($1), column(T_NEXT($1 + 1), T_NEXT($1 * 2)))"],
    ])("is found past tiles that draw the next one twice, %s", (_what, body) => {
      const chain = Array.from(
        { length: 18 },
        (_, i) => `tile T${i} in=Int = ${body.replaceAll("T_NEXT", `T${i + 1}`)}`,
      );
      const source = `${shell("column(T0(1))")}
slot m : Map(Int, Int) = {}
tile T18 in=Int = route-outlet()
${chain.join("\n")}`;
      expect(reported(source)).toEqual([
        { code: "W0238", at: "user.get", while: '"Shell" panics while user is None' },
      ]);
    });
  });

  it("is not reported where an `error-boundary` takes the panic", () => {
    expect(
      reported(
        home(
          "column(Risky)",
          `tile Sorry = text("sorry")
tile Name = text(user.get.name)
tile Risky error-boundary=Sorry = column(Name)`,
        ),
      ),
    ).toEqual([]);
  });

  it("is not reported where a call hands it to a tile whose `error-boundary` takes the panic", () => {
    const defs = `tile Sorry = text("sorry")
tile Name in=Text error-boundary=Sorry = text($1)
tile Plain in=Text = text($1)`;
    expect(reported(home('column(Name(o.get), Name("a", aria-label=o.get))', defs))).toEqual([]);
    expect(reported(home("column(Plain(o.get))", defs))).toEqual([
      { code: "W0238", at: "o.get", while: '"Home" panics while o is None' },
    ]);
  });

  it("is reported in the fallback of an `error-boundary`", () => {
    expect(
      reported(
        home(
          "column(Risky)",
          `tile Sorry in=PanicInfo = text($1.cause.get)
tile Risky error-boundary=Sorry = text("a")`,
        ),
      ),
    ).toEqual([
      { code: "W0238", at: "$1.cause.get", while: '"Home" panics while $1.cause is None' },
    ]);
  });
});

describe("a `.get` in a fn that a tile calls", () => {
  it("is judged by what the tile hands it", () => {
    const first = "fn first(x: Option(Text)) -> Text = x.get";
    expect(reported(home("text(first(o))", first))).toEqual([
      { code: "W0238", at: "x.get", while: '"Home" panics while o is None' },
    ]);
    expect(reported(home("when(o.is-some, text(first(o)))", first))).toEqual([]);
    expect(reported(home('text("a")', first))).toEqual([]);
  });

  it("is guarded in the fn", () => {
    expect(
      reported(
        home(
          "text(shown(o))",
          'fn shown(x: Option(Text)) -> Text = if x.is-some then x.get else "none"',
        ),
      ),
    ).toEqual([]);
  });

  it("is guarded by a fn that checks it", () => {
    expect(
      reported(
        home(
          "when(ready(o, open), text(o.get))",
          "fn ready(x: Option(Text), sure: Bool) -> Bool = sure && x.is-some",
        ),
      ),
    ).toEqual([]);
  });

  it("is judged where the fn is a fragment", () => {
    const day = 'fn day(t: Todo) -> Text = t.due.get.format("dd")';
    expect(reported(home("text(todos.map(day).length.show)", day))).toEqual([
      { code: "W0238", at: "t.due.get", while: '"Home" panics while $1.due is None' },
    ]);
    expect(reported(home("text(todos.filter($1.due.is-some).map(day).length.show)", day))).toEqual(
      [],
    );
  });

  it("is judged where the fn calls itself", () => {
    expect(
      reported(
        home("text(last(o))", "fn last(x: Option(Text)) -> Text = if open then last(x) else x.get"),
      ),
    ).toContainEqual({ code: "W0238", at: "x.get", while: '"Home" panics while o is None' });
  });
});

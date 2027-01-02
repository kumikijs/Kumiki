import { type KumikiError, parseFailure } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { errorsOf, posOf } from "./helpers/diagnostics.ts";

const DEFS = `type Task = {title: Text}
slot n : Int = 0
slot agree : Bool = false
slot tasks : List(Task) = []
effect load cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/x"}
tile Btn = button(text="a")
tile Home = column(Btn, check(id="agree-box", bind=agree))
`;

const APP = `
app A caps=[http.get] routes={"/" -> Home} init=[]`;

function errorsWith(defs: string): readonly KumikiError[] {
  try {
    return errorsOf(DEFS + defs + APP);
  } catch (e) {
    return [parseFailure(e)];
  }
}

type Row = [written: string, wrong: string, said: string, right: string];

/** What another language writes, marked with `▸` where the error points, and the form for it here. */
const FORMS: readonly [kind: string, rows: readonly Row[]][] = [
  [
    "a type",
    [
      [
        "the word `record`",
        "type U = ▸record {name: Text}",
        "E0000 A record type is written `{name: Text, …}`, with no word before the `{`",
        "type U = {name: Text}",
      ],
      [
        "`struct` in a slot's type",
        'slot u : ▸struct {name: Text} = {name: "a"}',
        "E0000 A record type is written `{name: Text, …}`, with no word before the `{`",
        'slot u : {name: Text} = {name: "a"}',
      ],
      [
        "`List<T>`",
        "slot xs : List▸<Task> = []",
        "E0000 The arguments of a type go in parentheses: `List(Task)`",
        "slot xs : List(Task) = []",
      ],
      [
        "`Map<K, V>`",
        "slot xs : Map▸<Text, Int> = {}",
        "E0000 The arguments of a type go in parentheses: `Map(Text, Int)`",
        "slot xs : Map(Text, Int) = {}",
      ],
      [
        "`List[T]`",
        "slot xs : List▸[Task] = []",
        "E0000 The arguments of a type go in parentheses: `List(Task)`",
        "slot xs : List(Task) = []",
      ],
      [
        "`T[]`",
        "slot xs : Task▸[] = []",
        "E0000 A list type is written `List(Task)`",
        "slot xs : List(Task) = []",
      ],
      [
        "`T?`",
        "slot x : Task▸? = None",
        "E0000 A value that may be absent is an `Option`, `Some(x)` or `None`, of the type `Option(Task)`",
        "slot x : Option(Task) = None",
      ],
      [
        "`name?: T`",
        "type U = {name▸?: Text}",
        "E0000 A value that may be absent is an `Option`, `Some(x)` or `None`, of the type `Option(Text)`",
        "type U = {name: Option(Text)}",
      ],
      [
        "fields separated by `;`",
        "type U = {a: Text▸; b: Text}",
        "E0000 Items are separated by `,`, not by `;`",
        "type U = {a: Text, b: Text}",
      ],
      [
        "fields separated by nothing",
        "type U = {\n  a: Text\n  ▸b: Text\n}",
        "E0000 Expected `,` or `}`, got `b`",
        "type U = {\n  a: Text,\n  b: Text\n}",
      ],
      [
        "variants separated by nothing",
        "type U = Only(Int) ▸Other",
        "E0000 The variants of a union are separated by `|`: `… | Other`",
        "type U = Only(Int) | Other",
      ],
      [
        "variants separated by `,`",
        "type U = Active▸, Done",
        "E0000 The variants of a union are separated by `|`: `… | Done`",
        "type U = Active | Done",
      ],
      [
        "one variant without its `|`",
        "type U = ▸Only(Int)",
        'E0117 Reference to undefined type "Only" — a union of one variant is `type U = | Only(Int)`',
        "type U = | Only(Int)",
      ],
      [
        "conditions joined by `and`",
        "type U = Text where nonempty ▸and email",
        "E0000 A second condition has a `where` of its own: `Text where nonempty where email`",
        "type U = Text where nonempty where email",
      ],
      [
        "conditions joined by `&&`",
        "type U = Text where nonempty ▸&& email",
        "E0000 A second condition has a `where` of its own: `Text where nonempty where email`",
        "type U = Text where nonempty where email",
      ],
      [
        "conditions joined by `,`",
        "type U = Text where nonempty▸, email",
        "E0000 A second condition has a `where` of its own: `Text where nonempty where email`",
        "type U = Text where nonempty where email",
      ],
      [
        "`min-length(8)`",
        "type U = Text where ▸min-length(8)",
        'E0000 There is no condition "min-length" — write "len-gt(7)" (the conditions are between(A, B), nonempty, len-eq(N), len-lt(N), len-gt(N), positive, negative, email, url, uuid, regex("…"), one-of(A, B, …))',
        "type U = Text where len-gt(7)",
      ],
      [
        "`range(1, 5)`",
        "type U = Int where ▸range(1, 5)",
        'E0000 There is no condition "range" — did you mean "between(A, B)"? (the conditions are between(A, B), nonempty, len-eq(N), len-lt(N), len-gt(N), positive, negative, email, url, uuid, regex("…"), one-of(A, B, …))',
        "type U = Int where between(1, 5)",
      ],
      [
        "conditions joined by `or`",
        "type U = Text where email ▸or url",
        "E0000 Every condition of a type holds: there is no `or`, and `one-of(A, B)` lists values",
        "type U = Text where email",
      ],
      [
        "a comparison as a condition",
        "type U = Int where ▸> 8",
        "E0000 Expected a condition, as in `between(A, B)`, got `>`",
        "type U = Int where between(9, 99)",
      ],
    ],
  ],
  [
    "a definition",
    [
      [
        "`let`",
        "▸let z = 0",
        "E0000 `let` starts no definition: `slot z : Int = 0` holds a value that changes, and `fn z() -> Int = …` computes one",
        "slot z : Int = 0",
      ],
      [
        "`function`",
        "▸function double(x) { return x * 2 }",
        "E0000 `function` starts no definition: a function is `fn double(x: Int) -> Int = …`",
        "fn double(x: Int) -> Int = x * 2",
      ],
      [
        "`component`",
        '▸component Row = text("a")',
        "E0000 `component` starts no definition: a part of the screen is `tile Row = …`",
        'tile Row = text("a")',
      ],
      [
        "`enum`",
        "▸enum U { A, B }",
        "E0000 `enum` starts no definition: a choice is `type U = A | B`",
        "type U = A | B",
      ],
      [
        "`interface`",
        "▸interface U { name: Text }",
        "E0000 `interface` starts no definition: a record is `type U = {…}`",
        "type U = {name: Text}",
      ],
      [
        "`import`",
        '▸import { x } from "y"',
        "E0000 `import` starts no definition: every file of a program sees every definition, with no `import` or `export`",
        "",
      ],
      [
        "`export`",
        "▸export type U = Int",
        "E0000 `export` starts no definition: every file of a program sees every definition, with no `import` or `export`",
        "type U = Int",
      ],
      [
        "a slot without its type",
        "slot z ▸= 0",
        "E0000 A slot has a type: `slot z : Int = …`",
        "slot z : Int = 0",
      ],
      [
        "a slot without its value",
        "slot z : ▸Int",
        "E0000 A slot has an initial value: `slot z : Int = 0`",
        "slot z : Int = 0",
      ],
      [
        "a parameter without its type",
        "fn double(x▸) = x * 2",
        "E0000 A parameter has a type: `x: Int`",
        "fn double(x: Int) = x * 2",
      ],
      [
        "a result's type after `:`",
        "fn double(x: Int)▸: Int = x * 2",
        "E0000 The type of a `fn`'s result follows `->`: `fn double(…) -> Int = …`",
        "fn double(x: Int) -> Int = x * 2",
      ],
      [
        "a fn's body in braces",
        "fn double(x: Int) -> Int ▸{ return x * 2 }",
        "E0000 The body of a `fn` is one expression after `=`, with no braces and no `return`",
        "fn double(x: Int) -> Int = x * 2",
      ],
      [
        "a fn's body after `=>`",
        "fn double(x: Int) ▸=> x * 2",
        "E0000 The body of a `fn` follows `=`: `fn double(…) = …`",
        "fn double(x: Int) = x * 2",
      ],
      [
        "`return` in a fn",
        "fn double(x: Int) -> Int = ▸return x * 2",
        "E0000 There is no `return`: the body of a `fn` is its value",
        "fn double(x: Int) -> Int = x * 2",
      ],
      [
        "an effect without `in` and `out`",
        "▸effect save cap=http.get",
        'E0000 The effect "save" has no `in` or `out`: `effect save cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/…"}`',
        'effect save cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/x"}',
      ],
      [
        "an effect's `request`",
        'effect save cap=http.get in=Unit out=Result(Text, HttpError) ▸request={url: "/x"}',
        'E0000 `request` is no clause of an effect: `effect save cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/…"}`',
        'effect save cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/x"}',
      ],
      [
        "an effect's `url`",
        'effect save cap=http.get in=Unit out=Result(Text, HttpError) ▸url="/x"',
        "E0000 `url` is a field of the request: `map-request={url: …}`",
        'effect save cap=http.get in=Unit out=Result(Text, HttpError) map-request={url: "/x"}',
      ],
      [
        "`tile Row(task: Task)`",
        "tile Row▸(task: Task) = text(task.title)",
        "E0000 A tile takes one input, declared with `in=` and read as `$1`: `tile Row in=Task = …`",
        "tile Row in=Task = text($1.title)",
      ],
      [
        "`tile Row(task)`",
        "tile Row▸(task) = text(task.title)",
        "E0000 A tile takes one input, declared with `in=` and read as `$1`: `tile Row in=… = …`",
        "tile Row in=Task = text($1.title)",
      ],
      [
        "a tile's body in braces",
        'tile Row ▸{ text("a") }',
        "E0000 The body of a tile follows `=`, after its clauses: `tile Row = …`",
        'tile Row = text("a")',
      ],
      [
        "a reducer's parameters",
        "reducer go▸(x: Int) on=ui.click(Btn) do= n := 1",
        "E0000 A reducer takes no parameters: it reads what the event carries, as in `$event.id`",
        "reducer go on=ui.click(Btn) do= n := 1",
      ],
      [
        "`on=click(…)`",
        "reducer go on=▸click(Btn) do= n := 1",
        "E0000 What the user does to a tile is written `ui.click(…)`",
        "reducer go on=ui.click(Btn) do= n := 1",
      ],
      [
        "`on=Btn.click`",
        "reducer go on=▸Btn.click do= n := 1",
        'E0000 There is no event "Btn.click": write `ui.click(Btn)`',
        "reducer go on=ui.click(Btn) do= n := 1",
      ],
      [
        "an element's `id` as an event's tile",
        "reducer go on=ui.change(▸agree-box) do= n := 1",
        'E0211 Reducer "go" subscribes to ui.change(agree-box) but tile "agree-box" is not declared — did you mean "Home#agree-box"?',
        "reducer go on=ui.change(Home#agree-box) do= n := 1",
      ],
      [
        "a built-in tile as an event's",
        "reducer go on=ui.click(▸button) do= n := 1",
        'E0211 Reducer "go" subscribes to ui.click(button) but tile "button" is not declared — an event names a tile the program defines, and `#` with an `id` one element in it',
        "reducer go on=ui.click(Btn) do= n := 1",
      ],
    ],
  ],
  [
    "a statement",
    [
      [
        "statements separated by `,`",
        "reducer go on=ui.click(Btn) do= n := 1▸, agree := true",
        "E0000 Statements are separated by a new line or `;`, not by `,`",
        "reducer go on=ui.click(Btn) do= n := 1; agree := true",
      ],
      [
        "`=` that assigns",
        "reducer go on=ui.click(Btn) do= n ▸= 1",
        "E0000 A slot is assigned with `:=`: `n := …`",
        "reducer go on=ui.click(Btn) do= n := 1",
      ],
      [
        "`+=`",
        "reducer go on=ui.click(Btn) do= n ▸+= 1",
        "E0000 There is no `+=`: write `n := n + …`",
        "reducer go on=ui.click(Btn) do= n := n + 1",
      ],
      [
        "`++`",
        "reducer go on=ui.click(Btn) do= n▸++",
        "E0000 There is no `++`: write `n := n + 1`",
        "reducer go on=ui.click(Btn) do= n := n + 1",
      ],
      [
        "`set`",
        "reducer go on=ui.click(Btn) do= ▸set n = 1",
        "E0000 A slot is assigned with no word before it, `n := …`, and `let n = …` names a value",
        "reducer go on=ui.click(Btn) do= n := 1",
      ],
      [
        "`return`",
        "reducer go on=ui.click(Btn) do= ▸return",
        "E0000 There is no `return`: a reducer ends after its last statement",
        "reducer go on=ui.click(Btn) do= ()",
      ],
      [
        "a call alone",
        "reducer go on=ui.click(Btn) do= load▸()",
        "E0000 A call alone is no statement: an effect is emitted with `emit load(…)`",
        "reducer go on=ui.click(Btn) do= emit load()",
      ],
      [
        "`emit` without a call",
        "reducer go on=ui.click(Btn) do= emit ▸load",
        "E0000 An effect is emitted by a call: `emit load()`",
        "reducer go on=ui.click(Btn) do= emit load()",
      ],
      [
        "no statement",
        "reducer go on=ui.click(Btn) ▸do=",
        "E0000 `do=` has no statement after it: write `()` for a reducer that does nothing",
        "reducer go on=ui.click(Btn) do= ()",
      ],
      [
        "`if (…) {…}`",
        "reducer go on=ui.click(Btn) do= if (agree) ▸{ n := 1 }",
        "E0000 An `if` has `then` after its condition: `if … then …`",
        "reducer go on=ui.click(Btn) do= if agree then n := 1",
      ],
      [
        "an outer arm after a `match` that is a value",
        "reducer go on=ui.click(Btn) do= match tasks.head with\n  | Some(t) -> n := match t.title.parse-int with | Some(i) -> i | None -> 0\n  | None -> n ▸:= 9",
        "E0000 An arm of a `match` that is a value is a value, with no `:=`. Put that `match` in parentheses, `(match … with …)`, for the arms after it to be the outer one's",
        "reducer go on=ui.click(Btn) do= match tasks.head with\n  | Some(t) -> n := (match t.title.parse-int with | Some(i) -> i | None -> 0)\n  | None -> n := 9",
      ],
      [
        "`match` without `with`",
        "reducer go on=ui.click(Btn) do= match tasks.head\n  ▸| Some(_) -> n := 2\n  | None -> ()",
        "E0000 A `match` has `with` after its value, and a `|` before each pattern: `match … with | Some(x) -> … | None -> …`",
        "reducer go on=ui.click(Btn) do= match tasks.head with\n  | Some(_) -> n := 2\n  | None -> ()",
      ],
    ],
  ],
  [
    "an expression",
    [
      [
        "`and`",
        "fn f() = agree ▸and true",
        "E0000 `and` is no operator: write `&&`",
        "fn f(agree: Bool) = agree && true",
      ],
      [
        "`or`",
        "fn f(a: Bool) = a ▸or true",
        "E0000 `or` is no operator: write `||`",
        "fn f(a: Bool) = a || true",
      ],
      [
        "`===`",
        "fn f(a: Int) = a ▸=== 1",
        "E0000 There is no `===`: write `==`",
        "fn f(a: Int) = a == 1",
      ],
      [
        "`!==`",
        "fn f(a: Int) = a ▸!== 1",
        "E0000 There is no `!==`: write `!=`",
        "fn f(a: Int) = a != 1",
      ],
      [
        "`? :`",
        "fn f(a: Bool) = a ▸? 1 : 2",
        "E0000 There is no `? :`: write `if … then … else …`",
        "fn f(a: Bool) = if a then 1 else 2",
      ],
      [
        "`??`",
        "fn f(a: Option(Int)) = a ▸?? 1",
        "E0000 There is no `??`: write `.get-or(…)`",
        "fn f(a: Option(Int)) = a.get-or(1)",
      ],
      ["`'…'`", "fn f() = ▸'a'", 'E0000 A text is written between `"`', 'fn f() = "a"'],
      [
        "a text between backticks",
        "fn f() = ▸`a`",
        'E0000 A text is written between `"`, and joined with `+`: `"Hi, " + name`',
        'fn f() = "a"',
      ],
      [
        "`t => …`",
        "fn f(ts: List(Task)) = ts.map(t ▸=> t.title)",
        "E0000 There is no function value: where one is taken, write an expression of `$1`, as in `.map($1.title)`",
        "fn f(ts: List(Task)) = ts.map($1.title)",
      ],
      [
        "`fn(t) -> …`",
        "fn f(ts: List(Task)) = ts.map(▸fn(t) -> t.title)",
        "E0000 There is no function value: where one is taken, write an expression of `$1`, as in `.map($1.title)`",
        "fn f(ts: List(Task)) = ts.map($1.title)",
      ],
      [
        "`|t| …`",
        "fn f(ts: List(Task)) = ts.map(▸|t| t.title)",
        "E0000 There is no function value: where one is taken, write an expression of `$1`, as in `.map($1.title)`",
        "fn f(ts: List(Task)) = ts.map($1.title)",
      ],
      [
        "`[...xs, x]`",
        "fn f(ts: List(Task), t: Task) = [▸...ts, t]",
        "E0000 There is no `...`: `ts.push(x)` adds to a list, and `ts.concat(ys)` joins two",
        "fn f(ts: List(Task), t: Task) = ts.push(t)",
      ],
      [
        "`{...r, a: b}`",
        'fn f(t: Task) = {▸...t, title: "b"}',
        "E0000 There is no `...`: `t.copy(name=…)` changes fields of a record, and `t.insert(key, …)` an entry of a Map",
        'fn f(t: Task) = t.copy(title="b")',
      ],
      [
        "`{r with a: b}`",
        'fn f(t: Task) = {t ▸with title: "b"}',
        "E0000 A record with some fields changed is `t.copy(name=…)`",
        'fn f(t: Task) = t.copy(title="b")',
      ],
      [
        "an arm's `=>`",
        "fn f(a: Option(Int)) = match a with | Some(x) ▸=> x | None => 0",
        "E0000 Write `->` here, not `=>`",
        "fn f(a: Option(Int)) = match a with | Some(x) -> x | None -> 0",
      ],
      [
        "`match … { }`",
        "fn f(a: Option(Int)) = match a ▸{ Some(x) -> x, None -> 0 }",
        "E0000 A `match` has `with` after its value, and a `|` before each pattern: `match … with | Some(x) -> … | None -> …`",
        "fn f(a: Option(Int)) = match a with | Some(x) -> x | None -> 0",
      ],
      [
        "`case`",
        "fn f(a: Option(Int)) = ▸match a with case Some(x) -> x",
        "E0000 A `match` has an arm for each pattern, each after a `|`: `match … with | Some(x) -> … | None -> …`",
        "fn f(a: Option(Int)) = match a with | Some(x) -> x | None -> 0",
      ],
      [
        "`if` without `else`",
        "fn f(a: Bool) = if a then ▸1",
        "E0000 An `if` that is a value has an `else`: `if … then … else …`",
        "fn f(a: Bool) = if a then 1 else 0",
      ],
    ],
  ],
  [
    "a tile",
    [
      [
        "`checkbox(…)`",
        "tile Row = column(▸checkbox(bind=agree))",
        'E0105 Reference to undefined tile "checkbox" — did you mean "check"?',
        "tile Row = column(check(bind=agree))",
      ],
      [
        "`container(…)`",
        'tile Row = ▸container(text("a"))',
        'E0105 Reference to undefined tile "container" — did you mean "box"?',
        'tile Row = box(text("a"))',
      ],
      [
        "children in a list",
        'tile Row = column(▸[text("a"), text("b")])',
        "E0128 A list is not a tile: column renders a positional argument only when it is a tile, so this one renders nothing. The children are the arguments — `column(a, b)`, with no `[ ]`",
        'tile Row = column(text("a"), text("b"))',
      ],
      [
        "an argument named with `:`",
        'tile Row = button(text▸: "a")',
        "E0000 An argument is named with `=`: `text=…`",
        'tile Row = button(text="a")',
      ],
      [
        "a prop given with `=`",
        'tile Row = text("a") {size ▸= "lg"}',
        "E0000 In `{ }` a name is followed by `:`: `size: …`",
        'tile Row = text("a") {size: "lg"}',
      ],
      [
        "`for … of`",
        "tile Row = column(for t ▸of tasks text(t.title))",
        "E0000 A `for` has `in` between the name and the list: `for t in …`",
        "tile Row = column(for t in tasks text(t.title))",
      ],
      [
        "`for (…)`",
        "tile Row = column(for ▸(t in tasks) text(t.title))",
        "E0000 `for` takes no parentheses: `for x in xs …`",
        "tile Row = column(for t in tasks text(t.title))",
      ],
      [
        "an `if` without `then`",
        'tile Row = if agree ▸text("a") else text("b")',
        "E0000 An `if` has `then` after its condition: `if … then …`",
        'tile Row = if agree then text("a") else text("b")',
      ],
    ],
  ],
  [
    "a comment",
    [
      [
        "`// …`",
        "▸// a comment",
        "E0000 A comment starts with `#` and ends with its line",
        "# a comment",
      ],
      [
        "`// …` after a statement",
        "reducer go on=ui.click(Btn) do= n := 1 ▸// it's here",
        "E0000 A comment starts with `#` and ends with its line",
        "reducer go on=ui.click(Btn) do= n := 1 # it's here",
      ],
      [
        "`/* … */`",
        "▸/* a comment */",
        "E0000 A comment starts with `#` and ends with its line",
        "# a comment",
      ],
      [
        "`-- …`",
        "▸-- a comment",
        "E0000 A comment starts with `#` and ends with its line",
        "# a comment",
      ],
    ],
  ],
];

describe.each(FORMS)("%s written as in another language", (_kind, rows) => {
  it.each(rows)("names the mistake and the right form for %s", (_written, marked, said, right) => {
    const wrong = marked.replace("▸", "");
    const errors = errorsWith(wrong);
    expect(errors.map((e) => `${e.code} ${e.message}`)).toEqual([said]);
    expect(errors[0]?.pos).toEqual(posOf(DEFS + marked + APP, "▸"));
    expect(errorsWith(right)).toEqual([]);
  });
});

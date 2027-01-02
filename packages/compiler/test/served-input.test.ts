import { describe, expect, it } from "vitest";
import { checkSource, errorsOf, textAt } from "./helpers/diagnostics.ts";

const TYPES = `type User = {name: Text, token: Text}
type Team = {owner: User, title: Text}`;

type Parts = {
  /** What stands between the effect's name and the end of its definition. */
  readonly effect?: string;
  /** The definitions beside the effect: what emits it, and what takes its results. */
  readonly defs?: string;
  readonly init?: string;
  readonly http?: string;
};

const GREETING = 'map-request={kind: "info", text: "Hi " + $1.name}';

const program = ({
  effect = `cap=notification.show in=User out=Unit ${GREETING}`,
  defs = "",
  init = 'hello({name: "Ann", token: "s3cret"})',
  http = "",
}: Parts = {}): string => {
  const used = `${effect}\n${defs}`.matchAll(/cap=(\S+)/g);
  const caps = new Set(["http.get", "http.post", "log.write", ...[...used].map(([, cap]) => cap)]);
  return `${TYPES}
slot said : Text = ""
effect load cap=http.get in=Unit out=Result(User, HttpError)
    map-request={url: "/me", decode: Decoder.Json(User)}
effect hello ${effect}
${defs}
tile Go   = button(text="Go", onClick=pressed)
tile Page = column(text(said), Go)
reducer pressed on=ui.click(Go) do= said := "pressed"
app A
    caps   = [${[...caps].join(", ")}]
    routes = {"/" -> Page, "/404" -> Page}
    ${http && `http = ${http}`}
    init   = [${init}]`;
};

function warningsOf(parts?: Parts) {
  const source = program(parts);
  expect(errorsOf(source)).toEqual([]);
  return checkSource(source).filter((d) => d.code === "W0231");
}

/** The parts of the input the warning says nothing reads, one list for each warning. */
const unreadOf = (parts?: Parts): string[][] =>
  warningsOf(parts).map(({ message }) =>
    [
      ...(message.match(/nothing reads (.*)\. (?:Leave|Declare)/)?.[1] ?? "").matchAll(
        /\$1(?:\.\w+)*/g,
      ),
    ].map(([path]) => path),
  );

describe("an input a server render serves with what no one reads", () => {
  it("is a warning at the in= of the effect, naming the field and the way out", () => {
    const [warning, ...more] = warningsOf();
    expect(more).toEqual([]);
    expect(warning).toMatchObject({ kind: "unread-input-served", severity: "warning" });
    expect(warning?.message).toContain('effect "hello"');
    expect(warning?.message).toContain("nothing reads $1.token.");
    expect(warning?.message).toContain("Leave it out of in=");
    expect(warning && textAt(program(), warning.pos)).toMatch(/^User out=/);
  });

  it.each([
    ["nav.push", "Unit", "{path: $1.name}"],
    ["nav.replace", "Unit", "{path: $1.name}"],
    ["log.write", "Unit", "{who: $1.name}"],
    ["clipboard.write", "Result(Unit, {message: Text})", "$1.name"],
    ["session.write", "Result(Unit, Text)", '{key: "k", value: $1.name}'],
    ["analytics.send", "Unit", "{who: $1.name}"],
  ])("is one on %s, which a server render leaves to the page", (cap, out, request) => {
    const effect = `cap=${cap} in=User out=${out} map-request=${request}`;
    expect(unreadOf({ effect })).toEqual([["$1.token"]]);
  });

  it("is none on a capability the server answers itself", () => {
    const effect =
      "cap=http.post in=User out=Result(Unit, HttpError) " +
      'map-request={url: "/hello", body: Json({name: $1.name})}';
    expect(unreadOf({ effect })).toEqual([]);
  });

  it.each([
    ["answer", "$user.name", [["$1.token"]]],
    ["input", "$sent.name", [["$1.token"]]],
  ])("is one on a request whose reducer puts the %s in a volatile slot", (_, value, unread) => {
    const effect =
      "cap=http.post in=User out=Result(User, HttpError) " +
      'map-request={url: "/hello", body: Json({name: $1.name}), decode: Decoder.Json(User)}';
    const defs = (modifier: string) => `slot kept : Text ${modifier}= ""
reducer greeted on=hello.ok($user, $sent) do= kept := ${value}`;
    expect(unreadOf({ effect, defs: defs("volatile ") })).toEqual(unread);
    expect(unreadOf({ effect, defs: defs("") })).toEqual([]);
  });

  it("is none without a map-request, where the input is the request", () => {
    const effect = "cap=notification.show in={kind: Text, text: Text} out=Unit";
    expect(unreadOf({ effect, init: 'hello({kind: "info", text: "Hi"})' })).toEqual([]);
  });
});

describe("the parts of an input that are read", () => {
  const taking = (input: string, more: string): string =>
    `cap=log.write in=${input} out=Unit ${more}`;

  it.each<[string, string, string, string[]]>([
    ["every field", "User", "map-request={who: $1.name, by: $1.token}", []],
    ["the input as a whole", "User", "map-request=$1", []],
    ["the input under a name", "User", "map-request=let u = $1 in {who: u.name}", []],
    ["the input a function is given", "User", "map-request={who: first($1)}", []],
    ["the input with a field replaced", "User", 'map-request=$1.copy({token: ""})', []],
    ["a field through its member", "User", "map-request={who: $1.name.trim}", ["$1.token"]],
    ["no field", "User", 'map-request={who: "someone"}', ["$1"]],
    ["nothing of a text", "Text", 'map-request={who: "someone"}', ["$1"]],
    [
      "one field of a record in it",
      "Team",
      "map-request={who: $1.owner.name}",
      ["$1.owner.token", "$1.title"],
    ],
    ["a record in it as a whole", "Team", "map-request={who: $1.owner}", ["$1.title"]],
    [
      "a list, whose fragment has a $1 of its own",
      "{tags: List(User), note: Text}",
      'map-request={who: $1.tags.map($1.token).join(",")}',
      ["$1.note"],
    ],
    [
      "a field as the policy's key",
      "User",
      "policy=latest-per-key($1.token) map-request={who: $1.name}",
      [],
    ],
  ])("are %s", (_, input, more, unread) => {
    const values: Record<string, string> = {
      User: '{name: "Ann", token: "t"}',
      Text: '"Ann"',
      Team: '{owner: {name: "Ann", token: "t"}, title: "x"}',
    };
    const init = `hello(${values[input] ?? '{tags: [], note: "x"}'})`;
    const defs = "fn first(u: User) -> Text = u.name";
    const expected = unread.length > 0 ? [unread] : [];
    expect(unreadOf({ effect: taking(input, more), init, defs })).toEqual(expected);
  });

  it("asks for in=Unit where nothing reads the input at all", () => {
    const [warning] = warningsOf({ effect: taking("User", 'map-request={who: "someone"}') });
    expect(warning?.message).toContain("Declare in=Unit");
  });

  it.each<[string, string, string[][]]>([
    ["a field", "said := $input.token", []],
    ["the whole", "let given = $input; said := given.name", []],
    ["a field in a branch", 'if said == "" then said := $input.token', []],
    ["another field", "said := $input.name", [["$1.token"]]],
  ])("are those a reducer of its result reads: %s", (_, body, unread) => {
    const defs = `reducer told on=hello.ok(_, $input) do= ${body}`;
    expect(unreadOf({ defs })).toEqual(unread);
  });

  it.each<[string, string, string, string[][]]>([
    ["a for", "user", "for user in all { said := user.token }", [["$1.token"]]],
    ["the list of that for", "user", "for user in [user] { said := user.token }", []],
    ["a let", "user", "seen := user.name; let user = other; said := user.token", [["$1.token"]]],
    ["the value of that let", "user", "let user = user; said := user.name", []],
    [
      "a let in one branch",
      "user",
      'if said == "" then { let user = other; said := user.token } else { said := user.token }',
      [],
    ],
    ["a let expression", "user", "said := let user = other in user.token", [["$1.token"]]],
    [
      "an arm of a match",
      "user",
      'match all.head with | Some(user) -> said := user.token | None -> said := ""',
      [["$1.token"]],
    ],
    [
      "an arm of a match expression",
      "user",
      'said := match all.head with | Some(user) -> user.token | None -> ""',
      [["$1.token"]],
    ],
    ["a fold's fragment", "$2", 'said := all.fold("", $1 + $2.token)', [["$1.token"]]],
    ["the start of that fold", "$2", "said := all.fold($2.token, $1 + $2.name)", []],
  ])("are not those of another value that takes the name of the input: %s", (_, input, body, unread) => {
    const defs = `slot seen  : Text = ""
slot all   : List(User) = []
slot other : User = {name: "", token: ""}
reducer told on=hello.ok(_, ${input}) do= ${body}`;
    expect(unreadOf({ defs })).toEqual(unread);
  });
});

describe("the emits a server render makes", () => {
  const emits = 'emit hello({name: "Ann", token: "t"})';

  it.each<[string, string, Parts]>([
    ["init", "a warning", {}],
    [
      "a reducer of a result of init",
      "a warning",
      { init: "load()", defs: "reducer loaded on=load.ok($user, _) do= emit hello($user)" },
    ],
    [
      "a branch of one, which keeps its id",
      "a warning",
      {
        init: "load()",
        defs: 'reducer loaded on=load.ok($user, _) do= said := (let id = emit hello($user) in if said == "" then "a" else "b")',
      },
    ],
    [
      "a reducer of a request such a reducer sent",
      "a warning",
      {
        init: "load()",
        defs: `effect more cap=http.get in=Unit out=Result(User, HttpError) map-request={url: "/more", decode: Decoder.Json(User)}
reducer loaded on=load.ok(_, _) do= emit more()
reducer missed on=more.err(_, _) do= ${emits}`,
      },
    ],
    [
      "the reducer app.http names for a refused request",
      "a warning",
      {
        init: "load()",
        http: "{on-401: refused}",
        defs: `effect other cap=http.get in=Unit out=Result(User, HttpError) map-request={url: "/o", decode: Decoder.Json(User)}
reducer refused on=other.err(_, _) do= ${emits}`,
      },
    ],
    [
      "a reducer on a route it enters",
      "a warning",
      { init: "", defs: `reducer entered on=route.enter("/") do= ${emits}` },
    ],
    [
      "a reducer of a request such a reducer sent",
      "a warning",
      {
        init: "",
        defs: `reducer entered on=route.enter("/") do= emit load()
reducer loaded on=load.ok($user, _) do= emit hello($user)`,
      },
    ],
    ["a route left", "none", { init: "", defs: `reducer gone on=route.leave("/") do= ${emits}` }],
    ["the app's start", "none", { init: "", defs: `reducer up on=app.start do= ${emits}` }],
    [
      "a reducer of what a provider can read on a server",
      "a warning",
      {
        init: "saved()",
        defs: `effect saved cap=session.read in=Unit out=Result(Option(User), Text) map-request={key: "u", decode: Decoder.Json(User)}
reducer found on=saved.ok(_, _) do= ${emits}`,
      },
    ],
    ["a click", "none", { init: "load()", defs: `reducer again on=ui.click(Go) do= ${emits}` }],
    [
      "a reducer of what the page ran",
      "none",
      {
        init: "ask()",
        defs: `effect ask cap=log.write in=Unit out=Unit
reducer asked on=ask.ok(_, _) do= ${emits}`,
      },
    ],
    [
      "a reducer of an effect nothing emits",
      "none",
      { init: "", defs: `reducer loaded on=load.ok(_, _) do= ${emits}` },
    ],
  ])("are those of %s: %s", (_, reported, parts) => {
    expect(unreadOf(parts)).toEqual(reported === "none" ? [] : [["$1.token"]]);
  });

  it("report an effect once, whatever number of them name it", () => {
    const init = 'hello({name: "Ann", token: "t"}), hello({name: "Bo", token: "u"}), load()';
    const defs = "reducer loaded on=load.ok($user, _) do= emit hello($user)";
    expect(unreadOf({ init, defs })).toEqual([["$1.token"]]);
  });
});

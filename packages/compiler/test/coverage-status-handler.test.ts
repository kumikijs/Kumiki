import { describe, expect, it } from "vitest";
import { compileOrFail, importModule, LOADABLE } from "./helpers/module.ts";

type Category = { total: string[]; used: string[] };
type Coverage = { reducers: Category; tiles: Category; effects: Category };

const ALL_STATUSES = "{on-401: signedOut, on-403: forbidden, on-5xx: down}";
const HANDLERS = ["signedOut", "forbidden", "down"];

/**
 * A program whose `app.http` is `http`, naming a reducer for each status by default, with `test t`
 * the given body. `fetchMe` and `fetchAlias` fail with an `HttpError`, `fetchAlias` through an
 * alias; `save` fails with `Text`, `digest` with a record that has no `status`, and `refuse` with
 * one that has a `status` of its own.
 */
function program(body: string, http: string | null = ALL_STATUSES): string {
  return `type Me = {name: Text}
type Problem = {reason: Text}
type Refusal = {status: Int, why: Text}
type Failure = HttpError

slot session : Text = "guest"

fn failure() -> HttpError = {status: 401, message: "HTTP 401", body: None}
fn code() -> HttpStatus = 401

effect fetchMe cap=http.get in=Unit out=Result(Me, HttpError)
               map-request={url: "/api/me", decode: Decoder.Json(Me)}
effect fetchAlias cap=http.get in=Unit out=Result(Me, Failure)
                  map-request={url: "/api/me", decode: Decoder.Json(Me)}
effect save cap=storage.write in=Text out=Result(Unit, Text)
            map-request={key: "note", value: $1}
effect digest cap=crypto.hash in=Text out=Result(Text, Problem)
effect refuse cap=crypto.hash in=Text out=Result(Text, Refusal)
effect forget cap=storage.write in={key: Text} out=Result(Unit, Text)

reducer load      on=ui.click(Load) do= emit fetchMe()
reducer loadAlias on=ui.click(Load) do= emit fetchAlias()
reducer store     on=ui.click(Load) do= emit save(session)
reducer hash      on=ui.click(Load) do= emit digest(session)
reducer deny      on=ui.click(Load) do= emit refuse(session)
reducer signedOut on=app.http-401
                  do= session := "anon"
                      emit forget({key: "token"})
reducer forbidden on=app.http-403 do= session := "forbidden"
reducer down      on=app.http-5xx do= session := "down"

tile Load = button(text="Load") {id: "load"}
tile App = column(text(session), Load)

app Probe
    caps   = [http.get, storage.write, crypto.hash]
    routes = {"/" -> App, "/404" -> App}${http === null ? "" : `\n    http   = ${http}`}

test t =
${body}
`;
}

/** A reducer-test of `target` whose `given.mocks` is `mocks`. */
const reducerTest = (target: string, mocks: string): string => `    reducer-test ${target}
        given  = {slots: {session: "guest"}, event: {type: ui.click, target: Load}, mocks: ${mocks}}
        expect = {slots: {session: "guest"}, effects: []}`;

/** An episode-test whose `mocks` is `mocks`. */
const episodeTest = (mocks: string): string => `    episode-test
        load   = "x.jsonl"
        mocks  = ${mocks}
        expect = {no-panics: true}`;

async function coverageOf(src: string): Promise<Coverage> {
  const js = compileOrFail(src, { ...LOADABLE, includeTests: true });
  const mod = await importModule<{ default: { _coverage: Coverage } }>(js, "coverage");
  return mod.default._coverage;
}

const handlersUsed = (cov: Coverage): string[] =>
  cov.reducers.used.filter((n) => HANDLERS.includes(n));

const HTTP_401 = `{status: 401, message: "HTTP 401", body: None}`;

describe("coverage of the reducer `app.http` names for a status", () => {
  it.each<[string, string, string[]]>([
    ["a mocked 401 counts on-401's", `{fetchMe: err(${HTTP_401})}`, ["signedOut"]],
    [
      "a mocked 403 counts on-403's",
      `{fetchMe: err({status: 403, message: "HTTP 403", body: None})}`,
      ["forbidden"],
    ],
    [
      "a mocked 503 counts on-5xx's",
      `{fetchMe: err({status: 503, message: "HTTP 503", body: None})}`,
      ["down"],
    ],
    [
      "a mocked 404 counts none, as no status handler takes it",
      `{fetchMe: err({status: 404, message: "HTTP 404", body: None})}`,
      [],
    ],
    ["a delayed 401 counts on-401's", `{fetchMe: delay(10, err(${HTTP_401}))}`, ["signedOut"]],
    [
      "a status that is no literal counts every one",
      `{fetchMe: err({status: code(), message: "HTTP 401", body: None})}`,
      HANDLERS,
    ],
    [
      "an HttpError that is no record literal counts every one",
      `{fetchMe: err(failure())}`,
      HANDLERS,
    ],
    ["an ok counts none", `{fetchMe: ok({name: "Ada"})}`, []],
  ])("in a reducer-test, %s", async (_, mocks, used) => {
    expect(handlersUsed(await coverageOf(program(reducerTest("load", mocks))))).toEqual(used);
  });

  it.each<[string, string, string, string[]]>([
    [
      "an error of an alias of HttpError counts every one",
      "loadAlias",
      "{fetchAlias: err(failure())}",
      HANDLERS,
    ],
    ["a Text error counts none", "store", `{save: err("disk full")}`, []],
    ["a record error with no status counts none", "hash", `{digest: err({reason: "x"})}`, []],
    [
      "a record error of another type counts the one for the status it spells",
      "deny",
      `{refuse: err({status: 403, why: "x"})}`,
      ["forbidden"],
    ],
  ])("in a reducer-test, %s", async (_, target, mocks, used) => {
    expect(handlersUsed(await coverageOf(program(reducerTest(target, mocks))))).toEqual(used);
  });

  it.each<[string, string, string[]]>([
    [
      "a from-log mock of an effect failing with HttpError counts every one",
      "{fetchMe: from-log}",
      HANDLERS,
    ],
    [
      "a from-log mock of an alias of HttpError counts every one",
      "{fetchAlias: from-log}",
      HANDLERS,
    ],
    ["a from-log mock of an effect failing with Text counts none", "{save: from-log}", []],
    ["a from-log mock of an effect failing with a record counts none", "{digest: from-log}", []],
    [
      "a mocked 403 counts on-403's",
      `{fetchMe: err({status: 403, message: "HTTP 403", body: None})}`,
      ["forbidden"],
    ],
    [
      "a mocked HttpError that is no record literal counts every one",
      "{fetchMe: err(failure())}",
      HANDLERS,
    ],
  ])("in an episode-test, %s", async (_, mocks, used) => {
    expect(handlersUsed(await coverageOf(program(episodeTest(mocks))))).toEqual(used);
  });

  it.each<[string, string, string[]]>([
    ["a 401 with on-401 only", "{on-401: signedOut}", ["signedOut"]],
    ["a 401 with on-403 only", "{on-403: forbidden}", []],
    ["a 401 with no status handler", '{base-url: "/"}', []],
  ])("names only what app.http names: %s", async (_, http, used) => {
    const src = program(reducerTest("load", `{fetchMe: err(${HTTP_401})}`), http);
    expect(handlersUsed(await coverageOf(src))).toEqual(used);
  });

  it("names none in a program with no app.http", async () => {
    const src = program(reducerTest("load", `{fetchMe: err(failure())}`), null);
    expect(handlersUsed(await coverageOf(src))).toEqual([]);
  });

  it.each<[string, string, boolean]>([
    ["a status it takes", HTTP_401, true],
    ["a status it does not take", `{status: 404, message: "HTTP 404", body: None}`, false],
  ])("counts the effects a counted handler emits: %s", async (_, error, emitted) => {
    const cov = await coverageOf(program(reducerTest("load", `{fetchMe: err(${error})}`)));
    expect(cov.effects.used.includes("forget")).toBe(emitted);
  });
});

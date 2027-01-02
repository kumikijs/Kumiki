import { describe, expect, it } from "vitest";
import { checkSource } from "./helpers/diagnostics.ts";

/** A program declaring `fetchMe` on `cap` with `out=out`, among `types`. */
const program = (out: string, cap = "http.get", types = ""): string => `type Me = {name: Text}
${types}
effect fetchMe cap=${cap} in=Unit out=${out} map-request={url: "/me", decode: Decoder.Json(Me)}
reducer boot on=app.start do= emit fetchMe()
tile App = column(text("x"))
app A
    caps   = [${cap}]
    routes = {"/" -> App, "/404" -> App}
    init   = []`;

const diagnostics = (src: string) =>
  checkSource(src).map((e) => `${e.code} ${e.pos.line} ${e.message}`);

const declaredError = (error: string, cap = "http.get"): string =>
  `E0307 3 effect "fetchMe" with cap=${cap} declares its error as ${error}, but ${cap} fails with an HttpError — declare out=Result(Me, HttpError)`;

describe("an effect on an HTTP request capability", () => {
  it.each([
    ["HttpError", "Result(Me, HttpError)", ""],
    ["an alias of HttpError", "Result(Me, Failure)", "type Failure = HttpError"],
    ["an alias of the whole Result", "MeResult", "type MeResult = Result(Me, HttpError)"],
    ["a generic alias of the Result", "Res(Me)", "type Res(T) = Result(T, HttpError)"],
    [
      "a record of an HttpError's fields",
      "Result(Me, Lookalike)",
      "type Lookalike = {status: Int, message: Text, body: Option(Text)}",
    ],
  ])("may declare its error as %s", (_, out, types) => {
    expect(diagnostics(program(out, "http.get", types))).toEqual([]);
  });

  it.each([
    ["Text", "Result(Me, Text)", "", "Text"],
    [
      "a record with no body",
      "Result(Me, Refusal)",
      "type Refusal = {status: HttpStatus, message: Text}",
      "Refusal",
    ],
    [
      "an alias of a Result whose error is no HttpError",
      "Fetched",
      "type Fetched = Result(Me, Text)",
      "Text",
    ],
  ])("is E0307 when it declares its error as %s", (_, out, types, error) => {
    expect(diagnostics(program(out, "http.get", types))).toEqual([declaredError(error)]);
  });

  it("is E0307 when its out= is no Result, naming the Result that declares the failure", () => {
    expect(diagnostics(program("Me"))).toEqual([
      'E0307 3 effect "fetchMe" with cap=http.get declares out=Me, which is no Result, but http.get fails with an HttpError — declare out=Result(Me, HttpError)',
    ]);
  });

  it.each([
    "http.get",
    "http.post",
    "http.put",
    "http.patch",
    "http.delete",
  ])("holds for cap=%s", (cap) => {
    expect(diagnostics(program("Result(Me, Text)", cap))).toEqual([declaredError("Text", cap)]);
  });

  it.each([
    ["naming a type no program declares", "Nope", "", "E0117"],
    ["whose error is a type no program declares", "Result(Me, Nope)", "", "E0117"],
    [
      "naming a Result of one argument through an alias",
      "Broken",
      "type Broken = Result(Me)",
      "E0210",
    ],
  ])("leaves an out= %s to the report on that type", (_, out, types, code) => {
    expect(diagnostics(program(out, "http.get", types)).map((d) => d.split(" ")[0])).toEqual([
      code,
    ]);
  });
});

describe("an effect on a capability that sends no HTTP request", () => {
  it.each([
    ["crypto.hash", "Me"],
    ["crypto.hash", "Result(Me, Text)"],
    ["analytics.send", "Result(Unit, {status: Int, message: Text})"],
  ])("is not this check's: cap=%s out=%s", (cap, out) => {
    expect(diagnostics(program(out, cap)).filter((d) => d.startsWith("E0307"))).toEqual([]);
  });

  it("is not this check's for cap=http.cancel, which cancels a request rather than sending one", () => {
    const src = `effect stop cap=http.cancel in=EffectId out=Unit
reducer boot on=app.start do= emit stop(EffectId("x"))
tile App = column(text("x"))
app A
    caps   = [http.cancel]
    routes = {"/" -> App, "/404" -> App}
    init   = []`;
    expect(diagnostics(src).filter((d) => d.startsWith("E0307"))).toEqual([]);
  });
});

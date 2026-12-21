import type { AppShape } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { loadApp } from "./helpers/module.ts";

/**
 * A program declaring `probe` with `out=out`, on a capability that has no failure type of its
 * own.
 */
const program = (out: string): string => `type Me = {name: Text}
type Failure = HttpError
type Res(T) = Result(T, HttpError)
type Fails(E) = Result(Me, E)
type MeResult = Result(Me, HttpError)
type Lookalike = {status: HttpStatus, message: Text, body: Option(Text)}
type Refusal = {status: Int, message: Text}
type Odd = {status: Text}

effect probe cap=crypto.hash in=Text out=${out}

tile App = text("probe")

app Probe
    caps   = [crypto.hash]
    routes = {"/" -> App, "/404" -> App}
`;

describe("an effect's spec carries `httpError` when it is declared to fail with an `HttpError`", () => {
  it.each<[string, string, boolean]>([
    ["an HttpError", "Result(Me, HttpError)", true],
    ["an alias of HttpError", "Result(Me, Failure)", true],
    ["a generic alias of the Result", "Res(Me)", true],
    ["a generic alias given HttpError", "Fails(HttpError)", true],
    ["an alias of the whole Result", "MeResult", true],
    ["a record of an HttpError's fields", "Result(Me, Lookalike)", true],
    ["a record whose status is an Int", "Result(Me, Refusal)", false],
    ["a generic alias given another record", "Fails(Refusal)", false],
    ["a record whose status is Text", "Result(Me, Odd)", false],
    ["Text", "Result(Me, Text)", false],
    ["no Result", "Me", false],
  ])("%s", async (_, out, flagged) => {
    const app = await loadApp<AppShape>(program(out), "http-error-flag");
    expect(app.effects.probe?.httpError === true).toBe(flagged);
  });
});

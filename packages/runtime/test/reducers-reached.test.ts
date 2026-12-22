import type { AppShape, ReducerSpec } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { reducersReached } from "../src/core/effects.ts";

const reducer = (name: string, event: ReducerSpec["event"]): ReducerSpec => ({
  name,
  event,
  apply: () => ({ slots: {}, emits: [] }),
});
const onResult = (effect: string, outcome: "ok" | "err"): ReducerSpec["event"] => ({
  kind: "effect",
  effect,
  outcome,
});

// `save`'s `.ok` reducer `saved`, its two `.err` reducers `failed` and `logged`, `refresh`'s
// `.err` reducer `refreshFailed`, and `signedOut` on its `app.http-401` event.
const REDUCERS: ReducerSpec[] = [
  reducer("saved", onResult("save", "ok")),
  reducer("failed", onResult("save", "err")),
  reducer("refreshFailed", onResult("refresh", "err")),
  reducer("signedOut", { kind: "lifecycle", name: "app.http-401" }),
  reducer("logged", onResult("save", "err")),
];

// `save` is declared to fail with an `HttpError`, so a status its `err` carries routes.
const EFFECTS = { save: { httpError: true } };

const failure = (status: number) => ({ status, message: `HTTP ${status}` });

describe("reducersReached", () => {
  it.each<[string, AppShape["http"], "ok" | "err", unknown, string[]]>([
    ["an `ok` result reaches the effect's `.ok` reducers", undefined, "ok", 1, ["saved"]],
    [
      "an `ok` result carrying a status reaches no status handler",
      { on401: "signedOut" },
      "ok",
      failure(401),
      ["saved"],
    ],
    [
      "an `err` reaches the effect's `.err` reducers, in declaration order",
      undefined,
      "err",
      failure(401),
      ["failed", "logged"],
    ],
    [
      "an `err` whose status `app.http` names a reducer reaches it after them",
      { on401: "signedOut" },
      "err",
      failure(401),
      ["failed", "logged", "signedOut"],
    ],
    [
      "a reducer `app.http` names that is another effect's `.err` reducer is reached",
      { on5xx: "refreshFailed" },
      "err",
      failure(503),
      ["failed", "logged", "refreshFailed"],
    ],
    [
      "a reducer `app.http` names that is one of the effect's `.err` reducers is reached once, where it is declared",
      { on5xx: "failed" },
      "err",
      failure(503),
      ["failed", "logged"],
    ],
    [
      "a reducer `app.http` names that is the effect's `.ok` reducer is reached after its `.err` reducers",
      { on401: "saved" },
      "err",
      failure(401),
      ["failed", "logged", "saved"],
    ],
    [
      "a status `app.http` names no reducer for adds none",
      { on401: "signedOut" },
      "err",
      failure(404),
      ["failed", "logged"],
    ],
    [
      "an `err` carrying no status adds none",
      { on401: "signedOut" },
      "err",
      "boom",
      ["failed", "logged"],
    ],
    [
      "a name no reducer has adds none",
      { on401: "missing" },
      "err",
      failure(401),
      ["failed", "logged"],
    ],
  ])("%s", (_, http, outcome, value, names) => {
    const reached = reducersReached(
      { reducers: REDUCERS, http, effects: EFFECTS },
      "save",
      outcome,
      value,
    );
    expect(reached.map((r) => r.name)).toEqual(names);
  });

  it("an `err` of an effect not declared to fail with an `HttpError` reaches no status handler", () => {
    const app = { reducers: REDUCERS, http: { on401: "signedOut" }, effects: { save: {} } };
    const reached = reducersReached(app, "save", "err", failure(401));
    expect(reached.map((r) => r.name)).toEqual(["failed", "logged"]);
  });
});

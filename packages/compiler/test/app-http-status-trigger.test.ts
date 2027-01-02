import { describe, expect, it } from "vitest";
import { checkSource } from "./helpers/diagnostics.ts";

type Parts = { trigger?: string; body?: string; http?: string; refresh?: string; rest?: string };

/** An app whose reducer `expired` runs on `trigger`, and whose effect `refresh` is `refresh`. */
const program = ({
  trigger = "app.http-401",
  body = "()",
  http = "on-401: expired",
  refresh = "in=Unit out=Result(Text, HttpError)",
  rest = "",
}: Parts): string => `
slot msg    : Text = "-"
slot status : Int  = 0
effect me cap=http.get
          in=Unit
          out=Result(Text, HttpError)
          map-request={url: "/api/me", decode: Decoder.Text}
effect refresh cap=http.post ${refresh}
               map-request={url: "/api/refresh", decode: Decoder.Text}
reducer expired on=${trigger} do= ${body}
tile Home = page(text(msg))
${rest}
app A
    caps   = [http.get, http.post]
    routes = {"/" -> Home}
    init   = [me()]
    http   = {${http}}
`;

const found = (parts: Parts): string[] =>
  checkSource(program(parts)).map((e) => `${e.code} ${e.message}`);

describe("a reducer on app.http-401, app.http-403 or app.http-5xx", () => {
  it.each([
    "app.http-401",
    "app.http-403",
    "app.http-5xx",
  ])("names the error and the effect that failed, on %s", (event) => {
    const trigger = `${event}($e, $effect)`;
    const body = `msg := $effect + " " + $e.message\n    status := $e.status`;
    expect(found({ trigger, body })).toEqual([]);
  });

  it.each([
    ["the error is an HttpError", "$e, _", "msg := $e", ["E0201 Expected Text but got HttpError"]],
    ["the effect is a Text", "_, $n", "status := $n", ["E0201 Expected Int but got Text"]],
  ])("types them: %s", (_, binds, body, messages) => {
    expect(found({ trigger: `app.http-401(${binds})`, body })).toEqual(messages);
  });

  it.each([
    ["$1", "msg := $1.message", "E0103"],
    ["$2", "msg := $2", "E0103"],
    ["$event", "msg := $event.message", "E0245"],
  ])("says how to name them where the body reads %s", (_, body, code) => {
    const [message, ...others] = found({ body });
    expect(others).toEqual([]);
    expect(message).toMatch(new RegExp(`^${code} `));
    expect(message).toContain("on=app.http-401($error, $effect)");
  });

  it("holds the names to the rules of an effect's trigger", () => {
    expect(found({ trigger: "app.http-401($e, $e)" }).map((m) => m.slice(0, 5))).toEqual(["E0123"]);
    expect(found({ trigger: "app.http-401($event, _)" }).map((m) => m.slice(0, 5))).toEqual([
      "E0121",
    ]);
  });

  it("is the one event of `app` that names something", () => {
    expect(found({ trigger: "app.start($e)", http: "" })[0]).toMatch(/^E0000 Expected `do`/);
  });
});

describe("a reducer on an effect's outcome that reads $1", () => {
  it("is told how to name it", () => {
    const [message] = found({ trigger: "me.ok(_, _)", body: "msg := $1", http: "timeout: 5000" });
    expect(message).toContain("on=me.ok($value, $input)");
  });
});

describe("an effect that on-401 or on-403 names", () => {
  it.each(["on-401", "on-403"])("is one that takes nothing, in %s", (field) => {
    expect(found({ http: `${field}: refresh` })).toEqual([]);
  });

  it("is refused where it takes an input, as nothing gives it one", () => {
    const [message, ...others] = found({
      http: "on-401: refresh",
      refresh: "in=Text out=Result(Text, HttpError)",
    });
    expect(others).toEqual([]);
    expect(message).toBe(
      'E0201 Expected Unit but got Text: on-401 runs effect "refresh" with no input — ' +
        "declare in=Unit, and read what it needs from a slot",
    );
  });

  it("needs its capability listed", () => {
    const src = program({ http: "on-401: refresh" }).replace("[http.get, http.post]", "[http.get]");
    expect(checkSource(src).map((e) => e.code)).toEqual(["E0301"]);
  });

  it("is not taken by on-5xx, where retry sends a request again", () => {
    const [message, ...others] = found({ http: "on-5xx: refresh" });
    expect(others).toEqual([]);
    expect(message).toMatch(/^E0102 .*"refresh" is an effect.*retry=/);
  });

  it("gives way to a reducer of the same name", () => {
    const http = "on-401: refresh";
    const rest = `reducer refresh on=app.http-401 do= msg := "out"`;
    expect(found({ http, rest })).toEqual([]);
  });

  it("is undefined where there is neither", () => {
    expect(found({ http: "on-401: renew" }).map((m) => m.slice(0, 5))).toEqual(["E0102"]);
  });
});

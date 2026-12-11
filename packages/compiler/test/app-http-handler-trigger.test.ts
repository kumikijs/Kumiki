import { describe, expect, it } from "vitest";
import { checkSource, locatedSummariesOf } from "./helpers/diagnostics.ts";

const program = (handler: string, field = "on-401"): string => `
type Me = {name: Text}
slot session : Text = "user"
effect fetchMe cap=http.get
               in=Unit
               out=Result(Me, HttpError)
               map-request={url: "/api/me", decode: Decoder.Json(Me)}
effect probe cap=http.get
             in=Unit
             out=Result(HttpError, HttpError)
             map-request={url: "/api/probe"}
effect readDraft cap=storage.read
                 in=Unit
                 out=Result(Option(Text), Text)
                 map-request={key: "draft", decode: Decoder.Json(Text)}
reducer me on=fetchMe.ok($m, _) do= session := $m.name
reducer handler on=${handler} do= session := "signed out"
tile B = button(text="b")
tile App = column(text("session=" + session), B)
app Repro
    caps   = [http.get, storage.read]
    routes = {"/" -> App, "/404" -> App}
    init   = [fetchMe()]
    http   = {${field}: handler}
`;

const diagnosticsOf = (src: string): string[] =>
  checkSource(src).map((e) => `${e.code} ${e.message}`);

const mismatch = (got: string, trigger: string, name: string, status = "401"): string =>
  `E0201 Expected HttpError but got ${got}: on-${status} calls reducer "handler" with the HttpError ` +
  `a ${status} response fails with, but its trigger ${trigger} types ${name} as ${got} — ` +
  `declare the reducer on=app.http-${status}`;

describe("app.http: a status handler's trigger", () => {
  it.each([
    ["an effect's .ok, bound", "fetchMe.ok($user, _)", mismatch("Me", "fetchMe.ok", "$1")],
    ["an effect's .ok, unbound", "fetchMe.ok(_, _)", mismatch("Me", "fetchMe.ok", "$1")],
    ["a storage effect's .err", "readDraft.err($e, _)", mismatch("Text", "readDraft.err", "$1")],
    ["app.error", "app.error", mismatch("PanicInfo", "app.error", "$event")],
    ["route.error", 'route.error("/")', mismatch("RouteErrorInfo", 'route.error("/")', "$event")],
    ["route.enter", 'route.enter("/")', mismatch("Route", 'route.enter("/")', "$route")],
    ["route.leave", 'route.leave("/")', mismatch("Route", 'route.leave("/")', "$route")],
  ])("reports %s, which types the payload as no HttpError", (_, trigger, message) => {
    expect(diagnosticsOf(program(trigger))).toEqual([message]);
  });

  it.each([
    ["app.http-401", "app.http-401"],
    ["an http effect's .err", "fetchMe.err($e, _)"],
    ["an effect's .ok that delivers an HttpError", "probe.ok($h, _)"],
    ["a ui event", "ui.click(B)"],
    ["app.start", "app.start"],
    ["a timer", "timer(1s)"],
  ])("accepts %s", (_, trigger) => {
    expect(diagnosticsOf(program(trigger))).toEqual([]);
  });

  it.each([
    ["on-401", "401"],
    ["on-403", "403"],
    ["on-5xx", "5xx"],
  ])("checks %s against the status it routes", (field, status) => {
    expect(diagnosticsOf(program("fetchMe.ok($user, _)", field))).toEqual([
      mismatch("Me", "fetchMe.ok", "$1", status),
    ]);
  });

  it("reports at the name the field writes", () => {
    const src = program("fetchMe.ok($user, _)");
    const line = src.split("\n").findIndex((l) => l.includes("http   = {")) + 1;
    const col = src.split("\n")[line - 1]?.indexOf("handler") ?? -1;
    expect(locatedSummariesOf(src).map((s) => s.split(" ").slice(0, 2))).toEqual([
      ["E0201", `${line}:${col + 1}`],
    ]);
  });
});

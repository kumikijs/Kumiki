import { describe, expect, it } from "vitest";
import { checkSource, locatedSummariesOf } from "./helpers/diagnostics.ts";

const READS_NOTHING = `session := "signed out"`;

const program = (trigger: string, field = "on-401", body = READS_NOTHING): string => `
type Me = {name: Text}
slot session : Text = "user"
slot seen : Map(Text, Text) = {}
slot pick : Option(Text) = None
effect fetchMe cap=http.get
               in=Unit
               out=Result(Me, HttpError)
               map-request={url: "/api/me", decode: Decoder.Json(Me)}
effect probe cap=http.get
             in=Unit
             out=Result(HttpError, HttpError)
             map-request={url: "/api/probe"}
effect logout cap=http.post
              in=Unit
              out=Result(Unit, HttpError)
              map-request={url: "/api/logout", body: "bye"}
effect readDraft cap=storage.read
                 in=Unit
                 out=Result(Option(Text), Text)
                 map-request={key: "draft", decode: Decoder.Json(Text)}
reducer me on=fetchMe.ok($m, _) do= session := $m.name
reducer handler on=${trigger} do= ${body}
tile B = button(text="b")
tile App = column(text("session=" + session), B)
app Repro
    caps   = [http.get, http.post, storage.read]
    routes = {"/" -> App, "/404" -> App}
    init   = [fetchMe()]
    http   = {${field}: handler}
`;

const diagnosticsOf = (src: string): string[] =>
  checkSource(src).map((e) => `${e.code} ${e.message}`);

const call = (status: string): string =>
  `on-${status} calls reducer "handler" with the HttpError a ${status} response fails with`;

const remedy = (name: string, status: string): string =>
  `name a reducer that does not read ${name}, such as one on=app.http-${status}`;

const typed = (got: string, trigger: string, name: string, status = "401"): string =>
  `E0201 Expected HttpError but got ${got}: ${call(status)}, but its trigger ${trigger} types ` +
  `${name} as ${got} — ${remedy(name, status)}`;

const unfilled = (name: string, status = "401"): string =>
  `E0201 Expected HttpError but got ${name}: ${call(status)}, but its body reads ${name}, ` +
  `which that call does not fill — ${remedy(name, status)}`;

describe("app.http: a status handler's trigger", () => {
  it.each([
    ["an effect's .ok that binds $1", "fetchMe.ok($user, _)", typed("Me", "fetchMe.ok", "$user")],
    [
      "a storage effect's .err that binds $1",
      "readDraft.err($e, _)",
      typed("Text", "readDraft.err", "$e"),
    ],
  ])("reports %s as no HttpError, whether or not the body reads it", (_, trigger, message) => {
    expect(diagnosticsOf(program(trigger))).toEqual([message]);
  });

  it.each([
    ["app.error", "app.error", "$event.message", typed("PanicInfo", "app.error", "$event")],
    [
      "route.error, its $event",
      'route.error("/")',
      "$event.message",
      typed("RouteErrorInfo", 'route.error("/")', "$event"),
    ],
    [
      "route.error, its $route",
      'route.error("/")',
      "$route.path",
      typed("Route", 'route.error("/")', "$route"),
    ],
    [
      "route.enter",
      'route.enter("/")',
      "$route.path",
      typed("Route", 'route.enter("/")', "$route"),
    ],
    [
      "route.leave",
      'route.leave("/")',
      "$route.path",
      typed("Route", 'route.leave("/")', "$route"),
    ],
    ["a ui event, its $event", "ui.click(B)", "$event.value", unfilled("$event")],
    ["a ui event, its $el", "ui.click(B)", "$el.id", unfilled("$el")],
    ["tile.mount", "tile.mount(B)", "$el.id", unfilled("$el")],
    ["app.start", "app.start", "$event.message", unfilled("$event")],
    ["a timer", "timer(1s)", "$event.message", unfilled("$event")],
    ["app.http-401", "app.http-401", "$event.message", unfilled("$event")],
    ["an http effect's .err", "fetchMe.err($e, _)", "$event.message", unfilled("$event")],
  ])("reports %s when the body reads it", (_, trigger, read, message) => {
    expect(diagnosticsOf(program(trigger, "on-401", `session := ${read}`))).toEqual([message]);
  });

  it.each([
    ["the index a write goes through", `seen[$event.value] := "y"`],
    ["an if", `if true then session := $event.value else session := "n"`],
    ["a for", "for w in [1] { session := $event.value }"],
    ["a match arm", "match pick with\n    | Some(p) -> session := $event.value\n    | None -> ()"],
    ["a let", "let v = $event.value\n    session := v"],
  ])("reports a read in %s", (_, body) => {
    expect(diagnosticsOf(program("ui.click(B)", "on-401", body))).toEqual([unfilled("$event")]);
  });

  it.each([
    ["app.http-401", "app.http-401"],
    ["another status's app.http trigger", "app.http-5xx"],
    ["an http effect's .err", "fetchMe.err($e, _)"],
    ["an effect's .ok that delivers an HttpError", "probe.ok($h, _)"],
    ["an effect's .ok that binds no $1", "fetchMe.ok(_, _)"],
    ["an effect's .ok that binds nothing", "logout.ok()"],
    ["a ui event", "ui.click(B)"],
    ["tile.mount", "tile.mount(B)"],
    ["app.start", "app.start"],
    ["a timer", "timer(1s)"],
    ["app.error", "app.error"],
    ["route.error", 'route.error("/")'],
    ["route.enter", 'route.enter("/")'],
  ])("accepts %s when the body reads nothing the call does not fill", (_, trigger) => {
    expect(diagnosticsOf(program(trigger))).toEqual([]);
  });

  it.each([
    ["a let", `let $event = "x"\n    session := $event`],
    ["a match arm", "match pick with\n    | Some($event) -> session := $event\n    | None -> ()"],
  ])("accepts a body that reads the $event it declares in %s", (_, body) => {
    expect(diagnosticsOf(program("ui.click(B)", "on-401", body))).toEqual([]);
  });

  it.each([
    ["on-401", "401"],
    ["on-403", "403"],
    ["on-5xx", "5xx"],
  ])("checks %s against the status it routes", (field, status) => {
    expect(diagnosticsOf(program("fetchMe.ok($user, _)", field))).toEqual([
      typed("Me", "fetchMe.ok", "$user", status),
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

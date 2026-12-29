import { describe, expect, it } from "vitest";
import { summariesOf } from "./helpers/diagnostics.ts";
import { withButtonApp } from "./helpers/programs.ts";

const summaries = (caps: string, defs: string) => summariesOf(withButtonApp(defs, { caps }));

const FAILS = "{message: Text}";
const POSITION = "{latitude: Float, longitude: Float, accuracy: Float}";

describe("the request an effect on a capability of the page makes", () => {
  it.each([
    ["clipboard.write", "in=Text"],
    ["clipboard.write", "in=Int map-request=$1.show"],
    ["clipboard.write", 'in=Int map-request=if $1 > 0 then "some" else "none"'],
    ["nav.push", "in={path: Text}"],
    ["nav.push", 'in=Text map-request={path: "/todos/{id}", params: {"id": $1}, external: false}'],
    ["nav.replace", 'in=Text map-request={path: "/find", query: {"q": $1}}'],
    ["nav.back", "in=Unit"],
    ["log.write", "in=Text"],
    ["notification.show", 'in=Text map-request={kind: "info", text: $1}'],
    [
      "notification.show",
      'in=Text map-request={kind: "info", text: $1, duration: Some(Duration.s(2))}',
    ],
  ])("is taken: %s %s", (cap, rest) => {
    expect(summaries(cap, `effect e cap=${cap} ${rest} out=Result(Unit, ${FAILS})`)).toEqual([]);
  });

  it.each([
    ["in=Unit"],
    ["in={high-accuracy: Bool, timeout: Duration}"],
    ["in=Unit map-request={high-accuracy: true, timeout: Duration.s(10), max-age: Duration.m(1)}"],
  ])("is taken: geo.read %s", (rest) => {
    const effect = `effect e cap=geo.read ${rest} out=Result(${POSITION}, ${FAILS})`;
    expect(summaries("geo.read", effect)).toEqual([]);
  });

  it.each([
    [
      "clipboard.write",
      "in=Int",
      `E0201 Expected Text but got Int: with no map-request, effect "e"'s input is the clipboard.write request`,
    ],
    [
      "clipboard.write",
      "in=Text map-request={text: $1}",
      "E0201 Expected Text but got {text: Text}",
    ],
    [
      "clipboard.write",
      "in=Int map-request=if $1 > 0 then 1 else 2",
      "E0201 Expected Text but got Int",
    ],
    [
      "nav.push",
      "in=Text",
      'E0309 effect "e" with cap=nav.push makes an incomplete request: its input is Text, which has no field "path" — the nav.push request needs {path: Text}',
    ],
    [
      "nav.replace",
      "in=Text map-request={to: $1}",
      'E0215 The nav.replace request has no field "to" (accepted: path, params, query, external)',
    ],
    [
      "nav.push",
      'in=Text map-request={path: "/todos/{id}"}',
      'W0223 effect "e" goes to "/todos/{id}" with "{id}" left in it: params has no "id" (see docs/spec/routing.md)',
    ],
    [
      "notification.show",
      "in=Text map-request={text: $1}",
      'E0309 effect "e" with cap=notification.show makes an incomplete request: its map-request names no "kind" — the notification.show request needs {kind: Text, text: Text}',
    ],
  ])("is refused: %s %s", (cap, rest, report) => {
    const reports = summaries(cap, `effect e cap=${cap} ${rest} out=Result(Unit, ${FAILS})`);
    expect([...new Set(reports)]).toEqual([report]);
  });

  const REQUEST = "{high-accuracy: Bool, timeout: Duration, max-age: Duration}";

  it.each([
    [
      "in=Unit map-request={max-wait: Duration.s(1)}",
      'E0215 The geo.read request has no field "max-wait" (accepted: high-accuracy, timeout, max-age)',
    ],
    [
      "in={timout: Duration}",
      'E0215 The geo.read request has no field "timout" — did you mean "timeout"? (accepted: high-accuracy, timeout, max-age)',
    ],
    [
      "in=Duration",
      `E0201 Expected ${REQUEST} but got Duration: with no map-request, effect "e"'s input is the geo.read request`,
    ],
    [
      "in=Unit map-request=5",
      `E0201 Expected ${REQUEST} but got Int: it is the geo.read request effect "e"'s map-request builds`,
    ],
  ])("is refused: geo.read %s", (rest, report) => {
    const effect = `effect e cap=geo.read ${rest} out=Result(${POSITION}, ${FAILS})`;
    expect(summaries("geo.read", effect)).toEqual([report]);
  });

  it("may be a value with more than the request, for a reducer to read back", () => {
    const effect = `effect e cap=geo.read in={timeout: Duration, about: Text} out=Result(${POSITION}, ${FAILS})`;
    expect(summaries("geo.read", effect)).toEqual([]);
  });

  it("is refused where a request that needs no field, under a base-url, is no record", () => {
    const defs = "effect e cap=http.get in=Text out=Result(Text, HttpError)";
    const source = withButtonApp(defs, { caps: "http.get" });
    expect(summariesOf(`${source}\n    http = {base-url: "/api"}`)).toEqual([
      expect.stringMatching(/^E0201 Expected \{url: Text, .*\} but got Text: with no map-request/),
    ]);
  });
});

describe("the failure of an effect on a capability of the page", () => {
  const notMessage = (cap: string, ok: string, err: string) =>
    `E0311 effect "e" with cap=${cap} declares its error as ${err}, but ${cap} delivers a failure as ${FAILS} — declare out=Result(${ok}, ${FAILS})`;

  it.each([
    ["clipboard.write", "in=Text", "Unit"],
    ["nav.push", "in={path: Text}", "Unit"],
    ["nav.replace", "in={path: Text}", "Unit"],
    ["geo.read", "in=Unit", POSITION],
  ])("%s declares a record of its message", (cap, input, ok) => {
    const effect = (err: string) => `effect e cap=${cap} ${input} out=Result(${ok}, ${err})`;
    expect(summaries(cap, effect("Text"))).toEqual([notMessage(cap, ok, "Text")]);
    expect(summaries(cap, `type Why = ${FAILS}\n${effect("Why")}`)).toEqual([]);
  });

  it.each([
    "clipboard.write",
    "nav.push",
    "nav.replace",
    "geo.read",
  ])("is bound with that type off %s, whatever its out= declares", (cap) => {
    const input = cap === "geo.read" ? "Unit" : cap === "clipboard.write" ? "Text" : "{path: Text}";
    const defs = `slot n : Int = 0
effect e cap=${cap} in=${input} out=Unit
reducer bad on=e.err($e, _) do= n := $e`;
    expect(summaries(cap, defs)).toContain("E0201 Expected Int but got {message: Text}");
  });

  it("is bound with that type", () => {
    const defs = `slot why : Text = ""
slot n   : Int  = 0
effect copy cap=clipboard.write in=Text out=Result(Unit, ${FAILS})
reducer a on=copy.err($e, _) do= why := $e.message
reducer b on=copy.err($e, _) do= n := $e.message`;
    expect(summaries("clipboard.write", defs)).toEqual(["E0201 Expected Int but got Text"]);
  });
});

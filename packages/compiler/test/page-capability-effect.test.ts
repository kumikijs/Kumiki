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

  it("is refused where geo.read is asked by a field it has not", () => {
    const effect = `effect e cap=geo.read in=Unit map-request={max-wait: Duration.s(1)} out=Result(${POSITION}, ${FAILS})`;
    expect(summaries("geo.read", effect)).toEqual([
      expect.stringContaining('E0215 The geo.read request has no field "max-wait"'),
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

  it("is bound with that type", () => {
    const defs = `slot why : Text = ""
slot n   : Int  = 0
effect copy cap=clipboard.write in=Text out=Result(Unit, ${FAILS})
reducer a on=copy.err($e, _) do= why := $e.message
reducer b on=copy.err($e, _) do= n := $e.message`;
    expect(summaries("clipboard.write", defs)).toEqual(["E0201 Expected Int but got Text"]);
  });
});

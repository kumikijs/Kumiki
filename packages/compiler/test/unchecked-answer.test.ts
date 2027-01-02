import { describe, expect, it } from "vitest";
import { pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withButtonApp } from "./helpers/programs.ts";

/** Each diagnostic of an effect with these clauses, and the start of what it points at. */
const reported = (clauses: string, out = "Result(User, HttpError)", cap = "http.get") =>
  pointedDiagnosticsOf(
    withButtonApp(
      `type User   = {id: Int, name: Text}
type Nobody = Unit
type Image  = Bytes
type Photo  = Taken(Bytes) | Missing
type Plain  = {url: Text}
type Full   = {url: Text, decode: Decoder}
slot fast : Bool = false
fn plain(u: Text) -> Plain = {url: u}
fn full(u: Text) -> Full = {url: u, decode: Decoder.Json(User)}
effect load cap=${cap} out=${out} ${clauses}`,
      { caps: cap },
    ),
  ).map(({ code, message, text }) => ({ code, message, at: text.slice(0, 8) }));

const unchecked = (type: string, wayOut: string, at: string) => ({
  code: "W0236",
  message: `Effect "load" sends a request with no decode, so .ok is handed whatever the server sends as ${type}: ${wayOut} (see docs/spec/http.md)`,
  at,
});
const added = (type: string, at: string) =>
  unchecked(type, `add decode: Decoder.Json(${type}) to the request`, at);

describe("an effect over HTTP whose request has no decode", () => {
  it.each([
    "http.get",
    "http.post",
    "http.put",
    "http.patch",
    "http.delete",
  ])("is warned of on %s", (cap) => {
    expect(reported('in=Unit map-request={url: "/me"}', undefined, cap)).toEqual([
      added("User", '{url: "/'),
    ]);
  });

  it.each([
    "User",
    "List(User)",
    "Map(Text, User)",
    "{id: Int, name: Text}",
    "Text",
  ])("is told the decoder of what it answers: %s", (type) => {
    const out = `Result(${type}, HttpError)`;
    expect(reported('in=Unit map-request={url: "/me"}', out)).toEqual([added(type, '{url: "/')]);
  });

  it("is told the decoder that hands the bytes on where it answers a Bytes", () => {
    for (const type of ["Bytes", "Image"]) {
      expect(reported('in=Unit map-request={url: "/me"}', `Result(${type}, HttpError)`)).toEqual([
        unchecked(type, "add decode: Decoder.Bytes to the request", '{url: "/'),
      ]);
    }
  });

  it.each([
    "{photo: Bytes}",
    "List(Bytes)",
    "Photo",
  ])("is told of no decoder where its answer holds a Bytes: %s", (type) => {
    const wayOut =
      "no decoder reads a Bytes inside an answer's JSON, so declare in out= what that JSON holds";
    const out = `Result(${type}, HttpError)`;
    expect(reported('in=Unit map-request={url: "/me"}', out)).toEqual([
      unchecked(type, wayOut, '{url: "/'),
    ]);
    expect(reported("in=Plain", out)).toEqual([
      { ...unchecked(type, wayOut, ""), at: expect.stringContaining("Plain") },
    ]);
  });

  it("is told to name a type that no decoder is written with", () => {
    expect(reported('in=Unit map-request={url: "/me"}', "Result(On | Off, HttpError)")).toEqual([
      unchecked(
        "On | Off",
        "add decode: Decoder.Json(T) to the request, T being a type declared for that",
        '{url: "/',
      ),
    ]);
  });

  it("is warned of at each branch that has none", () => {
    const branch = 'if fast then {url: "/a", decode: Decoder.Json(User)} else {url: "/b"}';
    expect(reported(`in=Unit map-request=${branch}`)).toEqual([added("User", '{url: "/')]);
    const body = 'let u = "/a" in {url: u}';
    expect(reported(`in=Unit map-request=${body}`)).toEqual([added("User", "{url: u}")]);
  });

  it.each([
    ["in=Plain map-request=$1", "$1"],
    ['in=Unit map-request=plain("/a")', "plain("],
  ])("is warned of where the type of its request says so: %s", (clauses, at) => {
    expect(reported(clauses)).toEqual([
      {
        ...unchecked("User", "add decode: Decoder.Json(User) to the request", ""),
        at: expect.stringContaining(at),
      },
    ]);
  });

  it("is warned of at the input that is its request", () => {
    expect(reported("in=Plain")).toEqual([
      {
        ...unchecked(
          "User",
          "declare decode: Decoder in its in=, and emit it with Decoder.Json(User)",
          "",
        ),
        at: expect.stringContaining("Plain"),
      },
    ]);
  });

  it.each([
    ["a decoder", 'in=Unit map-request={url: "/a", decode: Decoder.Json(User)}'],
    ["a decoder its caller hands it", "in=Full"],
    ["a decoder its caller hands on", "in=Full map-request=$1"],
    ["a decoder a fn puts in", 'in=Unit map-request=full("/a")'],
    ["a key known as it runs", 'in=Text map-request={"url": "/a", $1: Decoder.Json(User)}'],
    ["a map", "in=Map(Text, Text)"],
  ])("is not warned of with %s", (_, clauses) => {
    expect(reported(clauses).filter((d) => d.code === "W0236")).toEqual([]);
  });

  it.each([
    "Result(Unit, HttpError)",
    "Result(Nobody, HttpError)",
  ])("is not warned of where it answers nothing: %s", (out) => {
    expect(reported('in=Unit map-request={url: "/a"}', out, "http.delete")).toEqual([]);
  });

  it("is not warned of over another capability", () => {
    const clauses = 'in=Unit map-request={key: "me"}';
    expect(reported(clauses, "Result(Option(User), Text)", "storage.read")).toEqual([]);
  });
});

import { readFileSync } from "node:fs";
import { check, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { applyFixPlan, planFix } from "../src/fix.ts";
import { seed } from "./helpers/files.ts";

const program = (clauses: string, out = "User"): string => `type User = {id: Int, name: Text}
type Plain = {url: Text}
slot fast : Bool = false
effect load cap=http.post in=Text out=Result(${out}, HttpError)
            ${clauses}
reducer go on=app.start do= emit load("a")
tile App = text("x")
app A
    caps   = [http.post]
    routes = {"/" -> App, "/404" -> App}
    init   = []
`;

const JSON_USER = "decode: Decoder.Json(User)";

describe("the decoder `kumiki fix` adds to a request that has none", () => {
  it.each([
    [
      "after the last field, past what its value holds",
      'map-request={url: "/a", body: Json({name: $1, tags: ["}", "a"]})}',
      `map-request={url: "/a", body: Json({name: $1, tags: ["}", "a"]}), ${JSON_USER}}`,
    ],
    [
      "on a line of its own, where the last field has one, and before a comment",
      `map-request={
              url: "/a",
              body: Json({name: $1})   # {the name}
            }`,
      `map-request={
              url: "/a",
              body: Json({name: $1}),
              ${JSON_USER}   # {the name}
            }`,
    ],
    [
      "after the comma the last field has, with one of its own",
      `map-request={
              url: "/a",
              body: Json([1, 2]),
            }`,
      `map-request={
              url: "/a",
              body: Json([1, 2]),
              ${JSON_USER},
            }`,
    ],
    [
      "in one line that ends in a comma",
      'map-request={url: "/a",}',
      `map-request={url: "/a", ${JSON_USER},}`,
    ],
    [
      "at each branch that has none",
      `map-request=if fast then {url: "/a"} else if $1 == "" then {url: "/b", ${JSON_USER}} else {url: "/c"}`,
      `map-request=if fast then {url: "/a", ${JSON_USER}} else if $1 == "" then {url: "/b", ${JSON_USER}} else {url: "/c", ${JSON_USER}}`,
    ],
    [
      "under a quoted key in a map",
      'map-request={"url": $1, "query": {"q": "a"}}',
      `map-request={"url": $1, "query": {"q": "a"}, "decode": Decoder.Json(User)}`,
    ],
    [
      "under a quoted key in a map whose first key is in parentheses",
      'map-request={("url"): $1}',
      `map-request={("url"): $1, "decode": Decoder.Json(User)}`,
    ],
  ])("goes %s", (_, clauses, repaired) => {
    const file = seed(program(clauses));
    expect(applyFixPlan(file, "W0236").blocked).toBeUndefined();
    expect(readFileSync(file, "utf8")).toBe(program(repaired));
    expect(check(parse(lex(program(repaired))))).toEqual([]);
  });

  it("reads the type `out=` declares", () => {
    const out = "Map(Text, List({at: Time, who: Option(User)}))";
    const file = seed(program('map-request={url: "/a"}', out));
    applyFixPlan(file, "W0236");
    expect(readFileSync(file, "utf8")).toBe(
      program(`map-request={url: "/a", decode: Decoder.Json(${out})}`, out),
    );
  });

  it("hands on the bytes of a Bytes", () => {
    const file = seed(program('map-request={url: "/a"}', "Bytes"));
    expect(applyFixPlan(file, "W0236").blocked).toBeUndefined();
    const repaired = program('map-request={url: "/a", decode: Decoder.Bytes}', "Bytes");
    expect(readFileSync(file, "utf8")).toBe(repaired);
    expect(check(parse(lex(repaired)))).toEqual([]);
  });

  it("keeps the line breaks the file has", () => {
    const file = seed(program('map-request={\n  url: "/a"\n}').replaceAll("\n", "\r\n"));
    applyFixPlan(file, "W0236");
    expect(readFileSync(file, "utf8")).toContain(`\r\n  url: "/a",\r\n  ${JSON_USER}\r\n}`);
  });

  it.each([
    ["a request that is computed", program("map-request=let r = {url: $1} in r")],
    ["a type no decoder is written with", program('map-request={url: "/a"}', "On | Off")],
    ["a type no decoder reads", program('map-request={url: "/a"}', "{photo: Bytes}")],
  ])("is not planned for %s", (_, source) => {
    const { patches, skipped } = planFix(seed(source), "W0236");
    expect(patches).toEqual([]);
    expect(skipped.map((s) => s.reason)).toEqual(["w0236-no-request-to-write-it-in"]);
  });
});

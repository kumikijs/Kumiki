import { generateDts, lex, parse } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { codesOf, pointedDiagnosticsOf } from "./helpers/diagnostics.ts";
import { withApp } from "./helpers/programs.ts";

const program = (out: string, decode: string, defs = "", cap = "http.get") =>
  withApp(
    `type Item = {id: Int}
slot n : Int = 0
${defs}
effect load cap=${cap} in=Unit out=Result(${out}, ${cap === "http.get" ? "HttpError" : "Text"})
            map-request={${cap === "http.get" ? 'url: "/x"' : 'key: "x"'}${decode}}
tile App = text("x")`,
    { caps: cap },
  );

const of = (out: string, decode: string, defs = "", cap = "http.get") =>
  pointedDiagnosticsOf(program(out, decode && `, decode: ${decode}`, defs, cap));

describe("Decoder.Response", () => {
  it.each([
    ["HttpResponse(List(Item))", "Decoder.Response(Decoder.Json(List(Item)))"],
    ["HttpResponse(Text)", "Decoder.Response(Decoder.Text)"],
    ["HttpResponse(Bytes)", "Decoder.Response(Decoder.Bytes)"],
    ["HttpResponse(Unit)", "Decoder.Response(Decoder.None)"],
    [
      "{status: HttpStatus, headers: Map(Text, Text), body: Text}",
      "Decoder.Response(Decoder.Text)",
    ],
  ])("gives .ok a %s", (out, decode) => {
    expect(of(out, decode)).toEqual([]);
  });

  it("is held to what out= declares", () => {
    const [found, ...rest] = of("List(Item)", "Decoder.Response(Decoder.Json(List(Item)))");
    expect(rest).toEqual([]);
    expect(found?.code).toBe("E0310");
    expect(found?.message).toContain("declare out=Result(HttpResponse(List(Item)), HttpError)");
  });

  it("is what an undecoded HttpResponse is told to read by", () => {
    const [found] = of("HttpResponse(List(Item))", "");
    expect(found?.code).toBe("W0236");
    expect(found?.message).toContain("add decode: Decoder.Response(Decoder.Json(List(Item)))");
  });

  it("holds the decoder of the body, which is no response", () => {
    const decode = "Decoder.Response(Decoder.Response(Decoder.Text))";
    expect(of("HttpResponse(Text)", decode).map((d) => d.code)).toContain("E0201");
    expect(codesOf(program("HttpResponse(Text)", ", decode: Decoder.Response()"))).toContain(
      "E0213",
    );
  });

  it("is refused where what is read is no response", () => {
    const [found] = of("Option(Text)", "Decoder.Response(Decoder.Text)", "", "storage.read");
    expect(found?.code).toBe("E0201");
    expect(found?.message).toContain("what is stored has no status and no headers");
  });
});

describe("the headers of an HttpError", () => {
  const handled = (body: string) =>
    of("Unit", "Decoder.None", `slot t : Text = ""\nreducer no on=load.err($e, _) do= ${body}`);

  it("are a map of texts", () => {
    expect(handled('t := $e.headers.get-or("retry-after", "0")')).toEqual([]);
    expect(handled('n := $e.headers.get-or("retry-after", "0")')[0]?.code).toBe("E0201");
  });

  it.each(["get", "has", "get-or"])("are never found by %s under a capital (W0241)", (method) => {
    const looked = (name: string) =>
      handled(
        `t := if true then $e.headers.${method}(${name}${method === "get-or" ? ', ""' : ""}).show else ""`,
      );
    expect(looked('"retry-after"')).toEqual([]);
    expect(looked('"Retry-After"')).toEqual([
      {
        code: "W0241",
        message:
          '"Retry-After" names no header here, as the headers of an answer are kept under their ' +
          'names in small letters — write "retry-after"',
        text: expect.stringMatching(/^"Retry-After"/),
      },
    ]);
  });

  it("are told of in a response decoded whole, and not in a map of the program's own", () => {
    const load = (body: string) =>
      of(
        "HttpResponse(Text)",
        "Decoder.Response(Decoder.Text)",
        `slot own : Map(Text, Text) = {}\nreducer yes on=load.ok($r, _) do= ${body}`,
      ).map((d) => d.code);
    expect(load('n := if $r.headers.has("X-Total") then 1 else 0')).toEqual(["W0241"]);
    expect(load('n := if own.has("X-Total") then $r.status else 0')).toEqual([]);
  });

  it("may be left out of an error a program writes, and nothing else of it may", () => {
    const error = (fields: string) =>
      codesOf(withApp(`fn e() -> HttpError = {${fields}}\ntile App = text(e().message)`));
    expect(error('status: 0, message: "x", body: None')).toEqual([]);
    expect(error('status: 0, message: "x", body: None, headers: {"a": "b"}')).toEqual([]);
    expect(error('status: 0, message: "x", headers: {}')).toEqual(["E0214"]);
  });

  it("may be left out by a provider", () => {
    const dts = generateDts(
      parse(lex(program("Unit", ", decode: Decoder.None").replace("http.get in", "custom.x in"))),
    );
    expect(dts).toContain("headers?: Record<string, string>");
  });
});

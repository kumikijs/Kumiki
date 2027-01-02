import { describe, expect, it } from "vitest";
import { applyFixPlan } from "../src/fix.ts";
import { read, seed } from "./helpers/files.ts";

const program = (name: string, decode = "", out = "Int") => `slot n : Int = 0
slot wait : Text = ""
effect load cap=http.get in=Unit out=Result(${out}, HttpError) map-request={url: "/n"${decode}}
reducer got on=load.ok($r, _) do= n := ${out === "Int" ? "$r" : "$r.body"}
reducer no on=load.err($e, _) do= wait := $e.headers.get-or("Accept", "").trim + $e.headers.get-or(${name}, "")
tile App = text("Accept")
app A
    caps   = [http.get]
    routes = {"/" -> App, "/404" -> App}
    init   = [load()]
`;
const READ = ", decode: Decoder.Json(Int)";

/** `source` with what `kumiki fix` writes for `code`. */
function fixed(source: string, code: string): string {
  const path = seed(source);
  applyFixPlan(path, code);
  return read(path);
}

describe("kumiki fix W0241", () => {
  it("writes the header's name in small letters where it is looked up, and nowhere else", () => {
    const after = fixed(program('"X-Retry-After"', READ), "W0241");
    expect(after).toBe(
      program('"x-retry-after"', READ).replace('get-or("Accept"', 'get-or("accept"'),
    );
  });
});

describe("kumiki fix W0236", () => {
  it("adds the decoder of a response whose headers the program reads", () => {
    const out = "HttpResponse(Int)";
    expect(fixed(program('"etag"', "", out), "W0236")).toBe(
      program('"etag"', ", decode: Decoder.Response(Decoder.Json(Int))", out),
    );
  });
});

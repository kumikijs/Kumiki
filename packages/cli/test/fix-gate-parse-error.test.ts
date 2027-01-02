import type { KumikiError } from "@kumikijs/compiler";
import { lex, parse, parseFailure } from "@kumikijs/compiler";
import { describe, expect, it } from "vitest";
import { gateComposed, rollbackLine } from "../src/fix.ts";
import { errorDiagnosticsOf } from "./helpers/diagnostics.ts";

/** A file whose one error is E0105. */
const SOURCE = `tile App = column(heading("hi"))
app A
    caps   = []
    routes = {"/" -> Ap}
    init   = []
`;

const errors = errorDiagnosticsOf(SOURCE);

/** What the parser says about `text`, which must not parse, alone and as a diagnostic. */
function parserError(text: string): { message: string; diagnostic: KumikiError } {
  try {
    parse(lex(text));
  } catch (e) {
    return { message: (e as Error).message, diagnostic: parseFailure(e) };
  }
  throw new Error("the text parses");
}

describe("gateComposed refuses a composed source that does not parse", () => {
  it.each([
    ["does not parse", SOURCE.replace('{"/" -> Ap}', '{"/" -> App')],
    ["does not lex", SOURCE.replace('{"/" -> Ap}', '{"/ -> App}')],
  ])("when it %s, with the parser's message", (_, broken) => {
    expect(errors.map((e) => e.code)).toEqual(["E0105"]);
    const { message, diagnostic } = parserError(broken);
    const verdict = gateComposed(errors, broken);
    expect(verdict.blocked).toEqual({ reason: "parse-error", message });
    expect(verdict.remaining).toEqual([...errors, diagnostic]);
    expect(rollbackLine({ ...verdict, regressionBlocked: true })).toBe(
      `fixes broke the file: ${message}`,
    );
  });
});

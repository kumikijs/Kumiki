import { describe, expect, it } from "vitest";
import { gateComposed, refusalLines } from "../src/fix.ts";
import { errorDiagnosticsOf } from "./helpers/diagnostics.ts";

/** A file whose one error is E0105. */
const SOURCE = `tile App = column(heading("hi"))
app A
    caps   = []
    routes = {"/" -> Ap}
    init   = []
`;

const errors = errorDiagnosticsOf(SOURCE);

describe("gateComposed refuses a composed source that does not parse", () => {
  it.each([
    [
      "does not parse",
      SOURCE.replace('{"/" -> Ap}', '{"/" -> App'),
      { line: 5, col: 5 },
      "Expected `,` or `}`, got `init`",
    ],
    [
      "does not lex",
      SOURCE.replace('{"/" -> Ap}', '{"/ -> App}'),
      { line: 4, col: 15 },
      "Unterminated string",
    ],
  ])("when it %s, with the syntax error", (_, broken, pos, reason) => {
    expect(errors.map((e) => e.code)).toEqual(["E0105"]);
    const message = `error E0000 parse-error at ${pos.line}:${pos.col}: ${reason}`;
    const verdict = gateComposed(errors, broken);
    expect(verdict.blocked).toEqual({ reason: "parse-error", message });
    expect(verdict.remaining).toEqual([
      ...errors,
      { code: "E0000", kind: "parse-error", message: reason, pos },
    ]);
    expect(refusalLines(verdict.blocked)).toEqual([
      `(auto-patch refused: the program would no longer parse: ${message})`,
    ]);
  });
});

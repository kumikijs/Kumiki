import type { LaidOutPast, StatementPart } from "../ast.ts";
import { placeOf } from "../program-files.ts";
import type { KumikiError } from "./context.ts";

/** How each part is told of, and written in braces. */
const PARTS: Record<StatementPart["name"], { keyword: string; called: string; braced: string }> = {
  consequent: { keyword: "if", called: "its `then`", braced: "then { … }" },
  alternate: { keyword: "if", called: "its `else`", braced: "else { … }" },
  for: { keyword: "for", called: "its body", braced: "for … in … { … }" },
  match: { keyword: "match", called: "its last arm", braced: "| … -> { … }" },
};

/** W0239: the lines say that `past` is not part of the body that takes it. */
export function misleadingLayout({ pos, part, bodyTokens, taker }: LaidOutPast): KumikiError {
  const { keyword, called, braced } = PARTS[part.name];
  const statement = `the \`${keyword}\` at ${placeOf(part.pos)}`;
  return {
    code: "W0239",
    kind: "misleading-layout",
    severity: "warning",
    message:
      taker === undefined
        ? `This statement is laid out after ${statement}, but ${called} has no braces and takes ` +
          `it. To end the \`${keyword}\` before it, write \`${braced}\`. To keep it in the ` +
          `\`${keyword}\`, indent it deeper than the \`${keyword}\``
        : `This \`else\` is laid out as that of ${statement}, but the \`if\` at ${placeOf(taker)} ` +
          `takes it. To give it to ${statement}, write that one as \`${braced}\``,
    pos,
    bodyTokens,
  };
}

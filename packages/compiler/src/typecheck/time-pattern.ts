import type { Expr } from "../ast.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { forEachEnd } from "./request-fields.ts";

const TOKENS = ["yyyy", "MM", "dd", "HH", "mm", "ss"];

// The `T` of an ISO 8601 time is a separator, and says so by standing between a day and an hour.
const READ = /^(?:yyyy|MM|dd(?:T(?=HH))?|HH|mm|ss)+$/;

/** What date-fns, CLDR and the like write for what a token reads, by the letter it repeats. */
const ELSEWHERE: ReadonlyMap<string, string> = new Map([
  ["y", "yyyy"],
  ["Y", "yyyy"],
  ["M", "MM"],
  ["d", "dd"],
  ["D", "dd"],
  ["h", "HH"],
  ["H", "HH"],
  ["m", "mm"],
  ["s", "ss"],
]);

/** The tokens that `letters` stands for in another library's pattern, where each of it does. */
function meant(letters: string): string | null {
  const tokens = [...letters.matchAll(/(.)\1*/g)].map(([run, letter = ""]) =>
    // Three letters of a month or a day are its name, which no token gives.
    run.length > 2 && letter.toLowerCase() !== "y" ? undefined : ELSEWHERE.get(letter),
  );
  return tokens.includes(undefined) ? null : tokens.join("");
}

/** Warns (W0237) of letters that no token reads, in the pattern a `format` of a `Time` is written with. */
export function checkTimePattern(
  pattern: Expr | undefined,
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  if (pattern === undefined) return;
  forEachEnd(pattern, sym, ctx, (end) => {
    if (end.kind !== "Str") return;
    const unread = [...new Set(end.value.match(/[A-Za-z]+/g))].filter((run) => !READ.test(run));
    if (unread.length === 0) return;
    const fixes = unread.flatMap((run) => {
      const tokens = meant(run);
      return tokens === null ? [] : [`"${tokens}" for "${run}"`];
    });
    errors.push({
      code: "W0237",
      kind: "unknown-time-token",
      severity: "warning",
      message:
        `"${end.value}" has letters that format has no token for: ${unread.map((run) => `"${run}"`).join(", ")}. ` +
        `The tokens are ${TOKENS.join(" / ")}${fixes.length === 0 ? "" : `; write ${fixes.join(", ")}`} ` +
        "(see docs/spec/stdlib.md)",
      pos: end.pos,
    });
  });
}

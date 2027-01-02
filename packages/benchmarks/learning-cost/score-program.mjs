// Score one Kumiki program against acceptance criteria: one scenario per criterion, each on a fresh
// mount. A program that does not build, or that was never written, meets none.

import { runScenarioSource } from "@kumikijs/cli";
import { compile } from "../../compiler/src/compile.ts";
import { LexError } from "../../compiler/src/lexer.ts";
import { ParseError } from "../../compiler/src/parser.ts";

/** Why `source` does not build, or null when it does. Only a lex or parse error is the program's. */
function buildFailure(source) {
  let result;
  try {
    result = compile(source, { runtimeSpecifier: "./runtime.js" });
  } catch (e) {
    if (e instanceof LexError || e instanceof ParseError) return "does not parse";
    throw e;
  }
  return result.kind === "ok" ? null : `does not build (${result.errors[0].code})`;
}

/** One line per failed step: which step, and what it found. */
const failedSteps = (report) =>
  report.steps.flatMap((s, i) =>
    s.ok
      ? []
      : [
          `step ${i} (${s.label ?? s.action ?? "mount"}): ${[
            ...(s.actionError === undefined ? [] : [`action failed: ${s.actionError}`]),
            ...s.errors.map((e) => `error: ${e}`),
            ...s.failures,
          ].join("; ")}`,
        ],
  );

/** Each criterion `source` fails, with why; a null `source` is a program that was not written. */
export async function failures(source, criteria) {
  const unbuilt = source === null ? "wrote no program" : buildFailure(source);
  if (unbuilt) return Object.fromEntries(criteria.map((c) => [c.name, [unbuilt]]));
  const failed = {};
  for (const c of criteria) {
    // One process runs every criterion. runScenarioSource clears the storage; the URL the last
    // one left is reset here, as a fresh `kumiki run` would start at `/`.
    globalThis.history?.replaceState(null, "", "/");
    const report = await runScenarioSource(source, c.scenario);
    if (!report.ok) failed[c.name] = failedSteps(report);
  }
  return failed;
}

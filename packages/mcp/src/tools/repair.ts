import {
  advisoryRepairs,
  applyFixPlan,
  formatDiagnostic,
  planFix,
  plural,
  proposalLines,
  requireSourceFile,
  runFixFromTest,
  runTests,
} from "@kumikijs/cli";
import { z } from "zod";
import { capsForInput, editAuthor, pathCapabilities, programPath } from "../input.ts";
import {
  ANSWER_LIMIT,
  blockedWire,
  boundedJson,
  DIAGNOSTIC_SHAPE,
  failed,
  fitting,
  patchWire,
  RUN_WARNINGS,
  refusedList,
  repairJson,
  serialiseFixFromTest,
  type ToolText,
  text,
  toDiagnostics,
  warningItems,
} from "../wire.ts";
import type { RegisterTool } from "./registrar.ts";

const includeSource = z
  .boolean()
  .optional()
  .describe(
    "Also return the whole program as `before` and `after`: its text, or in a program of several files each file's under its path. What was written is in the answer without it.",
  );

const LEFT_OUT =
  "`leftOut` counts the items that a long answer has no room for, under the name of their list.";

export function registerRepairTools(tool: RegisterTool): void {
  tool(
    "kumiki_fix",
    {
      title: "Plan or apply rule-based auto-fixes",
      access: "changes",
      description: `Typecheck a file and either propose auto-patches for repairable errors (e.g. misspelled names) or write them to disk. Default is dry-run (\`apply: false\`): it lists as \`fix:\` what a call with \`apply: true\` writes, and as \`refused:\` a repair that would add an error, with that error, or that changes a definition another agent locked. On apply, returns \`{ applied, patches, remaining, warnings }\`: \`patches\` holds what was written, each with its \`description\` and its \`changes\`, \`[{file?, line, definitions, before, after}]\`, the lines written in place of which; after re-typechecking, \`remaining\` holds the diagnostics with \`severity\` \`"error"\` and \`warnings\` those with \`"warning"\`. \`refused\` holds the repairs that were left out, each with its \`description\`, its \`changes\` and why as \`blocked\`. A refused write leaves the file unchanged with \`applied: 0\`, and \`blocked.reason\` says why: \`introduced\` (with the diagnostics the repair would have added), \`resolved-none\` or \`parse-error\` (with the parser \`message\`) from the regression gate, or \`locked\` (with the refusal \`message\`) when the repair changes a definition another agent holds an ownership lock on. The lock is asked first, so a repair both would refuse is \`locked\`. A \`writeError\` means the write did not land: it threw, or the file changed since the repair was planned. ${DIAGNOSTIC_SHAPE} Use \`only\` (e.g. "E0103") to restrict to a single diagnostic code. A warning is repaired only when \`only\` names its code, and the dry run says which of them have a repair. ${LEFT_OUT}`,
      inputSchema: {
        path: programPath,
        apply: z
          .boolean()
          .optional()
          .describe("Write patches to disk. Default false = dry-run planning."),
        only: z
          .string()
          .optional()
          .describe('Restrict to a specific diagnostic code (e.g. "E0103").'),
        includeSource,
        author: editAuthor,
        capabilities: pathCapabilities,
      },
    },
    async (input) => {
      const abs = requireSourceFile(input.path);
      const caps = capsForInput(input);
      if (input.apply) {
        const r = applyFixPlan(abs, input.only, caps, input.author);
        const body = repairJson(
          {
            applied: r.applied,
            patches: r.written.map(patchWire),
            remaining: toDiagnostics(r.remaining),
            warnings: toDiagnostics(r.warnings),
            ...refusedList(r.refused),
            ...(r.parseError ? { parseError: r.parseError } : {}),
            ...(r.regressionBlocked ? { regressionBlocked: r.regressionBlocked } : {}),
            ...(r.blocked ? { blocked: blockedWire(r.blocked) } : {}),
            ...(r.writeError ? { writeError: r.writeError } : {}),
          },
          input.includeSource ? r : undefined,
        );
        return r.remaining.length > 0 ? failed(body) : text(body);
      }
      const plan = planFix(abs, input.only, caps, input.author);
      const repairs = [...plan.patches, ...plan.refused.map((r) => r.patch)];
      const told = new Set([...repairs, ...plan.skipped].map((p) => p.diagnostic));
      const answer = (rows: string[]): ToolText => {
        const shown = fitting(rows);
        const left = rows.length - shown;
        const items = [rows.slice(0, shown).join("\n")];
        if (left > 0) {
          items.push(
            `left out: ${left} of ${rows.length} lines. Write these repairs with apply: true, or ask for those of one code with only.`,
          );
        }
        return plan.errors.length === 0 ? text(...items) : failed(...items);
      };
      const errors = plan.errors.filter((e) => !plan.targets.includes(e)).map(formatDiagnostic);
      const advisory = [
        ...plan.warnings.filter((w) => !told.has(w)).map(formatDiagnostic),
        ...advisoryRepairs(plan.warnings)
          .filter((code) => code !== input.only)
          .map((code) => `  repair ${code}: call again with only: "${code}"`),
      ];
      if (plan.targets.length === 0 && plan.errors.length === 0) {
        if (plan.warnings.length === 0) return text("no errors");
        return answer([`no errors (${plural(plan.warnings.length)})`, ...advisory]);
      }
      if (repairs.length === 0) {
        const unrepaired = plan.targets.map(formatDiagnostic);
        return answer(["(no auto-patches available)", ...unrepaired, ...errors, ...advisory]);
      }
      const unrepaired = plan.skipped.map(
        (s) => `${formatDiagnostic(s.diagnostic)} (no auto-patch)`,
      );
      return answer([...proposalLines(plan), ...unrepaired, ...errors, ...advisory]);
    },
  );

  tool(
    "kumiki_auto_patch",
    {
      title: "Fix a failing test (behavioral auto-patch)",
      access: "changes",
      description:
        "Repair a .kumiki file from a specific failing `test` definition. Two tiers: (1) if the file has compile errors blocking the test, rule-based fixes (planFixes) are proposed/applied first; (2) if the file compiles but the test fails, a literal in the tested definition or in what it refers to is changed, or the number a reducer adds or multiplies by. Default is dry-run (`apply: false`), which comes to the same and writes nothing. Each patch there is for the test is tried in turn until one is accepted: the patched source compiles, the named test passes, no test that passed before fails and it changes no definition another agent holds an ownership lock on (asked first, so a patch the lock and the tests would both refuse is `locked`). That one is `proposed` or `applied`, its `patch` with a `description` and `changes`: `[{file?, line, definitions, before, after}]`, the lines written in place of which. When none is accepted the outcome is `test-blocked`, with the first as `patch` and the others in `refused`, and nothing is written — the file is as tier (1) left it (unchanged when `compileFixes` is absent; carrying those compile fixes when present) — and `blocked.reason` says why: `parse-error`, `introduced` (with its diagnostics), `test-runner-threw` (with the runner's `message`), `named-test-missing`, `still-fails` (with the test's result), `regressed` (with the test names, and in `failingTests` the patched run's result for each one that still ran) or `locked` (with the refusal `message`). Returns a structured `FixFromTestOutcome` — inspect `status` (`already-pass` | `proposed` | `applied` | `test-blocked` | `compile-proposed` | `compile-blocked` | `compile-remaining` | `test-changed` | `no-patch` | `not-found` | `write-failed`). `test-changed` means a tier-1 fix renamed a section of the named test, so the test ran with that section for the first time, and fails (`failingTest`): the compile fixes are written and tier (2) is not tried, since the test's `expect` may be what is wrong; check it, then call again. `compile-blocked` means a tier-1 repair was found and refused — the file is unchanged, `compileErrors` is what it still has, and `blocked.reason` says which condition refused it: `introduced` (with the diagnostics it would have added), `resolved-none` or `parse-error` (with the parser's `message` — a repair rule emitted source that does not parse, which is a compiler-side defect rather than a pointless repair) from the regression gate, or `locked` (with the refusal `message`) when the repair changes a definition another agent holds an ownership lock on. `write-failed` carries `phase` (`compile` | `test`) and a `writeError` message; that write landed nothing, because it threw or because the file changed since the repair was planned (on a `test`-phase failure, the compile fixes counted in `compileFixes` were written earlier and stay). A `no-patch` from tier (1) carries the first unrepaired error's skip `reason`; when that is `close-names-tied` (two or more names equally close, so none was written), `candidates` lists them. " +
        `\`compileErrors\` and \`blocked.introduced\` are lists of diagnostics, errors only. Every outcome carries \`warnings\`: the diagnostics with \`severity\` \`"warning"\` on the file as the call leaves it, after every fix it wrote, listed there and nowhere else. \`compilePatches\` holds the compile fixes, those \`compileFixes\` counts. ${DIAGNOSTIC_SHAPE} ${LEFT_OUT}`,
      inputSchema: {
        path: programPath,
        testName: z.string().describe("The name of the failing `test` definition to fix."),
        apply: z
          .boolean()
          .optional()
          .describe("Write the patch to disk. Default false = propose only."),
        includeSource,
        author: editAuthor,
        capabilities: pathCapabilities,
      },
    },
    async (input, { signal }) => {
      const apply = input.apply === true;
      const outcome = await runFixFromTest(
        requireSourceFile(input.path),
        input.testName,
        apply,
        capsForInput(input),
        { signal, toolchainIcons: true, author: input.author },
      );
      const body = repairJson(
        serialiseFixFromTest(outcome),
        input.includeSource ? outcome : undefined,
      );
      const repaired = outcome.status === "already-pass" || (apply && outcome.ok);
      return repaired ? text(body) : failed(body);
    },
  );

  tool(
    "kumiki_test",
    {
      title: "Run in-language tests",
      access: "reads",
      description: `Compile a Kumiki program with \`test\` definitions included, mount it in a headless DOM, run every \`test\`, and return a structured pass/fail report, with the failing tests first. Pass \`filter\` to restrict by exact name or a \`prefix*\` wildcard. This is the substrate for the fix loop: on failure, feed the failing test's name to \`kumiki_auto_patch\` to close the loop. When the compile succeeds, the report is the first content item, as JSON. ${LEFT_OUT} ${RUN_WARNINGS} ${DIAGNOSTIC_SHAPE}`,
      inputSchema: {
        path: programPath,
        filter: z
          .string()
          .optional()
          .describe('Test name or `prefix*` wildcard (e.g. "reducer-*").'),
        capabilities: pathCapabilities,
      },
    },
    async (input, { signal }) => {
      const report = await runTests(
        requireSourceFile(input.path),
        input.filter,
        capsForInput(input),
        { signal, toolchainIcons: true },
      );
      const warnings = warningItems(report.warnings);
      const body = boundedJson(
        {
          total: report.total,
          passed: report.passed,
          failed: report.failed,
          filter: report.filter ?? null,
          results: [
            ...report.results.filter((r) => !r.pass),
            ...report.results.filter((r) => r.pass),
          ],
        },
        ANSWER_LIMIT - warnings.join("").length,
      );
      const matchedNothing = report.filter !== undefined && report.total === 0;
      const parts = [body, ...warnings];
      return report.failed > 0 || matchedNothing ? failed(...parts) : text(...parts);
    },
  );
}

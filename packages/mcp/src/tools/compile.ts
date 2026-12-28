import {
  describeCaughtPanic,
  HEADLESS_ACTION_KEYS,
  reportText,
  runScenarioSource,
  smokeSource,
} from "@kumikijs/cli";
import {
  type CompileResult,
  check,
  compile,
  type KumikiError,
  LexError,
  lex,
  ParseError,
  parse,
  parseFailure,
  type RegisteredCapabilities,
} from "@kumikijs/compiler";
import { nodeRuntimeBundleReader, resolveBuiltinIcons } from "@kumikijs/compiler/node";
import { z } from "zod";
import {
  absPath,
  capsForInput,
  programPath,
  readSource,
  runCapabilities,
  sourceCapabilities,
} from "../input.ts";
import {
  DIAGNOSTIC_SHAPE,
  type Diagnostic,
  failed,
  json,
  RUN_WARNINGS,
  text,
  toDiagnostics,
  withWarnings,
} from "../wire.ts";
import type { RegisterTool } from "./registrar.ts";

type Scenario = Parameters<typeof runScenarioSource>[1];

const ACTION_SHAPES: Record<(typeof HEADLESS_ACTION_KEYS)[number], string> = {
  dispatch: "{dispatch, payload?}",
  clickText: "{clickText}",
  click: "{click}",
  focus: "{focus}",
  blur: "{blur}",
  key: "{key, value}",
  hover: "{hover}",
  fill: "{fill, value}",
  choose: "{choose, value}",
  navigate: "{navigate}",
  submit: "{submit}",
  wait: "{wait}",
};
const SCENARIO_ACTIONS = HEADLESS_ACTION_KEYS.map((k) => ACTION_SHAPES[k]).join(", ");

type StrictCheckOpts = {
  strictA11y?: boolean;
  strictIcons?: boolean;
  strictSelectorId?: boolean;
  iconNames?: Iterable<string>;
};

function validate(
  source: string,
  capabilities: RegisteredCapabilities,
  opts: StrictCheckOpts,
): { ok: boolean; failing: boolean; diagnostics: Diagnostic[] } {
  let reported: KumikiError[];
  try {
    reported = check(parse(lex(source)), { capabilities, ...opts });
  } catch (e) {
    reported = [parseFailure(e)];
  }
  const diagnostics = toDiagnostics(reported);
  return {
    ok: diagnostics.length === 0,
    // `kumiki check` exits 0 on warnings alone; this mirrors it, read off the
    // payload so `isError` and the payload cannot disagree.
    failing: diagnostics.some((d) => d.severity === "error"),
    diagnostics,
  };
}

export function registerCompileTools(tool: RegisterTool): void {
  tool(
    "kumiki_check",
    {
      title: "Check Kumiki source",
      description: `Parse and typecheck a Kumiki program. Pass \`source\` (text) or \`path\` (file). Returns ok, or a JSON list of diagnostics (codes: docs/spec/errors.md) that is flagged \`isError\` only when one of them has \`severity\` \`"error"\`. ${DIAGNOSTIC_SHAPE} The \`strict*\` toggles surface diagnostics that are hidden by default: \`strictA11y\` (E0701..E0703, E0705, E0706), \`strictIcons\` (E0704), \`strictSelectorId\` (E0212). With \`path\` + \`strictIcons\`, @kumikijs/icons is resolved to widen the icon-name domain; when the package isn't installed, only theme.icons is used.`,
      inputSchema: {
        source: z.string().optional().describe("Full Kumiki source text"),
        path: programPath.optional(),
        capabilities: sourceCapabilities,
        strictA11y: z
          .boolean()
          .optional()
          .describe(
            "Emit a11y diagnostics (E0701..E0703, E0705, E0706) that are hidden by default.",
          ),
        strictIcons: z
          .boolean()
          .optional()
          .describe("Emit E0704 for icon names outside the resolved icon domain."),
        strictSelectorId: z
          .boolean()
          .optional()
          .describe("Emit E0212 (selector-id) diagnostics that are hidden by default."),
      },
    },
    async (input) => {
      const strictOpts: StrictCheckOpts = {
        ...(input.strictA11y ? { strictA11y: true } : {}),
        ...(input.strictIcons ? { strictIcons: true } : {}),
        ...(input.strictSelectorId ? { strictSelectorId: true } : {}),
      };
      if (input.strictIcons && input.path) {
        const registry = await resolveBuiltinIcons(absPath(input.path));
        if (registry) strictOpts.iconNames = Object.keys(registry);
      }
      const result = validate(readSource(input), capsForInput(input), strictOpts);
      if (result.ok) return text("ok — no diagnostics");
      const body = json(result.diagnostics);
      return result.failing ? failed(body) : text(body);
    },
  );

  tool(
    "kumiki_build",
    {
      title: "Build Kumiki source",
      description: `Compile a Kumiki program to a self-contained JS module (runtime inlined). Pass \`source\` or \`path\`. On success the first content item is a size summary, or with \`includeJs\` the generated JS and nothing else; when the compile reported warnings, a second content item holds them, \`warnings:\` followed by a JSON list of diagnostics, and the build still succeeds. On failure the result is \`isError\` and its one item is \`build failed:\` followed by a JSON list of every diagnostic: the warnings, then the errors that failed it. ${DIAGNOSTIC_SHAPE}`,
      inputSchema: {
        source: z.string().optional(),
        path: programPath.optional(),
        includeJs: z.boolean().optional().describe("Return full JS (default: only a summary)"),
        capabilities: sourceCapabilities,
      },
    },
    async (input) => {
      const fail = (diagnostics: KumikiError[]) =>
        failed(`build failed:\n${json(toDiagnostics(diagnostics))}`);
      let result: CompileResult;
      try {
        result = compile(readSource(input), {
          runtimeSpecifier: "./runtime.js",
          bundle: true,
          readRuntimeBundle: nodeRuntimeBundleReader,
          capabilities: capsForInput(input),
        });
      } catch (e) {
        // `compile()` throws on source it cannot parse; that is a diagnostic like any other here.
        if (e instanceof LexError || e instanceof ParseError) return fail([parseFailure(e)]);
        throw e;
      }
      if (result.kind === "fail") return fail([...result.warnings, ...result.errors]);
      const head = input.includeJs
        ? result.js
        : `build ok — ${result.js.length} bytes of JS (pass includeJs=true for the source)`;
      return text(...withWarnings(head, result.warnings));
    },
  );

  tool(
    "kumiki_smoke",
    {
      title: "Runtime smoke test",
      description: `Mount a Kumiki program in a headless DOM, exercise its UI, and report runtime failures that check/build cannot catch (throws, empty render, unhandled rejections). Pass \`source\` or \`path\`. Run this after check/build — a program can compile yet error or render nothing when actually used. When the compile succeeds, the first content item is the verdict. ${RUN_WARNINGS} ${DIAGNOSTIC_SHAPE}`,
      inputSchema: {
        source: z.string().optional(),
        path: programPath.optional(),
        capabilities: runCapabilities,
      },
    },
    async (input, { signal }) => {
      // Only the fixture is read from beside the path. `sourcePath` would also have the run import
      // the icon set the program's project resolves, which is a module of that project. A file
      // under another name is still run: a fixture is named after the `.kumiki` it sits beside.
      const program = input.path ? absPath(input.path) : undefined;
      const fixtureOf = program?.endsWith(".kumiki") ? program : undefined;
      const report = await smokeSource(readSource(input), capsForInput(input), {
        signal,
        ...(fixtureOf ? { httpFixtureOf: fixtureOf } : {}),
      });
      if (report.ok) {
        return text(
          ...withWarnings(
            `ok — mounted, rendered, ${report.interactions} interaction(s), no runtime errors`,
            report.warnings,
          ),
        );
      }
      const lines = report.issues.map(
        (i) => `[${i.phase}] ${i.message}${i.trigger ? ` (on ${i.trigger})` : ""}`,
      );
      return failed(
        ...withWarnings(
          `runtime smoke failed (mounted=${report.mounted}, rendered=${report.rendered}):\n${lines.join("\n")}`,
          report.warnings,
        ),
      );
    },
  );

  tool(
    "kumiki_run_scenario",
    {
      title: "Run a scenario",
      description: `Drive a Kumiki app through a scenario and return a per-step trace (slot state, DOM text, errors, emitted effects) plus assertion results. A step whose action could not run — a selector matching nothing, a \`fill\` aimed at an element that holds no text, a control the platform refuses to drive (\`disabled\` refuses any verb that drives a control; \`readonly\` and an editable's \`contenteditable="false"\` refuse the typing alone, so \`fill\` only; \`hover\` is never refused), or a {submit} the form holds back because a bound field fails its validation — reports \`action failed:\` instead of an error, and fails: the action never ran, so that step's state is not a state the app reached through it, and \`errorIncludes\` cannot claim it. Its fault is the step's, not the app's; what the app throws while an action runs is an \`error:\`. This is the substrate for an autonomous generate→run→observe→**fix** loop: write the user's requirements as scenario steps with \`expect\` assertions on state, run, read the trace, then close the loop without a human operating the app — on a failing test, call \`kumiki_auto_patch { apply: true, testName }\` (test-driven, deterministic literal repair); on a compile diagnostic, call \`kumiki_fix { apply: true }\` (rule-based). When the compile succeeds, the trace is the first content item. ${RUN_WARNINGS} ${DIAGNOSTIC_SHAPE}\n\nScenario shape: { steps: [{ label?, do?, expect? }], effects?: { <name>: [{outcome, value}] } }. An action \`do\` is one of: ${SCENARIO_ACTIONS}. {focus} / {blur} / {key} / {hover} dispatch the real DOM event, so a scenario alone verifies the listener wiring a \`ui.<event>\` reducer depends on. An \`expect\` is { noErrors?: true, errorIncludes?: text | [..], actionErrorIncludes?: text | [..], boundaryFired?: bool, state?: {slot: value}, domIncludes?: text | [..], domExcludes?: text | [..] } (state uses partial match; keys may be dotted paths; an unknown key, a value of another shape and an effect name the app does not have are all reported before the app is mounted; \`errorIncludes\` asserts an error WAS reported, for contracts whose point is that the runtime surfaces something; \`actionErrorIncludes\` asserts the step was REFUSED, for a control the platform will not drive or a {submit} the form held back because a bound field fails its validation; it matches the refusal alone, so a step that ran, or that failed for another reason such as a selector matching nothing, fails rather than claiming one; \`boundaryFired\` asserts whether an \`error-boundary\` caught a panic since the previous step, which \`noErrors\` passes on).`,
      inputSchema: {
        source: z.string().optional(),
        path: programPath.optional(),
        scenario: z
          // Loose, so that the run reports a misspelt key instead of never seeing it.
          .looseObject({
            steps: z.array(z.record(z.string(), z.unknown())),
            effects: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))).optional(),
            defaultEffect: z.record(z.string(), z.unknown()).optional(),
          })
          .describe("The scenario to run"),
        capabilities: runCapabilities,
      },
    },
    async (input, { signal }) => {
      const report = await runScenarioSource(
        readSource(input),
        input.scenario as unknown as Scenario,
        capsForInput(input),
        { signal },
      );
      const lines = report.steps.map((s, i) => {
        const status = s.ok ? "ok" : "FAIL";
        const head = `step ${i}${s.label ? ` (${s.label})` : ""}${s.action ? `: ${s.action}` : ""}`;
        const sub = [
          ...(s.actionError !== undefined ? [`    action failed: ${s.actionError}`] : []),
          ...s.errors.map((e) => `    error: ${e}`),
          ...s.expectedErrors.map((e) => `    expected error: ${e}`),
          ...(s.expectedActionError !== undefined
            ? [`    expected refusal: ${s.expectedActionError}`]
            : []),
          ...s.failures.map((f) => `    assert: ${f}`),
          ...s.caughtPanics.map(
            (p) => `    caught by an error-boundary: ${describeCaughtPanic(p)}`,
          ),
        ];
        const emits = s.emits.length ? `    emits: ${s.emits.map((e) => e.effect).join(", ")}` : "";
        return [`[${status}] ${head}`, ...sub, emits].filter(Boolean).join("\n");
      });
      const tail = report.ok ? "scenario passed" : "scenario FAILED";
      const finalState = report.steps.at(-1)?.state ?? {};
      const body = `${lines.join("\n")}\n\n${tail}\nfinal state: ${reportText(finalState)}`;
      const parts = withWarnings(body, report.warnings);
      return report.ok ? text(...parts) : failed(...parts);
    },
  );
}

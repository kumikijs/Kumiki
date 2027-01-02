import {
  type BuildOptions,
  type BuildReport,
  buildFile,
  describeBuild,
  describeScenario,
  HEADLESS_ACTION_KEYS,
  PAGE_TEXT_LIMIT,
  providerProblems,
  requireSourceFile,
  runScenarioSource,
  servedUnder,
  smokeLines,
  smokeSource,
} from "@kumikijs/cli";
import {
  check,
  compile,
  type KumikiError,
  type Program,
  parseSource,
  type RegisteredCapabilities,
} from "@kumikijs/compiler";
import {
  type BuiltinIcons,
  nodeRuntimeBundleReader,
  resolveBuiltinIcons,
} from "@kumikijs/compiler/node";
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
  diagnosticList,
  failed,
  RUN_WARNINGS,
  type ToolFailure,
  type ToolText,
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
} & BuiltinIcons;

function validate(
  program: Program,
  capabilities: RegisteredCapabilities,
  opts: StrictCheckOpts,
  ofProviders: readonly KumikiError[],
): { ok: boolean; failing: boolean; diagnostics: Diagnostic[] } {
  const diagnostics = toDiagnostics([...check(program, { capabilities, ...opts }), ...ofProviders]);
  return {
    ok: diagnostics.length === 0,
    // `kumiki check` exits 0 on warnings alone; this mirrors it, read off the
    // payload so `isError` and the payload cannot disagree.
    failing: diagnostics.some((d) => d.severity === "error"),
    diagnostics,
  };
}

function buildFailure({
  warnings,
  errors,
}: Pick<Extract<BuildReport, { kind: "fail" }>, "warnings" | "errors">): ToolFailure {
  const [list, ...leftOut] = diagnosticList(toDiagnostics([...warnings, ...errors]));
  return failed(`build failed:\n${list}`, ...leftOut);
}

/** `kumiki build`. */
async function writeBuild(
  input: { [K in "path" | "source" | "base" | "fallback"]?: string | undefined } & {
    [K in "includeJs" | "module" | "minify" | "bundle" | "hash"]?: boolean | undefined;
  } & { outDir: string; capabilities?: string[] | undefined },
): Promise<ToolText> {
  if (input.path === undefined || input.source !== undefined) {
    throw new Error("a build is written from a `path`, not from a `source`");
  }
  if (input.includeJs) throw new Error("`includeJs` and `outDir` exclude each other");
  const base = input.base === undefined ? undefined : servedUnder(input.base);
  if (input.base !== undefined && base === undefined) {
    throw new Error(`\`base\` is "${input.base}", and not a path such as /my-app/`);
  }
  const outDir = absPath(input.outDir);
  const options: BuildOptions = {
    module: input.module === true,
    minify: input.minify === true,
    bundle: input.bundle === true,
    ...(input.hash === undefined ? {} : { hash: input.hash }),
    ...(input.fallback === undefined ? {} : { fallback: input.fallback }),
    ...(base === undefined ? {} : { base }),
  };
  const path = requireSourceFile(input.path);
  const report = await buildFile(path, outDir, options, capsForInput(input));
  if (report.kind === "fail") return buildFailure(report);
  return text(...withWarnings(describeBuild(report, outDir, options), report.warnings));
}

export function registerCompileTools(tool: RegisterTool): void {
  tool(
    "kumiki_check",
    {
      title: "Check Kumiki source",
      access: "reads",
      description: `Parse and typecheck a Kumiki program. Pass \`source\` (text) or \`path\` (file). Returns ok, or a JSON list of diagnostics (\`kumiki_explain\` explains a code) that is flagged \`isError\` only when one of them has \`severity\` \`"error"\`. A second item says how many a long list leaves out, the errors last. ${DIAGNOSTIC_SHAPE} The \`strict*\` toggles surface diagnostics that are hidden by default: \`strictA11y\` (E0701..E0703, E0705, E0706), \`strictIcons\` (E0704), \`strictSelectorId\` (E0212). \`strictIcons\` knows the names of theme.icons and of the built-in icons: with \`path\`, those of the @kumikijs/icons the program's project has, and otherwise those Kumiki came with.`,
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
      const source = readSource(input);
      // Only `strictIcons` judges a name by the set of the program's project, a module of which runs.
      const iconsOf = input.strictIcons && input.path ? absPath(input.path) : undefined;
      const strictOpts: StrictCheckOpts = {
        ...(await resolveBuiltinIcons(source, iconsOf)),
        ...(input.strictA11y ? { strictA11y: true } : {}),
        ...(input.strictIcons ? { strictIcons: true } : {}),
        ...(input.strictSelectorId ? { strictSelectorId: true } : {}),
      };
      const capabilities = capsForInput(input);
      const { program } = parseSource(source);
      const ofProviders = input.path
        ? await providerProblems(program, absPath(input.path), capabilities)
        : [];
      const result = validate(program, capabilities, strictOpts, ofProviders);
      if (result.ok) return text("ok — no diagnostics");
      const items = diagnosticList(result.diagnostics);
      return result.failing ? failed(...items) : text(...items);
    },
  );

  tool(
    "kumiki_build",
    {
      title: "Build Kumiki source",
      access: "changes",
      description: `Compile a Kumiki program to a self-contained JS module (runtime inlined). Pass \`source\` or \`path\`. On success the first content item is a size summary, or with \`includeJs\` the generated JS and nothing else. With \`outDir\` and a \`path\`, it writes the app there as \`kumiki build\` does, index.html, app.js, the runtime modules and the files of the \`public/\` next to the program, and the first content item names the files; when the compile reported warnings, a second content item holds them, \`warnings:\` followed by a JSON list of diagnostics, and the build still succeeds. On failure the result is \`isError\` and its one item is \`build failed:\` followed by a JSON list of every diagnostic: the warnings, then the errors that failed it. ${DIAGNOSTIC_SHAPE}`,
      inputSchema: {
        source: z.string().optional(),
        path: programPath.optional(),
        includeJs: z.boolean().optional().describe("Return full JS (default: only a summary)"),
        outDir: z
          .string()
          .min(1)
          .optional()
          .describe("The directory to write the app to, created when it is not there"),
        module: z
          .boolean()
          .optional()
          .describe(
            "With `outDir`: write a module that exports the app, for another page to mount, in place of a page",
          ),
        minify: z.boolean().optional().describe("With `outDir`: minify what is written"),
        bundle: z
          .boolean()
          .optional()
          .describe("With `outDir`: link the runtime into app.js, minified"),
        hash: z
          .boolean()
          .optional()
          .describe(
            "With `outDir`: whether the name of a script has a hash of what is in it, under assets/ (default: with `minify` and `bundle`, but for a `module`)",
          ),
        fallback: z
          .string()
          .optional()
          .describe(
            "With `outDir`: a second name to write the page under, such as 404.html, for a host that serves one where it has no file",
          ),
        base: z
          .string()
          .optional()
          .describe(
            "With `outDir`: the path the app is served under, such as /my-app/ (default: /)",
          ),
        capabilities: sourceCapabilities,
      },
    },
    async (input) => {
      if (input.outDir !== undefined) return writeBuild({ ...input, outDir: input.outDir });
      // A client may spell out the defaults, which ask for nothing.
      const needless = [
        ...(["module", "minify", "bundle", "hash", "fallback"] as const).filter((o) => input[o]),
        ...(input.base && input.base !== "/" ? ["base"] : []),
      ];
      if (needless.length > 0) {
        throw new Error(
          `\`${needless.join("`, `")}\` is for a build that is written: give an \`outDir\``,
        );
      }
      const source = readSource(input);
      const result = compile(source, {
        runtimeSpecifier: "./runtime.js",
        bundle: true,
        readRuntimeBundle: nodeRuntimeBundleReader,
        capabilities: capsForInput(input),
        ...(await resolveBuiltinIcons(source)),
      });
      if (result.kind === "fail") {
        return buildFailure(result);
      }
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
      access: "reads",
      description: `Mount a Kumiki program in a headless DOM at each of its routes, exercise its UI, and report runtime failures that check/build cannot catch (throws, empty render, unhandled rejections). Pass \`source\` or \`path\`. Run this after check/build — a program can compile yet error or render nothing when actually used. With \`path\`, requests are answered from the \`.http.json\` beside the program and other effects from its \`.effects.json\`, in the form of a scenario's \`effects\`; an effect on a capability of the program's own with no answer there is named as left waiting, and fails nothing. A route with a parameter (\`/todos/:id\`) is visited at the \`paths\` given for it, and is named as not visited otherwise. When the compile succeeds, the first content item is the verdict. ${RUN_WARNINGS} ${DIAGNOSTIC_SHAPE}`,
      inputSchema: {
        source: z.string().optional(),
        path: programPath.optional(),
        paths: z
          .array(z.string())
          .optional()
          .describe(
            'Paths to open beside those of the routes that take no parameter, such as ["/todos/1"]',
          ),
        capabilities: runCapabilities,
      },
    },
    async (input, { signal }) => {
      // Only the fixtures are read from beside the path. `sourcePath` would also have the run import
      // the icon set the program's project has, which is a module of that project. A file
      // under another name is still run: a fixture is named after the `.kumiki` it sits beside.
      const program = input.path ? absPath(input.path) : undefined;
      const fixturesOf = program?.endsWith(".kumiki") ? program : undefined;
      const report = await smokeSource(readSource(input), capsForInput(input), {
        signal,
        ...(fixturesOf ? { fixturesOf } : {}),
        ...(input.paths ? { paths: input.paths } : {}),
      });
      const lines = smokeLines(report, { program: fixturesOf, pathOption: "paths" });
      const parts = withWarnings(lines.join("\n"), report.warnings);
      return report.ok ? text(...parts) : failed(...parts);
    },
  );

  tool(
    "kumiki_run_scenario",
    {
      title: "Run a scenario",
      access: "reads",
      description: `Drive a Kumiki app through a scenario and return a trace: the slots the app mounted with, then for each step its verdict, its errors and failed assertions, the slots it changed (\`changed: {"count":1}\`), the effects it emitted with their input (\`emits: save({"id":"a"})\`) and, for a step that failed, the text of the page (\`page: "…"\`, its first ${PAGE_TEXT_LIMIT} characters); last, the final state. A \`volatile\` slot is left out, and \`[volatile]\` stands for a text one held. A step whose action could not run — a selector matching nothing, a \`fill\` aimed at an element that holds no text, a control the platform refuses to drive (\`disabled\` refuses any verb that drives a control; \`readonly\` and an editable's \`contenteditable="false"\` refuse the typing alone, so \`fill\` only; \`hover\` is never refused), or a {submit} the form holds back because a bound field fails its validation — reports \`action failed:\` instead of an error, and fails: the action never ran, so that step's state is not a state the app reached through it, and \`errorIncludes\` cannot claim it. Its fault is the step's, not the app's; what the app throws while an action runs is an \`error:\`. This is the substrate for an autonomous generate→run→observe→**fix** loop: write the user's requirements as scenario steps with \`expect\` assertions on state, run, read the trace, then close the loop without a human operating the app — on a failing test, call \`kumiki_auto_patch { apply: true, testName }\` (test-driven, deterministic literal repair); on a compile diagnostic, call \`kumiki_fix { apply: true }\` (rule-based). When the compile succeeds, the trace is the first content item. ${RUN_WARNINGS} ${DIAGNOSTIC_SHAPE}\n\nScenario shape: { steps: [{ label?, do?, expect? }], effects?: { <name>: [{outcome, value, after?: ms} or, for an effect with out=Stream(T, E), {items: [{value, after?: ms}], outcome?, value?, after?: ms}] }, time?: "2026-03-07T09:00:00Z", random?: [0.5], fresh?: ["id-1"] }. With \`time\`, the app opens at that time, which stands still but for {wait}: that moves it on by its milliseconds without waiting, and runs what falls due. \`random\` and \`fresh\` are what \`random()\` and \`T.fresh()\` give, in order. An action \`do\` is one of: ${SCENARIO_ACTIONS}. {focus} / {blur} / {key} / {hover} dispatch the real DOM event, so a scenario alone verifies the listener wiring a \`ui.<event>\` reducer depends on. An \`expect\` is { noErrors?: true, errorIncludes?: text | [..], actionErrorIncludes?: text | [..], boundaryFired?: bool, state?: {slot: value}, emits?: [name | {effect, input?}], domIncludes?: text | [..], domExcludes?: text | [..] } (state uses partial match; keys may be dotted paths, \`route.path\` among them; \`emits\` lists every effect that ran in the step, in order, \`[]\` for none; an unknown key, a value of another shape and an effect name the app does not have are all reported before the app is mounted; \`errorIncludes\` asserts an error WAS reported, for contracts whose point is that the runtime surfaces something; \`actionErrorIncludes\` asserts the step was REFUSED, for a control the platform will not drive or a {submit} the form held back because a bound field fails its validation; it matches the refusal alone, so a step that ran, or that failed for another reason such as a selector matching nothing, fails rather than claiming one; \`boundaryFired\` asserts whether an \`error-boundary\` caught a panic since the previous step, which \`noErrors\` passes on).`,
      inputSchema: {
        source: z.string().optional(),
        path: programPath.optional(),
        scenario: z
          // Loose, so that the run reports a misspelt key instead of never seeing it.
          .looseObject({
            steps: z.array(z.record(z.string(), z.unknown())),
            effects: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))).optional(),
            defaultEffect: z.record(z.string(), z.unknown()).optional(),
            time: z.string().optional(),
            random: z.array(z.number()).optional(),
            fresh: z.array(z.string()).optional(),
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
      const parts = withWarnings(describeScenario(report), report.warnings);
      return report.ok ? text(...parts) : failed(...parts);
    },
  );
}

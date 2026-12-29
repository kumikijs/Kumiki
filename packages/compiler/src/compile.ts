import type { Pos, Program } from "./ast.ts";
import type { RegisteredCapabilities } from "./capabilities.ts";
import { type CodegenOptions, codegen, RUNTIME_HELPERS } from "./codegen.ts";
import { LexError, lex } from "./lexer.ts";
import { ParseError, parse } from "./parser.ts";
import { check, type KumikiError, severityOf } from "./typecheck.ts";

export type CompileOk = {
  kind: "ok";
  js: string;
  program: Program;
  runtimeModules: string[];
  usedIcons: string[];
  warnings: KumikiError[];
};
export type CompileFail = {
  kind: "fail";
  errors: KumikiError[];
  warnings: KumikiError[];
};
export type CompileResult = CompileOk | CompileFail;

/**
 * The `E0000` diagnostic a lex or parse throw stands for, so a caller can report it the way it
 * reports the checker's. A thrown value with no position lands at 0:0.
 */
export function parseFailure(e: unknown): KumikiError {
  const pos = (e as { pos?: Pos } | null)?.pos;
  return {
    code: "E0000",
    kind: "parse-error",
    message: e instanceof Error ? e.message : String(e),
    pos: pos ?? { line: 0, col: 0 },
  };
}

export type ExtendedCodegenOptions = CodegenOptions & {
  /** Inline the runtime source into the output so the generated module needs no external import. */
  bundle?: boolean;
  readRuntimeBundle?: () => string;
  /** Project-registered capabilities (from `kumiki.caps.json`) accepted in `app.caps`. */
  capabilities?: RegisteredCapabilities;
  /** Reads an `episode-test`'s `load` file; without it, such a test fails instead of replaying nothing. */
  readEpisodeLog?: (relativePath: string) => string;
  strictA11y?: boolean;
  strictIcons?: boolean;
  strictSelectorId?: boolean;
  /** The names `strictIcons` accepts beside those of `theme.icons`; without it, those of `icons`. */
  iconNames?: Iterable<string>;
  /** Why there are no `icons`: a program that names a built-in icon is warned with it. */
  iconSetMissing?: string;
};

/** Inline a runtime bundle into generated module code, stripping the bridging import/export lines. */
export function inlineRuntime(generatedJs: string, runtimeBundleJs: string): string {
  // Drop the runtime's final `export { ... }` line.
  const sanitized = runtimeBundleJs.replace(/^export \{[^}]*\};?\s*$/m, "");
  // Drop the generated code's `import { mount, ... } from "..."` line.
  const withoutImport = generatedJs.replace(/^import \{[^}]*\} from "[^"]*";\s*$/m, "");
  return `${sanitized}\n${withoutImport}`;
}

/** Whether an `icon` of `source` names one of the built-in set: as a literal no `theme.icons` has. */
export function namesBuiltinIcon(source: string): boolean {
  // Most programs have no icon, and need no check to say so.
  if (!source.includes("icon")) return false;
  try {
    return check(parse(lex(source)), { strictIcons: true }).some((d) => d.code === "E0704");
  } catch (e) {
    if (e instanceof LexError || e instanceof ParseError) return false;
    throw e;
  }
}

export function compile(source: string, opts: ExtendedCodegenOptions): CompileResult {
  const from = [
    ...(opts.bundle ? ["`bundle: true`"] : []),
    ...(opts.runtimeModulesDir ? ["`runtimeModulesDir`"] : []),
    ...(opts.runtimeParts ? ["`runtimeParts: true`"] : []),
  ];
  if (from.length > 1) {
    throw new Error(`compile(): ${from.join(" and ")} are mutually exclusive.`);
  }
  const tokens = lex(source);
  const program = parse(tokens);
  const diags = check(program, {
    capabilities: opts.capabilities ?? [],
    ...(opts.strictA11y ? { strictA11y: true } : {}),
    ...(opts.strictIcons ? { strictIcons: true } : {}),
    ...(opts.strictSelectorId ? { strictSelectorId: true } : {}),
    iconNames: opts.iconNames ?? Object.keys(opts.icons ?? {}),
    ...(opts.iconSetMissing === undefined ? {} : { iconSetMissing: opts.iconSetMissing }),
  });
  const errors = diags.filter((d) => severityOf(d) === "error");
  const warnings = diags.filter((d) => severityOf(d) === "warning");
  if (errors.length > 0) return { kind: "fail", errors, warnings };

  const generated = codegen(program, opts);
  let js = `${RUNTIME_HELPERS}\n${generated.js}`;

  if (opts.bundle) {
    if (!opts.readRuntimeBundle) {
      throw new Error(
        "compile({ bundle: true }) requires a readRuntimeBundle function (see @kumikijs/compiler/node).",
      );
    }
    js = inlineRuntime(js, opts.readRuntimeBundle());
  }

  return {
    kind: "ok",
    js,
    program,
    runtimeModules: generated.runtimeModules,
    usedIcons: generated.usedIcons,
    warnings,
  };
}

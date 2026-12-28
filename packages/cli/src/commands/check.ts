import { check, type KumikiError, parseFailure, severityOf } from "@kumikijs/compiler";
import { readProgram, resolveBuiltinIcons } from "@kumikijs/compiler/node";
import type { Command } from "commander";
import { diagnosticInProgram, formatDiagnostic, type ProgramDiagnostic } from "../diagnostic.ts";
import { loadSource, type Store } from "../store.ts";
import { plural } from "../text.ts";
import { capsFor } from "./_shared/caps.ts";
import { PROGRAM_ARG, sourceFileArg } from "./_shared/source-file.ts";
import { applyStrictFlags } from "./_shared/strict-flags.ts";
import { exitWithUsage } from "./_shared/usage.ts";

const USAGE =
  "Usage: kumiki check <file> [--json] [--strict-a11y] [--strict-icons] [--strict-selector-id] [--types] [--refs] [--effects]";

export type CheckScope = "types" | "refs" | "effects";

const SCOPE_BANDS: Record<CheckScope, readonly string[]> = {
  types: ["E02", "E04", "E06"],
  refs: ["E01"],
  effects: ["E03"],
};

const SCOPED_BANDS = new Set(Object.values(SCOPE_BANDS).flat());

const STRICT_GATE_CODES = new Set(["E0212"]);

export function filterByScope(errors: KumikiError[], scopes: readonly CheckScope[]): KumikiError[] {
  if (scopes.length === 0) return errors;
  const selected = new Set(scopes.flatMap((s) => SCOPE_BANDS[s]));
  return errors.filter((e) => {
    if (severityOf(e) === "warning") return true;
    if (STRICT_GATE_CODES.has(e.code)) return true;
    const band = e.code.slice(0, 3);
    if (!SCOPED_BANDS.has(band)) return true;
    return selected.has(band);
  });
}

/** Leaves out what says nothing more than a diagnostic that is reported too. */
function withoutRepeats(reported: KumikiError[]): KumikiError[] {
  const codes = new Set(reported.map((d) => d.code));
  return reported.filter((d) => d.followsFrom === undefined || !codes.has(d.followsFrom));
}

const printJson = (diagnostics: readonly ProgramDiagnostic[]): void =>
  console.log(JSON.stringify(diagnostics, null, 2));

async function checkCmd(inputArg: string, options: CheckOptions): Promise<void> {
  const inputPath = sourceFileArg(inputArg);
  const source = readProgram(inputPath);
  let store: Store;
  try {
    store = loadSource(source);
  } catch (e) {
    if (!options.json) throw e;
    printJson([diagnosticInProgram(inputPath, undefined, parseFailure(e))]);
    process.exitCode = 1;
    return;
  }
  const { strictA11y = false, strictIcons = false, strictSelectorId = false } = options;
  let iconNames: string[] = [];
  if (strictIcons) {
    const registry = await resolveBuiltinIcons(inputPath);
    if (registry) {
      iconNames = Object.keys(registry);
    } else {
      console.error(
        "note: --strict-icons: @kumikijs/icons not resolved; checking against theme.icons only",
      );
    }
  }
  const all = check(store.program, {
    strictA11y,
    strictIcons,
    strictSelectorId,
    iconNames,
    capabilities: capsFor(inputPath),
    followOns: true,
  });
  const filtered = withoutRepeats(filterByScope(all, scopesFrom(options)));
  const warnings = filtered.filter((d) => severityOf(d) === "warning");
  const errors = filtered.filter((d) => severityOf(d) === "error");
  const reported = [...warnings, ...errors];
  if (errors.length > 0) process.exitCode = 1;
  if (options.json) {
    printJson(reported.map((d) => diagnosticInProgram(inputPath, store, d)));
    return;
  }
  for (const d of reported) console.error(formatDiagnostic(d));
  if (errors.length > 0) return;
  console.log(warnings.length > 0 ? `ok (${plural(warnings.length)})` : "ok");
}

type CheckOptions = {
  json?: boolean;
  strictA11y?: boolean;
  strictIcons?: boolean;
  strictSelectorId?: boolean;
  types?: boolean;
  refs?: boolean;
  effects?: boolean;
};

function scopesFrom(options: CheckOptions): CheckScope[] {
  const scopes: CheckScope[] = [];
  if (options.types) scopes.push("types");
  if (options.refs) scopes.push("refs");
  if (options.effects) scopes.push("effects");
  return scopes;
}

export function registerCheck(program: Command): string {
  const cmd = program
    .command("check")
    .description(
      "Typecheck / validate a program. The narrowing flags below compose (giving two reports both bands) and always also report structure (E00*), opt-in checks (E07*) and runtime hazards (E08*), which no narrowing selects.",
    )
    .argument("<file>", PROGRAM_ARG)
    .option(
      "--json",
      "print the diagnostics on stdout as one JSON array, each with its file and definition",
    )
    .option("--types", "narrow to type errors (E02*/E04*/E06*)")
    .option("--refs", "narrow to reference errors (E01*)")
    .option("--effects", "narrow to effect errors (E03*)")
    .allowExcessArguments(false)
    .action(async (input: string, options: CheckOptions) => {
      if (!input) exitWithUsage(USAGE);
      await checkCmd(input, options);
    });
  applyStrictFlags(cmd);
  return USAGE;
}

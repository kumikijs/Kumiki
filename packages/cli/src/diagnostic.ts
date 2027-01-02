import { basename } from "node:path";
import {
  type JsonDiagnostic,
  type KumikiError,
  placeOf,
  severityOf,
  toJsonDiagnostic,
} from "@kumikijs/compiler";
import { isProgramDirectory } from "@kumikijs/compiler/node";
import { definitionAt, type Store } from "./store.ts";

/** A `line:col` a message names, such as where E0103's name is declared later. */
const POSITION_IN_MESSAGE = /\b\d+:\d+\b/g;

/**
 * Who a diagnostic is, wherever it sits: an edit that moves lines or columns moves the positions a
 * message names as well as the diagnostic's own, so neither may make a moved diagnostic new.
 */
export function diagnosticKey(d: KumikiError): string {
  return JSON.stringify([d.code, d.kind, d.message.replace(POSITION_IN_MESSAGE, "L:C")]);
}

export function formatDiagnostic(d: KumikiError): string {
  return `${severityOf(d)} ${d.code} ${d.kind} at ${placeOf(d.pos)}: ${d.message}`;
}

/** What follows the lines of `diagnostics`, if there are any: the command that explains a code. */
export function explainHint(diagnostics: readonly KumikiError[]): string[] {
  const example = diagnostics.find((d) => severityOf(d) === "error") ?? diagnostics[0];
  return example ? [`What a code means, and how to fix it: kumiki explain ${example.code}`] : [];
}

/** A diagnostic in JSON that says where it is without the program at hand. */
export type ProgramDiagnostic = JsonDiagnostic & {
  /**
   * From the program's directory, which for a program in one file is the one the file is in; absent
   * where the place is in none of a program's several.
   */
  file?: string;
  /** Its qualified name; absent where the place is in none, or the program did not parse. */
  definition?: string;
};

/** `d` of the program at `path`; `store` is what it parsed to, and absent when it did not. */
export function diagnosticInProgram(
  path: string,
  store: Store | undefined,
  d: KumikiError,
): ProgramDiagnostic {
  const {
    file = isProgramDirectory(path) ? undefined : basename(path),
    line,
    col,
    severity,
    code,
    kind,
    message,
    ...repair
  } = toJsonDiagnostic(d);
  // A program without an `app` is reported at its start, where some other definition may be.
  const at = store && d.code !== "E0003" ? definitionAt(store, d.pos) : undefined;
  return {
    code,
    kind,
    message,
    ...(file === undefined ? {} : { file }),
    line,
    col,
    ...(at ? { definition: `${at.layer}.${at.name}` } : {}),
    ...repair,
    severity,
  };
}

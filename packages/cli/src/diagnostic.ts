import { type KumikiError, placeOf, severityOf } from "@kumikijs/compiler";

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

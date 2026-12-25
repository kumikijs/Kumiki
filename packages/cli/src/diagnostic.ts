import { type KumikiError, placeOf, severityOf } from "@kumikijs/compiler";

export function formatDiagnostic(d: KumikiError): string {
  return `${severityOf(d)} ${d.code} ${d.kind} at ${placeOf(d.pos)}: ${d.message}`;
}

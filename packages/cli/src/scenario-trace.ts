import {
  describeCaughtPanic,
  describeDiagnostic,
  reportText,
  type ScenarioReport,
  type ShownStep,
  type StepResult,
} from "@kumikijs/runtime";

/** How many characters of the page's text a trace gives for a failed step. */
export const PAGE_TEXT_LIMIT = 1000;

/** What a step did and how it fared, under a line that opens with `[ok]` or `[FAIL]`. */
export function stepLines(step: StepResult, index: number): string[] {
  const label = step.label ? ` (${step.label})` : "";
  const action = step.action ? `: ${step.action}` : "";
  const { actionError, expectedActionError } = step;
  return [
    `[${step.ok ? "ok" : "FAIL"}] step ${index}${label}${action}`,
    ...(actionError === undefined ? [] : [`    action failed: ${actionError}`]),
    ...step.errors.map((e) => `    error: ${e}`),
    ...step.expectedErrors.map((e) => `    expected error: ${e}`),
    ...(expectedActionError === undefined ? [] : [`    expected refusal: ${expectedActionError}`]),
    ...step.failures.map((f) => `    assert: ${f}`),
    ...step.caughtPanics.map((p) => `    caught by an error-boundary: ${describeCaughtPanic(p)}`),
    ...step.diagnostics.map((d) => `    diagnostic: ${describeDiagnostic(d)}`),
  ];
}

export const verdictOf = (report: ScenarioReport): string =>
  report.ok ? "scenario passed" : "scenario FAILED";

/**
 * The run as one text: what the app mounted with, and {@link stepLines} for each step, with the
 * slots it changed and the effects it emitted, and the page's text where it failed.
 */
export function describeScenario(report: ScenarioReport): string {
  const { mounted, steps } = report;
  const lines = [
    ...(mounted === undefined
      ? []
      : [`mounted: ${reportText(mounted.state)}`, ...emitLines(mounted)]),
    ...steps.flatMap((step, i) => [
      ...stepLines(step, i),
      ...changeLines(step.shown),
      ...emitLines(step.shown),
      ...(step.ok ? [] : [`    page: ${pageText(step.shown.domText)}`]),
    ]),
  ];
  const state = steps.at(-1)?.shown.state ?? {};
  return `${lines.join("\n")}\n\n${verdictOf(report)}\nfinal state: ${reportText(state)}`;
}

const changeLines = ({ changed }: ShownStep): string[] =>
  Object.keys(changed).length === 0 ? [] : [`    changed: ${reportText(changed)}`];

const emitLines = ({ emits }: ShownStep): string[] =>
  emits.map(({ effect, args }) => `    emits: ${effect}(${args.map(inputText).join(", ")})`);

/** An effect declared `in=Unit` is emitted with nothing. */
const inputText = (input: unknown): string =>
  input === undefined || input === null ? "" : reportText(input);

function pageText(text: string): string {
  const shown = JSON.stringify(text.slice(0, PAGE_TEXT_LIMIT));
  return text.length > PAGE_TEXT_LIMIT
    ? `${shown} (the first ${PAGE_TEXT_LIMIT} of ${text.length} characters)`
    : shown;
}

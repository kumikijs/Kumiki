import { onTestFinished, vi } from "vitest";

/** The `[kumiki]` lines among what reached `console.error`. */
export const reports = (errors: readonly string[]): string[] =>
  errors.filter((line) => line.startsWith("[kumiki]"));

/** Silence `console.error` and collect each call as one joined line, until the test has finished. */
export function captureErrors(): string[] {
  const lines: string[] = [];
  const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  });
  onTestFinished(() => spy.mockRestore());
  return lines;
}

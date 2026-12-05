/** The `[kumiki]` lines among what reached `console.error`. */
export const reports = (errors: readonly string[]): string[] =>
  errors.filter((line) => line.startsWith("[kumiki]"));

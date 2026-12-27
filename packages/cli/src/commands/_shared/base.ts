import { basePath, leavesOrigin } from "@kumikijs/runtime/route-target";

/** What `--base` is, in the help of every verb that takes it. */
export const BASE_OPTION = [
  "--base <path>",
  "the path the app is served under, such as /my-app/ (default: /)",
] as const;

/** The path a `--base` names, as a page writes it: with a slash at both ends. */
export function parseBase(raw: string): string {
  if (leavesOrigin(raw) || /^\.|[?#]/.test(raw)) {
    console.error(`invalid --base '${raw}': expected a path such as /my-app/`);
    process.exit(2);
  }
  return `${basePath(raw)}/`;
}

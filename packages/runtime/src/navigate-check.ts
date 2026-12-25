import { leavesOrigin } from "./route-target.ts";

/** Why a `{navigate}` step's target is no place in the app, or nothing when it is one. */
export function navigateFault(to: string): string | undefined {
  if (!leavesOrigin(to)) return undefined;
  return `"${to}" leaves the app — navigate takes a path of it`;
}

import type { BuiltinEffectName } from "./types.ts";

// Keyed by `BuiltinEffectName`, so a standard effect added there is a type error here until listed.
const STANDARD_EFFECT_TABLE: { readonly [N in BuiltinEffectName]: true } = {
  log: true,
  navigate: true,
  "navigate-replace": true,
  "navigate-back": true,
  "scroll-to": true,
  toast: true,
  confirm: true,
};

/**
 * The standard effects' names. A mount installs them into `app.effects`, so a pass that installs
 * none, the server's or a replay's, finds no entry for one: it names an effect that pass does not
 * run, not a missing one.
 */
export const STANDARD_EFFECTS: ReadonlySet<string> = new Set(Object.keys(STANDARD_EFFECT_TABLE));

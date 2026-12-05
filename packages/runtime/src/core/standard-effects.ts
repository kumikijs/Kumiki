import type { BuiltinEffectName } from "./types.ts";

/**
 * The capability `mount` installs each standard effect under, `""` for none. Keyed by
 * `BuiltinEffectName`, so a standard effect added there is a type error here until listed.
 */
export const STANDARD_EFFECT_CAPS: { readonly [N in BuiltinEffectName]: string } = {
  log: "log.write",
  navigate: "nav.push",
  "navigate-replace": "nav.replace",
  "navigate-back": "nav.back",
  "scroll-to": "",
  toast: "notification.show",
  confirm: "notification.show",
};

/**
 * The standard effects' names. `mount` installs them into `app.effects`, so a pass that installs
 * none, the server's or a replay's, finds no entry for one: it names an effect that pass does not
 * run, not a missing one.
 */
export const STANDARD_EFFECTS: ReadonlySet<string> = new Set(Object.keys(STANDARD_EFFECT_CAPS));

/** The capability `mount` installs the standard effect `name` under, or `undefined` for any other. */
export function standardEffectCap(name: string): string | undefined {
  return Object.hasOwn(STANDARD_EFFECT_CAPS, name)
    ? STANDARD_EFFECT_CAPS[name as BuiltinEffectName]
    : undefined;
}

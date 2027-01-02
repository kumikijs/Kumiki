import type { BuiltinEffectName, CapabilityProvider, EffectSpec } from "./core.ts";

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

/**
 * Whether the server pass leaves an emit of `name` to the page that hydrates its render: a standard
 * effect that `effects`, the program's own, does not declare. The pass records no step for one.
 */
export function leftToThePage(effects: object, name: string): boolean {
  return STANDARD_EFFECTS.has(name) && !Object.hasOwn(effects, name);
}

/**
 * The standard effect that answers a call on each capability, whichever effect makes it.
 * `notification.show` is `toast`'s: a `confirm` answers by the reducers it names.
 */
const ANSWERED_BY: ReadonlyMap<string, BuiltinEffectName> = new Map([
  ["log.write", "log"],
  ["nav.push", "navigate"],
  ["nav.replace", "navigate-replace"],
  ["nav.back", "navigate-back"],
  ["notification.show", "toast"],
]);

/** The provider the runtime itself is of `cap`, out of the standard effects a mount installed. */
export function standardProvider(
  effects: Readonly<Record<string, EffectSpec>>,
  cap: string,
): CapabilityProvider | undefined {
  const name = ANSWERED_BY.get(cap);
  return name && effects[name]?.invoke;
}

/** The method of the request an effect on `cap` sends, or `undefined` for one that sends none. */
export const requestMethod = (cap: string): string | undefined =>
  /^http\.(get|post|put|patch|delete)$/.exec(cap)?.[1]?.toUpperCase();

/**
 * Whether nothing but a page answers `cap` without a provider: with its location, its storage, its
 * visitor, or the provider it is mounted with. An HTTP request is the one thing that a server makes.
 */
export const needsThePage = (cap: string): boolean =>
  cap !== "" && cap !== "http.cancel" && requestMethod(cap) === undefined;

/** The capability `mount` installs the standard effect `name` under, or `undefined` for any other. */
export function standardEffectCap(name: string): string | undefined {
  return Object.hasOwn(STANDARD_EFFECT_CAPS, name)
    ? STANDARD_EFFECT_CAPS[name as BuiltinEffectName]
    : undefined;
}

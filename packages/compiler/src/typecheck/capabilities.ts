import type { AppDef, EffectDef, Pos } from "../ast.ts";
import {
  type CapabilityLookup,
  lacksProvider,
  type RegisteredCapabilities,
  registeredNames,
  STANDARD_CAPABILITIES,
} from "../capabilities.ts";
import { didYouMean, meantBy } from "../other-names.ts";
import type { KumikiError, SymbolTable } from "./context.ts";

/** What a program may name as a capability: the standard ones, and those of its manifest. */
export const knownCapabilities = (registered: RegisteredCapabilities): ReadonlySet<string> =>
  new Set([...STANDARD_CAPABILITIES, ...registeredNames(registered)]);

/** Reports the names of `app.caps` that are no capability, and one a stray manifest registers. */
export function checkAppCapabilities(
  app: AppDef,
  sym: SymbolTable,
  registered: RegisteredCapabilities,
  errors: KumikiError[],
): void {
  for (const [i, cap] of app.caps.entries()) {
    if (sym.capabilities.has(cap)) continue;
    errors.push(unknownCapability(cap, "app.caps", app.capsPos[i] ?? app.pos, sym, registered));
  }
  const lookup = lookupOf(registered);
  const names = registeredNames(registered);
  const accepted = [...new Set(app.caps)].filter((cap) => names.has(cap));
  if (lookup?.manifestPath && lookup.outsideProject && accepted.length > 0) {
    errors.push({
      code: "W0225",
      kind: "manifest-outside-project",
      message:
        `app.caps takes ${accepted.map((cap) => `"${cap}"`).join(", ")} from ${lookup.manifestPath}, which belongs to no project: ` +
        "there is no package.json beside it or above it — add one beside it if the manifest is this program's, or write the program's own manifest beside the .kumiki file",
      pos: app.pos,
      severity: "warning",
    });
  }
}

/**
 * Reports a `cap=` that is no capability (E0302), or warns (W0230) of one that fails on every call
 * unless the page's host answers for it.
 */
export function checkEffectCapability(
  eff: EffectDef,
  sym: SymbolTable,
  registered: RegisteredCapabilities,
  errors: KumikiError[],
): void {
  if (!sym.capabilities.has(eff.cap)) {
    errors.push(unknownCapability(eff.cap, `effect "${eff.name}"`, eff.capPos, sym, registered));
    return;
  }
  if (!lacksProvider(eff.cap, sym.app, registered)) return;
  const orConfigure = eff.cap === "analytics.send" ? ", or set app.analytics" : "";
  errors.push({
    code: "W0230",
    kind: "capability-without-provider",
    severity: "warning",
    message:
      `effect "${eff.name}" fails on every call: the runtime has no ${eff.cap} of its own — give it a provider, in kumiki.providers.ts or to mount(), ` +
      `and list "${eff.cap}" in kumiki.caps.json${orConfigure}`,
    pos: eff.capPos,
  });
}

function unknownCapability(
  cap: string,
  place: string,
  pos: Pos,
  { capabilities }: SymbolTable,
  registered: RegisteredCapabilities,
): KumikiError {
  const meant = meantBy(cap, "capability", capabilities);
  const lookup = lookupOf(registered);
  const suggested = didYouMean(meant);
  return {
    code: "E0302",
    kind: "unknown-capability",
    message:
      `Unknown capability "${cap}" in ${place}` +
      (suggested === ""
        ? " — use a standard capability or register it in kumiki.caps.json"
        : `${suggested} A capability of your own is registered in kumiki.caps.json`) +
      (lookup === undefined ? "" : ` (${describeSearch(lookup)})`),
    pos,
    ...(meant.names.length > 0 ? { didYouMean: meant.names } : {}),
  };
}

const lookupOf = (registered: RegisteredCapabilities): CapabilityLookup | undefined =>
  "searched" in registered ? registered : undefined;

function describeSearch(lookup: CapabilityLookup): string {
  return lookup.manifestPath === null
    ? `no kumiki.caps.json found; searched: ${lookup.searched.join(", ")}`
    : `registered capabilities come from ${lookup.manifestPath}`;
}

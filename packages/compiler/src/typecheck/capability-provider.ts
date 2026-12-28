import type { EffectDef } from "../ast.ts";
import { lacksProvider, type RegisteredCapabilities } from "../capabilities.ts";
import type { KumikiError, SymbolTable } from "./context.ts";

/** Warns (W0230) of an effect that fails on every call unless the page's host answers for it. */
export function checkCapabilityProvided(
  eff: EffectDef,
  sym: SymbolTable,
  registered: RegisteredCapabilities,
  errors: KumikiError[],
): void {
  if (!lacksProvider(eff.cap, sym.app, registered)) return;
  const orConfigure = eff.cap === "analytics.send" ? ", or set app.analytics" : "";
  errors.push({
    code: "W0230",
    kind: "capability-without-provider",
    severity: "warning",
    message:
      `effect "${eff.name}" fails on every call: the runtime has no ${eff.cap} of its own — give mount() a provider for it ` +
      `and list "${eff.cap}" in kumiki.caps.json${orConfigure} (see docs/spec/stdlib.md)`,
    pos: eff.capPos,
  });
}

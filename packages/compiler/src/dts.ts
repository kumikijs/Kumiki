import { VARIANT_TAG_FIELD } from "@kumikijs/runtime/variant-tag";
import { isStream } from "./answers.ts";
import type { EffectDef, Program, SlotDef, TypeDef, TypeExpr } from "./ast.ts";
import { declaresNoInput, onlyHostAnswers } from "./capabilities.ts";
import {
  FILE_FIELDS,
  fieldLeftOut,
  ONE_OR_MANY,
  type PrimName,
  STDLIB_TYPES,
} from "./stdlib-types.ts";
import type { SymbolTable } from "./typecheck/context.ts";
import { effectOutcomeType, effectRequestType } from "./typecheck/effect.ts";
import { symbolsOf } from "./typecheck.ts";

// The sentinel a decoder lowers to, or `Decoder.Json(T)`'s check, which answers the value it read
// from a parsed value or the predicate that value fails.
const TS_BODY_DECODER =
  '"json" | "text" | "bytes" | "none" | ((value: {} | null) => { kind: "ok"; value: {} | null } | { kind: "err"; value: { kind: string; args: (number | string)[]; path: readonly (string | number | object)[] } })';

const PRIM_TS: Record<Exclude<PrimName, "File">, string> = {
  Int: "number",
  Float: "number",
  Time: "number",
  Text: "string",
  Bool: "boolean",
  Unit: "null",
  Bytes: "Uint8Array",
  EffectId: "string",
  Decoder: `${TS_BODY_DECODER} | { response: ${TS_BODY_DECODER} } | { event: ${TS_BODY_DECODER} }`,
};

const STDLIB_BY_NAME: ReadonlyMap<string, TypeDef> = new Map(STDLIB_TYPES.map((t) => [t.name, t]));

type Ctx = {
  /** Kumiki type name → the identifier it is declared under here. */
  userTypes: ReadonlyMap<string, string>;
  expanding: Set<string>;
  typeParams: ReadonlyMap<string, string>;
};

function tsOfType(t: TypeExpr, ctx: Ctx): string {
  switch (t.kind) {
    case "TypePrim":
      return t.name === "File" ? tsOfType(FILE_FIELDS, ctx) : PRIM_TS[t.name];
    case "TypeRef": {
      const local = ctx.typeParams.get(t.name) ?? ctx.userTypes.get(t.name);
      if (local) return local;
      const std = STDLIB_BY_NAME.get(t.name);
      if (!std || ctx.expanding.has(t.name)) return "unknown";
      return tsOfType(std.body, { ...ctx, expanding: new Set([...ctx.expanding, t.name]) });
    }
    case "TypeApp": {
      const arg = (i: number): string =>
        t.args[i] ? tsOfType(t.args[i] as TypeExpr, ctx) : "unknown";
      switch (t.name) {
        case "List":
          return `${wrap(arg(0))}[]`;
        case "Map":
          return `Record<string, ${arg(1)}>`;
        case "Set":
          return "Record<string, true>";
        case "Option":
          return `{ ${VARIANT_TAG_FIELD}: "Some"; _0: ${arg(0)} } | { ${VARIANT_TAG_FIELD}: "None" }`;
        case "Result":
          return `{ ${VARIANT_TAG_FIELD}: "Ok"; _0: ${arg(0)} } | { ${VARIANT_TAG_FIELD}: "Err"; _0: ${arg(1)} }`;
        case ONE_OR_MANY:
          return `${arg(0)} | ${wrap(arg(0))}[]`;
        case "Tuple":
          return `[${t.args.map((a) => tsOfType(a, ctx)).join(", ")}]`;
        default: {
          const declared = ctx.userTypes.get(t.name);
          if (declared) return `${declared}<${t.args.map((a) => tsOfType(a, ctx)).join(", ")}>`;
          const std = STDLIB_BY_NAME.get(t.name);
          if (!std || ctx.expanding.has(t.name)) return "unknown";
          // The arguments are read before the guard holds this name, so one nested in another is
          // still expanded; the definition then sees its own parameters and no others.
          const typeParams = new Map(std.params.map((p, i) => [p, arg(i)]));
          const expanding = new Set([...ctx.expanding, t.name]);
          return tsOfType(std.body, { ...ctx, typeParams, expanding });
        }
      }
    }
    case "TypeRecord":
      return `{ ${t.fields.map((f) => `${tsFieldName(f.name)}${hostMayOmit(t, f.name) ? "?" : ""}: ${tsOfType(f.type, ctx)}`).join("; ")} }`;
    case "TypeUnion":
      return t.variants.map((v) => variantTs(v.name, v.payloads, ctx)).join(" | ");
    case "TypeNominal":
    case "TypeRefinement":
      // Refinements/nominals erase to their base type in TS.
      return tsOfType(t.inner, ctx);
    default:
      return "unknown";
  }
}

/** Whether a provider may answer a record of type `t` without `field`, which the runtime then fills. */
const hostMayOmit = (t: TypeExpr, field: string): boolean =>
  field === "headers" && fieldLeftOut(t) === field;

const TS_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** Quote a field name TypeScript cannot take bare. */
function tsFieldName(name: string): string {
  return TS_IDENT.test(name) ? name : JSON.stringify(name);
}

const HELPER_PROVIDER = "KumikiProvider";
const HELPER_SLOTS = "KumikiSlots";
const HELPER_PROVIDERS = "KumikiProviders";

const TS_RESERVED_TYPE_NAMES = [
  "any",
  "bigint",
  "boolean",
  "never",
  "number",
  "object",
  "string",
  "symbol",
  "undefined",
  "unknown",
  "void",
];

function allocTypeName(name: string, taken: Set<string>): string {
  const safe = name.replace(/-/g, "_");
  let candidate = safe;
  for (let n = 2; taken.has(candidate); n++) candidate = `${safe}_${n}`;
  taken.add(candidate);
  return candidate;
}

/** One tagged variant: `{ _tag: "Name" }` or `{ _tag: "Name"; _0: P0; … }`. */
function variantTs(name: string, payloads: TypeExpr[], ctx: Ctx): string {
  if (payloads.length === 0) return `{ ${VARIANT_TAG_FIELD}: ${JSON.stringify(name)} }`;
  const fields = payloads.map((p, i) => `_${i}: ${tsOfType(p, ctx)}`).join("; ");
  return `{ ${VARIANT_TAG_FIELD}: ${JSON.stringify(name)}; ${fields} }`;
}

/** Parenthesize a union so `T[]` binds correctly (`(A | null)[]`). */
function wrap(ts: string): string {
  return ts.includes("|") ? `(${ts})` : ts;
}

/** The provider of the capability `effects` share: one answers for them all. */
function providerTs(effects: readonly EffectDef[], sym: SymbolTable, ctx: Ctx): string {
  const ts = (type: TypeExpr | null): string => (type ? tsOfType(type, ctx) : "unknown");
  const union = (typeOf: (eff: EffectDef) => string): string =>
    [...new Set(effects.map(typeOf))].join(" | ");
  const input = union((eff) =>
    // Emitted with no argument, so asked with none.
    !eff.mapRequest && declaresNoInput(eff.inType, sym)
      ? "undefined"
      : ts(effectRequestType(eff, sym)),
  );
  const ok = union((eff) => ts(effectOutcomeType(eff.name, "ok", sym)));
  const err = union((eff) => ts(effectOutcomeType(eff.name, "err", sym)));
  const streams = effects.filter((eff) => isStream(eff, sym));
  const items = streams.map((eff) => ts(effectOutcomeType(eff.name, "item", sym)));
  const item = streams.length > 0 ? `, ${[...new Set(items)].join(" | ")}` : "";
  return `${HELPER_PROVIDER}<${input}, ${ok}, ${err}${item}>`;
}

export function generateDts(program: Program): string {
  const types = program.defs.filter((d): d is TypeDef => d.kind === "TypeDef");
  const slots = program.defs.filter((d): d is SlotDef => d.kind === "SlotDef");
  const effects = program.defs.filter((d): d is EffectDef => d.kind === "EffectDef");
  const taken = new Set([
    HELPER_PROVIDER,
    HELPER_SLOTS,
    HELPER_PROVIDERS,
    ...TS_RESERVED_TYPE_NAMES,
  ]);
  const ctx: Ctx = {
    userTypes: new Map(types.map((t) => [t.name, allocTypeName(t.name, taken)])),
    expanding: new Set(),
    typeParams: new Map(),
  };

  const out: string[] = [];
  out.push("// Auto-generated by @kumikijs/compiler from the .kumiki source. Do not edit.");
  out.push("");
  out.push(
    "/** A typed host implementation for one capability. `item` hands over an item of a stream. */",
  );
  out.push(`export type ${HELPER_PROVIDER}<In, Ok, Err, Item = never> = (`);
  out.push("  input: In,");
  out.push("  caps: { has(c: string): boolean; provider(c: string): unknown },");
  out.push("  signal: AbortSignal,");
  out.push("  item: (value: Item) => void,");
  out.push(") =>");
  out.push("  | { kind: 'ok'; value: Ok }");
  out.push("  | { kind: 'err'; value: Err }");
  out.push("  | Promise<{ kind: 'ok'; value: Ok } | { kind: 'err'; value: Err }>;");
  out.push("");

  for (const t of types) {
    const paramTaken = new Set(taken);
    const typeParams = new Map(t.params.map((p) => [p, allocTypeName(p, paramTaken)]));
    const params = t.params.length > 0 ? `<${[...typeParams.values()].join(", ")}>` : "";
    const body = tsOfType(t.body, { ...ctx, typeParams });
    out.push(`export type ${ctx.userTypes.get(t.name)}${params} = ${body};`);
  }
  if (types.length > 0) out.push("");

  out.push(`export interface ${HELPER_SLOTS} {`);
  for (const s of slots) out.push(`  ${tsFieldName(s.name)}: ${tsOfType(s.type, ctx)};`);
  out.push("}");
  out.push("");

  const hosted = new Map<string, EffectDef[]>();
  for (const e of effects) {
    if (onlyHostAnswers(e.cap)) hosted.set(e.cap, [...(hosted.get(e.cap) ?? []), e]);
  }
  const { sym } = symbolsOf(program);
  out.push("/** Host implementations for the capabilities this app leaves to its host. */");
  // An alias rather than an interface, which TypeScript takes for no `Record<string, …>`.
  out.push(`export type ${HELPER_PROVIDERS} = {`);
  for (const [cap, sharing] of hosted) {
    out.push(`  ${JSON.stringify(cap)}?: ${providerTs(sharing, sym, ctx)};`);
  }
  out.push("};");
  out.push("");

  return out.join("\n");
}

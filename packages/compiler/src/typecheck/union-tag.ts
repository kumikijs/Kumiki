import { VARIANT_TAG_FIELD } from "@kumikijs/runtime/variant-tag";
import {
  isUndecided,
  recordFieldType,
  substituteType,
  typeToString,
  unaliasType,
  unknownType,
} from "../assignable.ts";
import type { Pos, TypeDef } from "../ast.ts";
import type { KumikiError, SymbolTable } from "./context.ts";

/**
 * A `tag=` names the key that holds a variant's name beside what the variant carries, so it is
 * written on a union whose variants each carry one record without that key, or nothing (E0248).
 */
export function checkUnionTag(def: TypeDef, sym: SymbolTable, errors: KumikiError[]): void {
  if (!def.tag) return;
  const { key, pos } = def.tag;
  const refuse = (message: string, at: Pos): void => {
    errors.push({ code: "E0248", kind: "invalid-union-tag", message, pos: at });
  };
  if (def.body.kind !== "TypeUnion") {
    refuse(
      `tag= names the key that holds a union's variant, but "${def.name}" is ${typeToString(def.body)}: write it on the definition that lists the variants`,
      pos,
    );
    return;
  }
  if (key === "" || key === VARIANT_TAG_FIELD) {
    const why = key === "" ? "is no key" : "is the key the runtime marks a variant with";
    refuse(`tag=${JSON.stringify(key)} on "${def.name}" ${why}`, pos);
    return;
  }
  // A parameter is no type of its name the program has.
  const params = new Map(def.params.map((p) => [p, unknownType(def.pos)]));
  for (const variant of def.body.variants) {
    const [carried, ...more] = variant.payloads;
    if (carried === undefined) continue;
    const record = more.length === 0 ? unaliasType(substituteType(carried, params), sym) : null;
    // A name that is no type is reported where it is written.
    if (record?.kind === "TypeRef" && !isUndecided(record)) continue;
    if (record?.kind === "TypeRecord") {
      if (recordFieldType(record, key) === null) continue;
      refuse(
        `Variant "${variant.name}" of "${def.name}" carries a record with a field "${key}", the key tag= names for the variant`,
        variant.pos,
      );
    } else {
      const carries = variant.payloads.map(typeToString).join(", ");
      refuse(
        `Variant "${variant.name}" of "${def.name}" carries ${carries}, which has no fields to stand beside the "${key}" that tag= names: carry one record, or nothing`,
        variant.pos,
      );
    }
  }
}

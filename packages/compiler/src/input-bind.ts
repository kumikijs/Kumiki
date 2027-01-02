import { type TypeEnv, unaliasType } from "./assignable.ts";
import type { TypeExpr } from "./ast.ts";
import { unionAsTagReceiver } from "./typecheck/members.ts";

/** The base types an `input` can bind, each with the field it is read from. */
export type InputBindBase = "Text" | "Int" | "Float" | "Time";

export const TIME_INPUT_PATTERNS: ReadonlyMap<string, string> = new Map([
  ["date", "yyyy-MM-dd"],
  ["datetime-local", "yyyy-MM-ddTHH:mm"],
]);

export const INPUT_BIND_TYPES: Readonly<Record<InputBindBase, readonly string[]>> = {
  Text: [
    "text",
    "email",
    "password",
    "url",
    "search",
    "tel",
    "number",
    "date",
    "datetime-local",
    "time",
    "month",
    "week",
    "color",
  ],
  Int: ["number"],
  Float: ["number"],
  Time: [...TIME_INPUT_PATTERNS.keys()],
};

const BASES = Object.keys(INPUT_BIND_TYPES) as InputBindBase[];

/** What an `input` reads for the value it is bound to, whose empty field is `None` where `isOptional`. */
export type InputBind = { readonly base: InputBindBase; readonly isOptional: boolean };

/** How an `input` bound to a value of `type` reads it, or `null` where none can be bound to it. */
export function inputBindOf(type: TypeExpr | null, env: TypeEnv): InputBind | null {
  const whole = unaliasType(type, env);
  const read = unionAsTagReceiver(whole, env) ?? whole;
  const isOptional = read?.kind === "TypeApp" && read.name === "Option";
  const held = isOptional ? unaliasType(read.args[0] ?? null, env) : whole;
  if (held?.kind !== "TypePrim") return null;
  const base = BASES.find((b) => b === held.name);
  // An empty field is the empty `Text`, so nothing in it could stand for `None`.
  return base === undefined || (isOptional && base === "Text") ? null : { base, isOptional };
}

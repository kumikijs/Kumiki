import type { Expr } from "./ast.ts";
import { isUnwrapStep, type PathStep, UNWRAP_SEGMENT } from "./codegen/path-segment.ts";
import { textLiteral } from "./text-literal.ts";

export type BindStep = Expr & { kind: "FieldAccess" | "Index" | "MethodCall" };

export type BindTarget = {
  root: Expr;
  steps: BindStep[];
  /** `null` when a step is a call, which names no place. */
  path: PathStep[] | null;
};

/**
 * The checker and the lowering both read a target through `bindTarget`, so the
 * root and steps the checker judges are the ones the lowering emits, for a
 * `bind=` target and an `error(field=…)` path alike.
 */
export function bindTarget(value: Expr): BindTarget {
  const steps: BindStep[] = [];
  let cur = value;
  while (cur.kind === "FieldAccess" || cur.kind === "Index" || cur.kind === "MethodCall") {
    steps.unshift(cur);
    cur = cur.kind === "MethodCall" ? cur.receiver : cur.base;
  }
  const path: PathStep[] = [];
  for (const step of steps) {
    if (step.kind === "MethodCall") return { root: cur, steps, path: null };
    if (step.kind === "Index") path.push({ at: step.index });
    else path.push(isUnwrapStep(step.field, step.accessKind) ? UNWRAP_SEGMENT : step.field);
  }
  return { root: cur, steps, path };
}

/**
 * A call step spelled as the program writes it, for a message to quote: its arguments print as
 * `…`, as {@link targetAsWritten} prints any expression it cannot spell.
 */
export function callStepAsWritten(step: Expr & { kind: "MethodCall" }): string {
  return `.${step.method}(${step.args.length === 0 ? "" : "…"})`;
}

/**
 * `value` spelled as the program writes it, for a message to quote. A position has no end, so the
 * source text cannot be cut out: a call's arguments, a variant's payload and any other expression
 * print as `…`.
 */
export function targetAsWritten(value: Expr): string {
  switch (value.kind) {
    case "Ref":
      return value.name;
    case "Str":
      return textLiteral(value.value);
    case "Num":
      return value.raw;
    case "Bool":
      return String(value.value);
    case "Unit":
      return "()";
    case "UnaryOp":
      return `${value.op}${targetAsWritten(value.rhs)}`;
    case "Variant":
      return value.payload.length === 0 ? value.name : `${value.name}(…)`;
    case "FieldAccess":
      return `${targetAsWritten(value.base)}.${value.field}`;
    case "Index":
      return `${targetAsWritten(value.base)}[${targetAsWritten(value.index)}]`;
    case "MethodCall":
      return `${targetAsWritten(value.receiver)}${callStepAsWritten(value)}`;
    default:
      return "…";
  }
}

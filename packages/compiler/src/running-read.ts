import { type Expr, isNameAlone, type Pos } from "./ast.ts";

const RUNNING = "running";

/** `<name>.running` or `<name>.running(<input>)`, which asks whether the effect `name` is running. */
export type RunningRead = {
  readonly name: string;
  /** Where the name is. */
  readonly pos: Pos;
  readonly args: readonly Expr[];
};

/**
 * `e` as a question about an effect, or null for an expression written in no such form. Whether it
 * is one is for the caller to say, who knows what the name stands for: a local or a slot of that
 * name hides the effect, and its `.running` is a member of its value.
 */
export function runningRead(e: Expr): RunningRead | null {
  switch (e.kind) {
    case "FieldAccess":
      return e.field === RUNNING ? askedOf(e.base, []) : null;
    case "MethodCall":
      return e.method === RUNNING ? askedOf(e.receiver, e.args) : null;
    case "Call": {
      // A call on a capitalised name parses as one qualified by it.
      const name = e.callee.slice(0, -RUNNING.length - 1);
      return e.callee === `${name}.${RUNNING}` ? { name, pos: e.pos, args: e.args } : null;
    }
    default:
      return null;
  }
}

function askedOf(of: Expr, args: readonly Expr[]): RunningRead | null {
  return of.kind === "Ref" || isNameAlone(of) ? { name: of.name, pos: of.pos, args } : null;
}

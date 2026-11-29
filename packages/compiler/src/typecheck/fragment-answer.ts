import { unknownType } from "../assignable.ts";
import type { TypeExpr } from "../ast.ts";
import { TYPE_ARGUMENT_OF } from "../stdlib-members.ts";
import type { SymbolTable } from "./context.ts";
import { container, prim } from "./infer.ts";
import { fragmentRow } from "./members.ts";

/**
 * The type `recv.method`'s fragment is checked against, from its row's `answer`, or `null`. A
 * `self-any-T` keeps every type argument but `T`: `Option(?)` over an `Option(T)`, and
 * `Result(?, E)` over a `Result(T, E)`.
 */
export function fragmentAnswerType(
  recv: TypeExpr | null,
  method: string,
  sym: SymbolTable,
): TypeExpr | null {
  const found = fragmentRow(recv, method, sym);
  if (found === null) return null;
  const { app } = found;
  switch (found.fragment.answer) {
    case null:
      return null;
    case "Bool":
      return prim("Bool", app.pos);
    case "self-any-T":
      return container(
        app.name,
        app.args.map((a, i) => (i === TYPE_ARGUMENT_OF.T ? unknownType(a.pos) : a)),
        app.pos,
      );
  }
}

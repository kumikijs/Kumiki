import { type Expr, isNameAlone, type Pos } from "./ast.ts";

/** `<name>.<member>` or `<name>.<member>(<args>)`, where `name` may be that of an effect. */
export type EffectMember = {
  readonly name: string;
  /** Where the name is. */
  readonly pos: Pos;
  /** Null where nothing follows the member. */
  readonly args: readonly Expr[] | null;
};

/**
 * `e` as `member` of an effect, or null for an expression written in no such form. Whether the name
 * is an effect's is for the caller to say, who knows what it stands for: a local or a slot of that
 * name hides the effect, and the member is one of its value.
 */
function effectMember(e: Expr, member: string): EffectMember | null {
  switch (e.kind) {
    case "FieldAccess":
      return e.field === member ? memberOf(e.base, null) : null;
    case "MethodCall":
      return e.method === member ? memberOf(e.receiver, e.args) : null;
    case "Call": {
      // A call on a capitalised name parses as one qualified by it.
      const name = e.callee.slice(0, -member.length - 1);
      return e.callee === `${name}.${member}` ? { name, pos: e.pos, args: e.args } : null;
    }
    default:
      return null;
  }
}

function memberOf(of: Expr, args: readonly Expr[] | null): EffectMember | null {
  return of.kind === "Ref" || isNameAlone(of) ? { name: of.name, pos: of.pos, args } : null;
}

/** The question `e` asks of an effect: whether it is running. */
export function runningRead(e: Expr): (EffectMember & { readonly args: readonly Expr[] }) | null {
  const read = effectMember(e, "running");
  return read && { ...read, args: read.args ?? [] };
}

/** The refetch of an effect that `e` stands for in a test. */
export const refetchOf = (e: Expr): EffectMember | null => effectMember(e, "refetch");

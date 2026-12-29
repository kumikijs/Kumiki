import { asWritten, unaliasType, unknownType } from "../assignable.ts";
import type { Expr, Pos, TypeExpr } from "../ast.ts";
import { fragmentArgument, mappedParam, TYPE_ARGUMENT_OF } from "../stdlib-members.ts";
import { BUILTIN_UNION_PAYLOADS } from "../stdlib-types.ts";
import { checkAgainst } from "./against.ts";
import { type Ctx, hasError, type KumikiError, type SymbolTable } from "./context.ts";
import { fragmentAnswerType } from "./fragment-answer.ts";
import { commonType, container, inferType, isKnown } from "./infer.ts";
import { bindFragment, fragmentBody, unionAsTagReceiver } from "./members.ts";

type MethodCall = Expr & { kind: "MethodCall" };
type Application = Extract<TypeExpr, { kind: "TypeApp" }>;

/**
 * What `call`, a method whose result an argument decides, answers on `recv`: `fold` its accumulator,
 * `map` and `map-err` the receiver's container with the answer in place of what they replace,
 * `flat-map` the container its fragment answers, `zip` a list of pairs, and `to-map` and `group-by` a
 * Map keyed by what the fragment answers. `null` for any other method, for a receiver without this one, and for a `fold` whose fragment is not known to answer an
 * accumulator. Elsewhere an argument whose type is undecided leaves a `?`.
 */
export function fragmentCallResult(
  recv: TypeExpr | null,
  call: MethodCall,
  sym: SymbolTable,
  ctx: Ctx,
): TypeExpr | null {
  const app = containerRead(recv, sym);
  if (app === null) return null;
  const at = mappedPlace(app, call);
  if (at !== null)
    return mappedResult(app, at, fragmentAnswer(recv, call, sym, ctx), sym, call.pos);
  switch (call.method) {
    case "fold":
      return app.name === "List" && call.args.length === 2
        ? foldResult(recv, call, sym, ctx)
        : null;
    case "zip":
      return app.name === "List" && call.args.length === 1 ? zipResult(app, call, sym, ctx) : null;
    case "to-map":
    case "group-by": {
      if (app.name !== "List" || call.args.length !== 1) return null;
      const element = app.args[0] ?? unknownType(call.pos);
      const held = call.method === "to-map" ? element : container("List", [element], call.pos);
      const key = fragmentAnswer(recv, call, sym, ctx) ?? unknownType(call.pos);
      return container("Map", [key, held], call.pos);
    }
    case "flat-map": {
      const open = openResult(recv, call, sym);
      if (open === null) return null;
      return commonType([open.type, fragmentAnswer(recv, call, sym, ctx)], sym) ?? open.type;
    }
    default:
      return null;
  }
}

/**
 * What `call`, a `map`, `map-err` or `flat-map`, answers on `recv` with the part its fragment
 * decides left a `?`. `at` is the type argument the fragment of a `map` or a `map-err` answers, and
 * `null` for a `flat-map`, whose fragment answers the whole: the receiver's `None` or `Err` is
 * handed on as it is, so the result is the receiver's container whatever the fragment answers.
 */
export function openResult(
  recv: TypeExpr | null,
  call: MethodCall,
  sym: SymbolTable,
): { type: TypeExpr; at: number | null } | null {
  const app = containerRead(recv, sym);
  if (app === null) return null;
  const at = mappedPlace(app, call);
  if (at !== null) return { type: mappedResult(app, at, null, sym, call.pos), at };
  if (call.method !== "flat-map" || call.args.length !== 1) return null;
  const type = fragmentAnswerType(recv, call.method, sym);
  return type === null ? null : { type, at: null };
}

/** The container `t` is, a program's own union read as the `Option` or `Result` it reads as. */
export function containerRead(t: TypeExpr | null, sym: SymbolTable): Application | null {
  const own = unaliasType(t, sym);
  const read = own?.kind === "TypeUnion" ? unionAsTagReceiver(own, sym) : own;
  return read?.kind === "TypeApp" ? read : null;
}

/** The type argument of `app` that `call`'s fragment answers anew, or `null` where it is no such call. */
export function mappedPlace(app: Application, call: MethodCall): number | null {
  if (call.args.length !== 1) return null;
  const param = mappedParam(app.name, call.method);
  return param === undefined ? null : TYPE_ARGUMENT_OF[param];
}

/** The type of what `call`'s fragment answers over `recv`, with its positionals bound. */
function fragmentAnswer(
  recv: TypeExpr | null,
  call: MethodCall,
  sym: SymbolTable,
  ctx: Ctx,
): TypeExpr | null {
  const read = readFragment(recv, call, sym, ctx);
  return read === null ? null : inferType(read.body, sym, read.scope);
}

function readFragment(recv: TypeExpr | null, call: MethodCall, sym: SymbolTable, ctx: Ctx) {
  const fragment = fragmentArgument(call.method);
  const written = fragment && call.args[fragment.index];
  if (written === undefined) return null;
  const body = fragmentBody(written, sym, ctx);
  return { body, ...bindFragment(recv, call, body, sym, ctx) };
}

/**
 * The accumulator, where the fragment is known to answer it: the check of the fragment reports
 * nothing, and its result has a type. The type is read off that check, so that a `fold` with an
 * error has none.
 */
function foldResult(
  recv: TypeExpr | null,
  call: MethodCall,
  sym: SymbolTable,
  ctx: Ctx,
): TypeExpr | null {
  const read = readFragment(recv, call, sym, ctx);
  if (!read?.acc || !isKnown(read.acc.result, sym)) return null;
  const refused: KumikiError[] = [];
  checkAgainst(read.body, read.acc.type, sym, refused, read.scope);
  return hasError(refused) ? null : read.acc.type;
}

function zipResult(app: Application, call: MethodCall, sym: SymbolTable, ctx: Ctx): TypeExpr {
  const [other] = call.args;
  const list = other === undefined ? null : unaliasType(inferType(other, sym, ctx), sym);
  const paired = list?.kind === "TypeApp" && list.name === "List" ? list.args[0] : undefined;
  const { pos } = call;
  const pair = [app.args[0] ?? unknownType(pos), paired ?? unknownType(pos)];
  return container("List", [container("Tuple", pair, pos)], pos);
}

function mappedResult(
  app: Application,
  at: number,
  answer: TypeExpr | null,
  sym: SymbolTable,
  pos: Pos,
): TypeExpr {
  const args = app.args.map((a, i) => (i === at ? (answer ?? unknownType(pos)) : a));
  return asTagged(container(app.name, args, pos), sym);
}

// A mapped `Option` or `Result` is a `Some`, `None`, `Ok` or `Err` the call builds, so where a
// union of the program's own declares such a tag it is a value of that union too, as the variant
// written out is.
function asTagged(app: Application, sym: SymbolTable): TypeExpr {
  const tags =
    app.name === "Option" || app.name === "Result"
      ? BUILTIN_UNION_PAYLOADS.get(app.name)
      : undefined;
  if (tags === undefined || ![...tags.keys()].some((tag) => sym.unionsByTag.has(tag))) return app;
  return asWritten(
    app,
    [...tags].map(([tag, at]) => ({
      tag,
      payloads: at === null ? [] : [app.args[at] ?? unknownType(app.pos)],
    })),
  );
}

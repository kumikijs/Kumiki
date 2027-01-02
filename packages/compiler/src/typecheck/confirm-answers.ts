import { typeToString } from "../assignable.ts";
import type { Def, Expr, Pos, Program, ReducerDef, TypeExpr } from "../ast.ts";
import { fieldNamesReducer } from "../capabilities.ts";
import { ANSWER_EVENT, isAnswerEvent } from "../handed-over.ts";
import { type DefIndex, referencesIn } from "../references.ts";
import type { Ctx, KumikiError, SymbolTable } from "./context.ts";
import { commonType, firstApart, inferType } from "./infer.ts";

/** What a `confirm` hands a reducer that it names and that reads the value of the answer. */
export type Asked = {
  /** The field that names the reducer, `onYes` or `onNo`. */
  readonly field: string;
  /** The `value` of the `confirm`, or `undefined` where it has none. */
  readonly value: Expr | undefined;
  readonly type: TypeExpr | null;
  readonly pos: Pos;
  readonly errors: KumikiError[];
};

/** The name `r` gives the value of the answer that runs it, where it reads one. */
function valueBind({ on }: ReducerDef): string | undefined {
  const [bind] = isAnswerEvent(on) ? (on.binds ?? []) : [];
  return bind === undefined || bind.name === "_" ? undefined : bind.name;
}

/**
 * The tiles first, whose scopes type what an event on them hands a reducer. A reducer that reads the
 * value of an answer comes after those that ask for the answer, and a test after every reducer. Each
 * definition is to be checked before the next is taken, which `sym.asked` chooses.
 */
export function* inCheckOrder(
  defs: readonly Def[],
  index: DefIndex,
  sym: SymbolTable,
): Iterable<Def> {
  const [tiles, rest, tests]: [Def[], Def[], Def[]] = [[], [], []];
  const answered: ReducerDef[] = [];
  for (const def of defs) {
    if (def.kind === "ReducerDef" && valueBind(def) !== undefined) answered.push(def);
    else if (def.kind === "TileDef") tiles.push(def);
    else if (def.kind === "TestDef") tests.push(def);
    else rest.push(def);
  }
  yield* tiles;
  yield* rest;
  yield* askersFirst(answered, index, sym);
  yield* tests;
}

/**
 * `reducers`, each after those of them that name it. Of some that name each other, one comes first
 * that is handed a value of a known type by what is checked already.
 */
function* askersFirst(
  reducers: readonly ReducerDef[],
  index: DefIndex,
  sym: SymbolTable,
): Iterable<ReducerDef> {
  const named = new Map(
    reducers.map((r) => {
      const refs = referencesIn(r, index).filter(({ layer }) => layer === "reducer");
      return [r, new Set(refs.map(({ name }) => name))] as const;
    }),
  );
  const left = [...reducers];
  while (left.length > 0) {
    const free = left.findIndex(
      (r) => !left.some((other) => other !== r && named.get(other)?.has(r.name)),
    );
    const next = free === -1 ? left.findIndex((r) => askedType(r.name, sym) !== null) : free;
    yield* left.splice(Math.max(next, 0), 1);
  }
}

/** Notes what the argument of an emitted `confirm` hands each reducer it names. */
export function noteAsked(
  arg: Expr & { kind: "RecordLit" },
  sym: SymbolTable,
  errors: KumikiError[],
  ctx: Ctx,
): void {
  const value = arg.fields.find((f) => f.name === "value")?.value;
  for (const { name: field, value: named } of arg.fields) {
    if (named.kind !== "Ref" || !fieldNamesReducer("confirm", field)) continue;
    const reducer = sym.reducers.get(named.name);
    if (reducer === undefined || valueBind(reducer) === undefined) continue;
    const type = value === undefined ? null : inferType(value, sym, ctx);
    const asked = sym.asked.get(reducer.name) ?? [];
    asked.push({ field, value, type, pos: arg.pos, errors });
    sym.asked.set(reducer.name, asked);
  }
}

/** The type of the value each `confirm` that names `reducer` hands it, or `null` for none. */
export function askedType(reducer: string, sym: SymbolTable): TypeExpr | null {
  const given = (sym.asked.get(reducer) ?? []).filter(({ value }) => value !== undefined);
  return commonType(
    given.map(({ type }) => type),
    sym,
  );
}

/**
 * Holds every `confirm` that names one reducer to one type of `value`, and the reducer of an answer
 * to being named by one. `found` has the reports of each definition, to which these are added.
 */
export function checkAnswers(
  program: Program,
  sym: SymbolTable,
  found: ReadonlyMap<Def, KumikiError[]>,
): void {
  for (const def of program.defs) {
    if (def.kind !== "ReducerDef" || !isAnswerEvent(def.on)) continue;
    if (!isNamed(def.name, sym)) found.get(def)?.push(neverAsked(def));
    const bind = valueBind(def);
    if (bind === undefined) continue;
    const asked = sym.asked.get(def.name) ?? [];
    for (const { field, value, pos, errors } of asked) {
      if (value !== undefined) continue;
      errors.push({
        code: "E0214",
        kind: "missing-record-field",
        message:
          `This confirm names reducer "${def.name}" as "${field}", which reads the value of the ` +
          `answer as ${bind}, and has no field "value"`,
        pos,
      });
    }
    const given = asked.filter(({ value }) => value !== undefined);
    const apart = firstApart(
      given.map(({ type }) => type),
      sym,
    );
    const odd = given[apart?.at ?? -1];
    if (!apart || !odd?.value || !odd.type) continue;
    odd.errors.push({
      code: "E0201",
      kind: "type-mismatch",
      message:
        `Expected ${typeToString(apart.before)}, the type of the value another confirm hands ` +
        `reducer "${def.name}", but got ${typeToString(odd.type)}`,
      pos: odd.value.pos,
    });
  }
}

function isNamed(reducer: string, { reducerCallers, prefetchTargets }: SymbolTable): boolean {
  const { handler, confirm, status } = reducerCallers;
  return [handler, confirm, status, prefetchTargets].some((names) => names.has(reducer));
}

function neverAsked({ name, on }: ReducerDef): KumikiError {
  return {
    code: "W0242",
    kind: "answer-never-asked",
    severity: "warning",
    message:
      `Reducer "${name}" waits for ${ANSWER_EVENT}, and no confirm names it in "onYes" or "onNo", ` +
      "so it never runs",
    pos: on.pos,
  };
}

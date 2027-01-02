export const RECEIVER_MEMBERS = {
  Map: [
    "keys",
    "values",
    "entries",
    "size",
    "is-empty",
    "has",
    "get",
    "get-or",
    "insert",
    "remove",
    "update",
    "merge",
    "filter",
    "map",
  ],
  Set: [
    "size",
    "is-empty",
    "has",
    "add",
    "remove",
    "toggle",
    "union",
    "intersect",
    "diff",
    "filter",
    "to-list",
  ],
  List: [
    "length",
    "is-empty",
    "get",
    "head",
    "tail",
    "last",
    "push",
    "prepend",
    "concat",
    "slice",
    "reverse",
    "sort",
    "sort-by",
    "unique",
    "map",
    "filter",
    "contains",
    "find",
    "fold",
    "join",
    "chunk",
    "zip",
    "to-map",
    "group-by",
    "to-set",
  ],
  Option: ["is-some", "is-none", "get", "get-or", "map", "flat-map", "filter", "or", "to-list"],
  Result: [
    "is-ok",
    "is-err",
    "get",
    "get-err",
    "get-or",
    "map",
    "map-err",
    "flat-map",
    "or",
    "to-option",
  ],
  Text: [
    "length",
    "is-empty",
    "upper",
    "lower",
    "trim",
    "starts-with",
    "ends-with",
    "contains",
    "split",
    "replace",
    "slice",
    "parse-int",
    "parse-float",
    "url-encode",
  ],
  Int: [
    "abs",
    "neg",
    "min",
    "max",
    "clamp",
    "floor",
    "ceil",
    "round",
    "sqrt",
    "log",
    "exp",
    "pow",
    "to-float",
  ],
  Float: [
    "abs",
    "neg",
    "min",
    "max",
    "clamp",
    "floor",
    "ceil",
    "round",
    "sqrt",
    "log",
    "exp",
    "pow",
    "to-int",
  ],
  Bool: [],
  Time: ["plus", "minus", "diff", "format", "to-ms"],
  Duration: ["to-ms"],
  Bytes: [],
  File: [],
  EffectId: [],
  Decoder: [],
  Tuple: [],
  Unit: [],
} as const satisfies Record<string, readonly string[]>;

/** Every value has these, whatever its type. `show` on an opaque handle is E0204, refused where the value is shown rather than by this set. */
export const UNIVERSAL_MEMBERS: ReadonlySet<string> = new Set(["show"]);

export type Receiver = keyof typeof RECEIVER_MEMBERS;
export type MemberOf<R extends Receiver> = (typeof RECEIVER_MEMBERS)[R][number];

const FIXED_PARAMS = ["Int", "Float", "Text", "Time", "Duration"] as const;

/** A parameter of the type it names, whatever the receiver's type arguments are. */
export type FixedParam = (typeof FIXED_PARAMS)[number];

const FIXED_PARAM_SET: ReadonlySet<string> = new Set(FIXED_PARAMS);

export function isFixedParam(param: ReceiverParam): param is FixedParam {
  return FIXED_PARAM_SET.has(param);
}

// `self` is the receiver's own type, as the `other` of `Map.merge` or `Option.or` is.
type MapParam = "K" | "V" | "self";
type SetParam = "T" | "self";
// `self-any-T` is the receiver's own type with any element: a `List(?)` over a `List(T)`.
type ListParam = "T" | "self" | "self-any-T" | "Int" | "Text";

// A number `<` compares the receiver with: an `Int` or a `Float`, and of its own `nominal` type
// where it has one.
type NumberParam = "comparable";

/**
 * A parameter another rule checks: a fragment's answer is its row's `answer` in
 * `FRAGMENT_ARGUMENTS`, `get-or`'s default is what the call answers, and `fold`'s init decides the
 * accumulator's type.
 */
type ParamCheckedElsewhere = "fragment" | "default" | "init";

const CHECKED_ELSEWHERE: ReadonlySet<string> = new Set([
  "fragment",
  "default",
  "init",
] satisfies ParamCheckedElsewhere[]);

export type ReceiverParam =
  | MapParam
  | SetParam
  | ListParam
  | NumberParam
  | FixedParam
  | ParamCheckedElsewhere;

export function isCheckedElsewhere(param: ReceiverParam): param is ParamCheckedElsewhere {
  return CHECKED_ELSEWHERE.has(param);
}

/** A parameter that is a type argument of the receiver. */
export type TypeArgumentParam = Exclude<
  MapParam | SetParam | ListParam,
  "self" | "self-any-T" | FixedParam
>;

export function isTypeArgumentParam(param: ReceiverParam): param is TypeArgumentParam {
  return param in TYPE_ARGUMENT_OF;
}

type ParamRow<R extends Receiver, P extends string> = Readonly<
  Record<MemberOf<R>, readonly (P | ParamCheckedElsewhere)[]>
>;

const NUMBER_PARAMS = {
  abs: [],
  neg: [],
  min: ["comparable"],
  max: ["comparable"],
  clamp: ["comparable", "comparable"],
  floor: [],
  ceil: [],
  round: [],
  sqrt: [],
  log: [],
  exp: [],
  pow: ["Float"],
} as const satisfies Readonly<
  Record<MemberOf<"Int"> & MemberOf<"Float">, readonly (NumberParam | FixedParam)[]>
>;

/**
 * The parameters of each member of each receiver, as many as its signature in stdlib.md has. A
 * member without a line here is a `tsc` error.
 */
export const RECEIVER_PARAMS = {
  Map: {
    keys: [],
    values: [],
    entries: [],
    size: [],
    "is-empty": [],
    has: ["K"],
    get: ["K"],
    "get-or": ["K", "default"],
    insert: ["K", "V"],
    remove: ["K"],
    // The fragment answers the entry's new value.
    update: ["K", "V"],
    merge: ["self"],
    filter: ["fragment"],
    map: ["fragment"],
  },
  Set: {
    size: [],
    "is-empty": [],
    has: ["T"],
    add: ["T"],
    remove: ["T"],
    toggle: ["T"],
    union: ["self"],
    intersect: ["self"],
    diff: ["self"],
    filter: ["fragment"],
    "to-list": [],
  },
  List: {
    length: [],
    "is-empty": [],
    get: ["Int"],
    head: [],
    tail: [],
    last: [],
    push: ["T"],
    prepend: ["T"],
    concat: ["self"],
    slice: ["Int", "Int"],
    reverse: [],
    sort: [],
    "sort-by": ["fragment"],
    unique: [],
    map: ["fragment"],
    filter: ["fragment"],
    contains: ["T"],
    find: ["fragment"],
    fold: ["init", "fragment"],
    join: ["Text"],
    chunk: ["Int"],
    zip: ["self-any-T"],
    "to-map": ["fragment"],
    "group-by": ["fragment"],
    "to-set": [],
  },
  Option: {
    "is-some": [],
    "is-none": [],
    get: [],
    "get-or": ["default"],
    map: ["fragment"],
    "flat-map": ["fragment"],
    filter: ["fragment"],
    or: ["self"],
    "to-list": [],
  },
  Result: {
    "is-ok": [],
    "is-err": [],
    get: [],
    "get-err": [],
    "get-or": ["default"],
    map: ["fragment"],
    "map-err": ["fragment"],
    "flat-map": ["fragment"],
    or: ["self"],
    "to-option": [],
  },
  Text: {
    length: [],
    "is-empty": [],
    upper: [],
    lower: [],
    trim: [],
    "starts-with": ["Text"],
    "ends-with": ["Text"],
    contains: ["Text"],
    split: ["Text"],
    replace: ["Text", "Text"],
    slice: ["Int", "Int"],
    "parse-int": [],
    "parse-float": [],
    "url-encode": [],
  },
  Time: {
    plus: ["Duration"],
    minus: ["Duration"],
    diff: ["Time"],
    format: ["Text"],
    "to-ms": [],
  },
  Int: { ...NUMBER_PARAMS, "to-float": [] },
  Float: { ...NUMBER_PARAMS, "to-int": [] },
  Bool: {},
  Duration: { "to-ms": [] },
  Bytes: {},
  File: {},
  EffectId: {},
  Decoder: {},
  Tuple: {},
  Unit: {},
} as const satisfies {
  Map: ParamRow<"Map", MapParam>;
  Set: ParamRow<"Set", SetParam>;
  List: ParamRow<"List", ListParam>;
  Option: ParamRow<"Option", "self">;
  Result: ParamRow<"Result", "self">;
  Text: ParamRow<"Text", FixedParam>;
  Time: ParamRow<"Time", FixedParam>;
} & { [R in Receiver]: ParamRow<R, ReceiverParam> };

// The type parameters of each receiver a fragment's positional can be, named as stdlib.md names
// them in its signatures.
type FragmentParams = { List: "T"; Option: "T"; Result: "T" | "E"; Map: "K" | "V"; Set: "T" };

export type FragmentReceiver = keyof FragmentParams;

/**
 * `Acc` is `fold`'s accumulator, typed as its init; `accumulatorType` widens it to the
 * fragment's result.
 */
export type FragmentPositional = FragmentParams[FragmentReceiver] | "Acc";

/** Which type argument of its receiver each type parameter is. */
export const TYPE_ARGUMENT_OF = { T: 0, K: 0, V: 1, E: 1 } as const satisfies Record<
  FragmentParams[FragmentReceiver] | TypeArgumentParam,
  number
>;

type HavingMethod<M extends string> = {
  [R in FragmentReceiver]: R extends Receiver ? (M extends MemberOf<R> ? R : never) : never;
}[FragmentReceiver];

/**
 * What a fragment has to answer, where the method's signature in stdlib.md fixes it. `Bool` is a
 * predicate's answer. `self-any-T` is the receiver's own type with its `T` left to the fragment:
 * what `flat-map` hands back on a `Some` / `Ok` is the answer itself, so it has to be the next
 * `Option`, or the next `Result` with the receiver's error type, and over a program's own union
 * that reads as one of those, the union itself.
 */
export type FragmentAnswer = "Bool" | "self-any-T";

type HavingT = {
  [R in FragmentReceiver]: "T" extends FragmentParams[R] ? R : never;
}[FragmentReceiver];

// `null` leaves the answer to something else, or to nothing. `self-any-T` opens the receiver's `T`,
// so a method a `Map` also has, with no `T` to open, cannot take it.
type AnswerOf<M extends string> =
  | "Bool"
  | null
  | ([HavingMethod<M>] extends [HavingT] ? "self-any-T" : never);

// A row is keyed only by a receiver that has the method, and names only that receiver's type
// parameters. `second` is absent where the fragment binds `$1` alone.
type FragmentRow<M extends string> =
  | {
      readonly index: number;
      readonly second?: undefined;
      readonly answer: AnswerOf<M>;
      readonly on: { readonly [R in HavingMethod<M>]?: readonly [FragmentParams[R]] };
    }
  | {
      readonly index: number;
      readonly second: "pair-value";
      readonly answer: AnswerOf<M>;
      readonly on: {
        readonly [R in HavingMethod<M>]?: R extends "Map"
          ? readonly ["K", "V"]
          : readonly [FragmentParams[R]];
      };
    }
  | {
      readonly index: number;
      readonly second: "element";
      readonly answer: AnswerOf<M>;
      readonly on: { readonly List: readonly ["Acc", "T"] };
    };

type FragmentMethod =
  | "filter"
  | "map"
  | "find"
  | "sort-by"
  | "to-map"
  | "group-by"
  | "fold"
  | "flat-map"
  | "update"
  | "map-err";

/**
 * Where each method's fragment argument is (`index`), what it has to answer (`answer`), and what
 * the checker types its positionals as, `$1` first. On a `pair-value` row the length also decides
 * the shape the lowering takes apart: two positionals are a Map's key and value; one is the
 * element, split if a pair — except on a `Set`, whose `filter` is handed each member as an
 * `[element, true]` entry, and whose one positional is that entry's key, whole. A receiver without
 * the method is E0108.
 */
export const FRAGMENT_ARGUMENTS = {
  filter: {
    index: 0,
    second: "pair-value",
    answer: "Bool",
    on: { List: ["T"], Option: ["T"], Map: ["K", "V"], Set: ["T"] },
  },
  // The new value, of any type.
  map: {
    index: 0,
    second: "pair-value",
    answer: null,
    on: { List: ["T"], Option: ["T"], Result: ["T"], Map: ["K", "V"] },
  },
  find: { index: 0, second: "pair-value", answer: "Bool", on: { List: ["T"] } },
  // Its key, which `checkSortKey` checks.
  "sort-by": { index: 0, second: "pair-value", answer: null, on: { List: ["T"] } },
  // The key of the entry the element goes to, which types the Map they answer.
  "to-map": { index: 0, second: "pair-value", answer: null, on: { List: ["T"] } },
  "group-by": { index: 0, second: "pair-value", answer: null, on: { List: ["T"] } },
  // The next accumulator, typed as `Acc`.
  fold: { index: 1, second: "element", answer: null, on: { List: ["Acc", "T"] } },
  "flat-map": { index: 0, answer: "self-any-T", on: { Option: ["T"], Result: ["T"] } },
  // The entry's new value, its parameter in `RECEIVER_PARAMS`.
  update: { index: 1, answer: null, on: { Map: ["V"] } },
  // The new error, of any type.
  "map-err": { index: 0, answer: null, on: { Result: ["E"] } },
} as const satisfies { readonly [M in FragmentMethod]: FragmentRow<M> };

export type FragmentPositionals =
  | readonly [FragmentPositional]
  | readonly [FragmentPositional, FragmentPositional];

export type FragmentArgument = {
  readonly index: number;
  readonly second?: "pair-value" | "element";
  readonly answer: FragmentAnswer | null;
  readonly on: Readonly<Partial<Record<FragmentReceiver, FragmentPositionals>>>;
};

const FRAGMENT_ROWS: ReadonlyMap<string, FragmentArgument> = new Map(
  Object.entries(FRAGMENT_ARGUMENTS),
);

/** The fragment argument of `method`, or `undefined` when it takes none. */
export function fragmentArgument(method: string): FragmentArgument | undefined {
  return FRAGMENT_ROWS.get(method);
}

/** How many positionals the fragment binds: a `second` binds `$2` as well. */
export function fragmentBinds(fragment: FragmentArgument): 1 | 2 {
  return fragment.second === undefined ? 1 : 2;
}

/**
 * The type parameter of each receiver that `map` or `map-err` answers anew: over a `Map(K, V)`,
 * `map` answers a `Map(K, V')`. A receiver that gains either without a line here is a `tsc` error.
 */
const MAPPED_PARAMS = {
  map: { List: "T", Option: "T", Result: "T", Map: "V" },
  "map-err": { Result: "E" },
} as const satisfies {
  readonly [M in "map" | "map-err"]: { readonly [R in HavingMethod<M>]: FragmentParams[R] };
};

const MAPPED_ROWS = new Map<string, ReadonlyMap<string, FragmentParams[FragmentReceiver]>>(
  Object.entries(MAPPED_PARAMS).map(([m, row]) => [m, new Map(Object.entries(row))]),
);

/** The type parameter of `receiver` that `method` answers anew, or `undefined` where it does not. */
export function mappedParam(
  receiver: string,
  method: string,
): FragmentParams[FragmentReceiver] | undefined {
  return MAPPED_ROWS.get(method)?.get(receiver);
}

const PARAM_ROWS = new Map<string, ReadonlyMap<string, readonly ReceiverParam[]>>(
  Object.entries(RECEIVER_PARAMS).map(([r, row]) => [r, new Map(Object.entries(row))]),
);

/** The parameters of `receiver.member`, or `undefined` when the table has no row for it. */
export function receiverParams(
  receiver: string,
  member: string,
): readonly ReceiverParam[] | undefined {
  return PARAM_ROWS.get(receiver)?.get(member);
}

/** How many of a member's last parameters a call may leave out: `slice(start)` runs to the end. */
const OPTIONAL_TRAILING = { List: { slice: 1 }, Text: { slice: 1 } } as const satisfies {
  readonly [R in Receiver]?: { readonly [M in MemberOf<R>]?: 1 };
};

const OPTIONAL_ROWS = new Map<string, ReadonlyMap<string, number>>(
  Object.entries(OPTIONAL_TRAILING).map(([r, row]) => [r, new Map(Object.entries(row))]),
);

export type MemberArity = { readonly min: number; readonly max: number };

/**
 * The least and the most arguments `member` takes on `receivers`, or `undefined` where none of them
 * has it. A receiver whose type is undecided may be any that has the member, so there `receivers`
 * is every one.
 */
export function memberArity(
  member: string,
  receivers: readonly string[] = [...PARAM_ROWS.keys()],
): MemberArity | undefined {
  if (UNIVERSAL_MEMBERS.has(member)) return { min: 0, max: 0 };
  const arities = receivers.flatMap((r): MemberArity[] => {
    const max = receiverParams(r, member)?.length;
    if (max === undefined) return [];
    return [{ min: max - (OPTIONAL_ROWS.get(r)?.get(member) ?? 0), max }];
  });
  if (arities.length === 0) return undefined;
  return {
    min: Math.min(...arities.map((a) => a.min)),
    max: Math.max(...arities.map((a) => a.max)),
  };
}

const MEMBER_SETS = new Map<string, ReadonlySet<string>>(
  Object.entries(RECEIVER_MEMBERS).map(([r, ms]) => [r, new Set<string>(ms)]),
);

/** True when `r` is a receiver this table speaks for. */
export function isReceiver(r: string): r is Receiver {
  return MEMBER_SETS.has(r);
}

export function isOwnMember<R extends Receiver>(
  receiver: R,
  member: string,
): member is MemberOf<R> {
  return MEMBER_SETS.get(receiver)?.has(member) ?? false;
}

/** True when `member` is a member of `receiver` — its own, or one every value has. */
export function hasMember(receiver: Receiver, member: string): boolean {
  return UNIVERSAL_MEMBERS.has(member) || (MEMBER_SETS.get(receiver)?.has(member) ?? false);
}

/** The receivers that do have `member`, for a diagnostic that names them. */
export function receiversOf(member: string): Receiver[] {
  return (Object.keys(RECEIVER_MEMBERS) as Receiver[]).filter((r) =>
    MEMBER_SETS.get(r)?.has(member),
  );
}

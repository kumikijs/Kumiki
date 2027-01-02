import type { LeftOutField, Pos, RefinementPred, TypeDef, TypeExpr } from "./ast.ts";

const NO_POS: Pos = { line: 0, col: 0 };

// The primitives a type spells by name. `Decoder` is one too, but no spelling makes it: the parser
// leaves that name to its standard-library entry below, so a type parameter named `Decoder` is
// still the parameter, and a program's own `type Decoder` is reserved rather than a primitive's.
export const PRIM_TYPE_NAMES = [
  "Text",
  "Int",
  "Float",
  "Bool",
  "Unit",
  "Bytes",
  "Time",
  "File",
  "EffectId",
] as const;

export type SpelledPrimName = (typeof PRIM_TYPE_NAMES)[number];

/** A primitive only the standard library's own entries produce. */
export type UnspelledPrimName = "Decoder";

export type PrimName = SpelledPrimName | UnspelledPrimName;

// Their values are whatever the runtime represents them as, so a page that rendered one, or a key
// that stored one, would change when that does. `Decoder` is unspelled and opaque, `EffectId`
// spelled and opaque, so neither set is the other.
export const OPAQUE_HANDLES: ReadonlySet<PrimName> = new Set<PrimName>(["EffectId", "Decoder"]);

const prim = (name: PrimName): TypeExpr => ({ kind: "TypePrim", name, pos: NO_POS });
const ref = (name: string): TypeExpr => ({ kind: "TypeRef", name, pos: NO_POS });
const app = (name: string, ...args: TypeExpr[]): TypeExpr => ({
  kind: "TypeApp",
  name,
  args,
  pos: NO_POS,
});
type RecordType = Extract<TypeExpr, { kind: "TypeRecord" }>;

const record = (fields: Record<string, TypeExpr>): RecordType => ({
  kind: "TypeRecord",
  fields: Object.entries(fields).map(([name, type]) => ({ name, type, pos: NO_POS })),
  pos: NO_POS,
});

export { app as appType, prim as primType, record as recordType, ref as refType };

/** `Map(Text, Text)`, as a tile's `data=` and a request's `headers` are. */
export const TEXT_MAP: TypeExpr = app("Map", prim("Text"), prim("Text"));

/**
 * The name of the type of a place that takes a `T` or a `List(T)`, such as a key's values in a
 * request's `query`. A name has no space, so no program can write it.
 */
export const ONE_OR_MANY = "one or many";

/** `Map(Text, T)`, where a key may hold a `List(T)` in place of one `T`. */
export const keyedValues = (value: TypeExpr): TypeExpr =>
  app("Map", prim("Text"), app(ONE_OR_MANY, value));

/** What a query string or a form body is written from. */
export const KEYED_TEXTS: TypeExpr = keyedValues(prim("Text"));

const nominal = (
  inner: TypeExpr,
  pred?: RefinementPred,
  args: (number | string)[] = [],
): TypeExpr => ({
  kind: "TypeNominal",
  inner,
  ...(pred ? { refinement: { kind: "Refinement" as const, pred, args, pos: NO_POS } } : {}),
  pos: NO_POS,
});
const union = (variants: Record<string, TypeExpr[]>): TypeExpr => ({
  kind: "TypeUnion",
  variants: Object.entries(variants).map(([name, payloads]) => ({ name, payloads, pos: NO_POS })),
  pos: NO_POS,
});

export { union as unionType };

const def = (name: string, body: TypeExpr, params: string[] = []): TypeDef => ({
  kind: "TypeDef",
  name,
  params,
  body,
  pos: NO_POS,
});

/**
 * The record the runtime keeps in the `route` slot; its field names must be `emptyRoute()`'s keys,
 * or a test's `route` seed is refused or left partly undefined. The runtime's `ParsedRoute` also
 * carries an optional `childPattern`, which picks the tile `route-outlet` renders and the sub-route
 * a route event fires for; that is runtime bookkeeping, not part of the type.
 */
export const ROUTE_TYPE: RecordType = record({
  path: prim("Text"),
  pattern: prim("Text"),
  params: app("Map", prim("Text"), prim("Text")),
  query: app("Map", prim("Text"), prim("Text")),
  "query-all": app("Map", prim("Text"), app("List", prim("Text"))),
  hash: app("Option", prim("Text")),
});

const HTTP_ERROR_TYPE: RecordType = record({
  status: ref("HttpStatus"),
  message: prim("Text"),
  body: app("Option", prim("Text")),
  headers: TEXT_MAP,
});

const MAY_LEAVE_OUT: ReadonlyMap<TypeExpr, LeftOutField> = new Map<TypeExpr, LeftOutField>([
  [ROUTE_TYPE, "query-all"],
  [HTTP_ERROR_TYPE, "headers"],
]);

/** The field that a literal of `type` may leave out. */
export const fieldLeftOut = (type: TypeExpr): LeftOutField | undefined => MAY_LEAVE_OUT.get(type);

const PANIC_INFO_FIELDS = {
  message: prim("Text"),
  location: prim("Text"),
  "episode-id": app("Option", prim("Text")),
  cause: app("Option", prim("Text")),
  category: prim("Text"),
};

export const PANIC_INFO_TYPE: RecordType = record(PANIC_INFO_FIELDS);

// What a `route.error(<pattern>)` reducer is handed as `$event`: a `PanicInfo`'s fields and the
// `pattern` the reducer names. It is not a `PanicInfo`, because a record type matches only its own field set.
export const ROUTE_ERROR_INFO_TYPE: RecordType = record({
  ...PANIC_INFO_FIELDS,
  pattern: prim("Text"),
});

// `route`, `$route` and a panic reducer's `$event` are typed from the exports above.
export const STDLIB_TYPES: readonly TypeDef[] = [
  def("HttpStatus", nominal(prim("Int"), "between", [0, 599])),
  def("HttpError", HTTP_ERROR_TYPE),
  def("HttpResponse", record({ status: ref("HttpStatus"), headers: TEXT_MAP, body: ref("T") }), [
    "T",
  ]),
  def("Url", nominal(prim("Text"), "url")),
  def("Email", nominal(prim("Text"), "email")),
  def("Uuid", nominal(prim("Text"), "uuid")),
  def("Duration", nominal(prim("Int"))),
  // A decoder runs as a sentinel or a check, which no literal spells, so its body is a primitive
  // only `Decoder.*` produces. The parser leaves the name to this entry, so a type parameter of
  // that name is still the parameter.
  def("Decoder", prim("Decoder")),
  def("Route", ROUTE_TYPE),
  def("FormData", app("Map", prim("Text"), ref("FormValue"))),
  def("PanicInfo", PANIC_INFO_TYPE),
  def("RouteErrorInfo", ROUTE_ERROR_INFO_TYPE),
  def(
    "FormValue",
    union({
      TextV: [prim("Text")],
      NumberV: [prim("Float")],
      BoolV: [prim("Bool")],
      FileV: [prim("File")],
    }),
  ),
  def("SocketError", record({ code: prim("Int"), message: prim("Text") })),
  def("ServerEvent", record({ event: prim("Text"), id: prim("Text"), data: ref("T") }), ["T"]),
  // The HTTP handler sends a body by its tag, and a body that has none of these tags as JSON.
  def(
    "HttpBody",
    union({
      Json: [ref("T")],
      Form: [KEYED_TEXTS],
      Multipart: [keyedValues(ref("FormValue"))],
      Text: [prim("Text")],
      Bytes: [prim("Bytes")],
      Empty: [],
    }),
    ["T"],
  ),
  // The fields are `IDBKeyRange`'s, which the IndexedDB handler builds from them.
  def(
    "IndexRange",
    record({
      lower: app("Option", ref("K")),
      upper: app("Option", ref("K")),
      lowerOpen: prim("Bool"),
      upperOpen: prim("Bool"),
    }),
    ["K"],
  ),
];

const httpBody = STDLIB_TYPES.find((d) => d.name === "HttpBody")?.body;

/** The tags the HTTP handler sends a body by, whatever type declares the value. */
export const HTTP_BODY_TAGS: ReadonlySet<string> = new Set(
  httpBody?.kind === "TypeUnion" ? httpBody.variants.map((v) => v.name) : [],
);

// The runtime or the standard library builds or reads values of these, so a
// program's own definition would be what the checker reasoned about while the
// runtime kept to the entry above. The other entries name types only a program
// builds values of, and a program may declare its own.
export const RUNTIME_SUPPLIED_TYPE_NAMES: ReadonlySet<string> = new Set([
  "PanicInfo",
  "RouteErrorInfo",
  "Route",
  "HttpError",
  "HttpResponse",
  "HttpStatus",
  "SocketError",
  "ServerEvent",
  "Duration",
  "FormValue",
  "Decoder",
  "HttpBody",
  "IndexRange",
]);

// A browser reads a file's bytes only asynchronously, so the record a `change` event
// delivers cannot hold them; they are not a field. `File` stays a `TypePrim` with this
// side table, not a record in `STDLIB_TYPES` like `Route`: a record type would accept any
// `{name, size, type}` literal as a `File`, and that value has no `_file` for a `FileV`
// part or `file-url()` to read. As a prim, a `File` is only ever one the runtime made.
export const FILE_FIELDS: RecordType = record({
  name: prim("Text"),
  size: prim("Int"),
  type: prim("Text"),
});

/** How often an `effect` answers, in its `out` alone: no value has this type. */
export const STREAM = "Stream";

export const BUILTIN_TYPE_CONSTRUCTORS: ReadonlyMap<string, number | null> = new Map([
  ["List", 1],
  ["Set", 1],
  ["Map", 2],
  ["Option", 1],
  ["Result", 2],
  ["Tuple", null],
  [STREAM, 2],
]);

/** Whether an application of `name` is a value made of its arguments' parts. */
export const isTypeConstructor = (name: string): boolean =>
  BUILTIN_TYPE_CONSTRUCTORS.has(name) || name === ONE_OR_MANY;

// `Option` and `Result` have no body to read tags from, so each of their tags is listed with the
// type argument its one payload holds, or null for a tag with none: `Option(T) ; Some(T) | None`
// and `Result(T, E) ; Ok(T) | Err(E)`. Every other standard-library union's tags come from its
// definition above.
export const BUILTIN_UNION_PAYLOADS: ReadonlyMap<
  "Option" | "Result",
  ReadonlyMap<string, number | null>
> = new Map([
  [
    "Option",
    new Map<string, number | null>([
      ["Some", 0],
      ["None", null],
    ]),
  ],
  [
    "Result",
    new Map<string, number | null>([
      ["Ok", 0],
      ["Err", 1],
    ]),
  ],
]);

/**
 * The `Option` or `Result` a union's variants read as: each variant is one of its tags, carrying
 * the payloads that tag does there, and each type argument is the payload of the variant that
 * holds it (`undefined` where none does). `null` where a variant is no such tag.
 */
export function unionTagReading(
  variants: readonly { readonly name: string; readonly payloads: readonly TypeExpr[] }[],
): { readonly name: "Option" | "Result"; readonly args: readonly (TypeExpr | undefined)[] } | null {
  for (const [name, payloadAt] of BUILTIN_UNION_PAYLOADS) {
    const length = BUILTIN_TYPE_CONSTRUCTORS.get(name) ?? 0;
    const args = Array.from({ length }, (): TypeExpr | undefined => undefined);
    const reads = variants.every((v) => {
      const at = payloadAt.get(v.name);
      if (at === undefined) return false;
      if (at === null) return v.payloads.length === 0;
      const [payload] = v.payloads;
      if (payload === undefined || v.payloads.length !== 1) return false;
      args[at] = payload;
      return true;
    });
    if (reads) return { name, args };
  }
  return null;
}

export const BUILTIN_UNION_TAGS: ReadonlyMap<string, readonly string[]> = new Map(
  [...BUILTIN_UNION_PAYLOADS].map(([name, tags]) => [name, [...tags.keys()]]),
);

const PRIM_TYPE_NAME_SET: ReadonlySet<string> = new Set(PRIM_TYPE_NAMES);

export function isPrimTypeName(name: string): name is SpelledPrimName {
  return PRIM_TYPE_NAME_SET.has(name);
}

export type ReservedTypeReason = "primitive" | "constructor" | "runtime-supplied";

// The primitives and the constructors are read from the tables the parser and
// the checker resolve those names by, so a name added to either is reserved with
// no second list to update; the runtime-supplied names are a list of their own.
// A program's definition under any of them could only be half-applied.
export function reservedTypeReason(name: string): ReservedTypeReason | undefined {
  if (isPrimTypeName(name)) return "primitive";
  if (BUILTIN_TYPE_CONSTRUCTORS.has(name)) return "constructor";
  if (RUNTIME_SUPPLIED_TYPE_NAMES.has(name)) return "runtime-supplied";
  return undefined;
}

export function isReservedTypeName(name: string): boolean {
  return reservedTypeReason(name) !== undefined;
}

export function typeCandidates(userTypeNames: Iterable<string>): string[] {
  return [
    ...userTypeNames,
    ...STDLIB_TYPES.map((t) => t.name),
    ...BUILTIN_TYPE_CONSTRUCTORS.keys(),
    ...PRIM_TYPE_NAMES,
  ];
}

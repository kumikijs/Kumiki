import type { BuiltinEffectName } from "@kumikijs/runtime";
import { declaredAnswer } from "./answers.ts";
import { assignable, type TypeEnv, unaliasType, unknownType } from "./assignable.ts";
import type { AppDef, Pos, TypeExpr } from "./ast.ts";
import { appType, KEYED_TEXTS, primType, recordType, refType, unionType } from "./stdlib-types.ts";

/** The standard capabilities the runtime answers itself, unless a host provider does. */
const HANDLED_CAPABILITIES: ReadonlySet<string> = new Set([
  "http.get",
  "http.post",
  "http.put",
  "http.patch",
  "http.delete",
  "http.cancel",
  "storage.read",
  "storage.write",
  "storage.watch",
  "session.read",
  "session.write",
  "indexed.read",
  "indexed.write",
  "indexed.delete",
  "nav.push",
  "nav.replace",
  "nav.back",
  "clipboard.write",
  "file.save",
  "notification.show",
  "log.write",
  "geo.read",
  "socket.connect",
  "socket.send",
]);

/** The standard capabilities only a host provider answers. */
const HOST_CAPABILITIES: ReadonlySet<string> = new Set([
  "clipboard.read",
  "analytics.send",
  "crypto.random",
  "crypto.hash",
  "media.camera",
  "media.microphone",
]);

/** Capabilities that may appear in `app.caps` without any manifest. */
export const STANDARD_CAPABILITIES: ReadonlySet<string> = new Set([
  ...HANDLED_CAPABILITIES,
  ...HOST_CAPABILITIES,
]);

/** Whether only a host provider answers `cap`: a custom capability, or a standard one of its kind. */
export function onlyHostAnswers(cap: string): boolean {
  return !HANDLED_CAPABILITIES.has(cap);
}

/** What the runtime answers with what only a page has, as no provider of a server's would. */
const PAGE_CAPABILITIES: ReadonlySet<string> = new Set([
  "nav.push",
  "nav.replace",
  "nav.back",
  "clipboard.write",
  "file.save",
  "notification.show",
  "log.write",
  "geo.read",
  "socket.send",
]);

/** Whether an effect on `cap` has its results in a page alone, and none during a server render. */
export function onlyPageAnswers(cap: string): boolean {
  return PAGE_CAPABILITIES.has(cap);
}

/** Whether a server render leaves `cap` to the page unless it has a provider: a request is all it makes. */
export function leftToThePage(cap: string): boolean {
  return !sendsHttpRequest(cap) && cap !== "http.cancel";
}

const STREAMED_CAPABILITIES: ReadonlySet<string> = new Set(["socket.connect", "storage.watch"]);

/**
 * How often `cap` answers an emit: with `"items"` until one result ends them, or `"once"`; and
 * `undefined` where the effect's `out=` says which, as a response is read whole or as it arrives,
 * and a host's provider does either.
 */
export function answersIn(cap: string): "items" | "once" | undefined {
  if (STREAMED_CAPABILITIES.has(cap)) return "items";
  return sendsHttpRequest(cap) || onlyHostAnswers(cap) ? undefined : "once";
}

const text = primType("Text");
const textMap = appType("Map", text, text);
const navigation: TypeExpr = recordType({
  path: text,
  params: textMap,
  query: KEYED_TEXTS,
  external: primType("Bool"),
});

const TEXT_FAILURE_CAPABILITIES: ReadonlySet<string> = new Set([
  "storage.read",
  "storage.write",
  "storage.watch",
  "session.read",
  "session.write",
  "indexed.read",
  "indexed.write",
  "indexed.delete",
]);

/** Whether an effect on `cap` fails with the `Text` its `out=` declares. */
export function failsWithText(cap: string): boolean {
  return TEXT_FAILURE_CAPABILITIES.has(cap);
}

/** What a failure with only a reason to give is: `{message: Text}`. */
export const MESSAGE_FAILURE: TypeExpr = recordType({ message: text });

const SOCKET_ERROR = refType("SocketError");

const MESSAGE_FAILURES: ReadonlyMap<string, TypeExpr> = new Map([
  ["nav.push", MESSAGE_FAILURE],
  ["nav.replace", MESSAGE_FAILURE],
  ["clipboard.write", MESSAGE_FAILURE],
  ["geo.read", MESSAGE_FAILURE],
  ["socket.connect", SOCKET_ERROR],
  ["socket.send", SOCKET_ERROR],
]);

/** What the built-in handler of `cap` fails with where that is a record with a `message`, but for HTTP's. */
export function messageFailure(cap: string): TypeExpr | undefined {
  return MESSAGE_FAILURES.get(cap);
}

/** Whether an effect on `cap` fails with a `SocketError`, whoever answers it. */
export const failsWithSocketError = (cap: string): boolean => messageFailure(cap) === SOCKET_ERROR;

const HTTP_REQUEST_CAPABILITIES: ReadonlySet<string> = new Set([
  "http.get",
  "http.post",
  "http.put",
  "http.patch",
  "http.delete",
]);

/** Whether an effect on `cap` sends an HTTP request, which fails with an `HttpError`. */
export function sendsHttpRequest(cap: string): boolean {
  return HTTP_REQUEST_CAPABILITIES.has(cap);
}

const HTTP_ERROR = refType("HttpError");

// A program may declare the error's type itself, and say of the error only what it reads.
const HTTP_ERROR_WITHOUT_HEADERS = recordType({
  status: refType("HttpStatus"),
  message: text,
  body: appType("Option", text),
});

/**
 * Whether an effect whose `out=` is `out` fails with an `HttpError`, the only failures the reducer
 * `app.http` names for a status takes: through any alias, `out` declares an error type assignable to
 * `HttpError`, or to one that says nothing of its `headers`.
 */
export function failsWithHttpError(out: TypeExpr | null, env: TypeEnv): boolean {
  const failure = declaredAnswer(out, env)?.fails;
  return (
    failure !== undefined &&
    (assignable(failure, HTTP_ERROR, env) || assignable(failure, HTTP_ERROR_WITHOUT_HEADERS, env))
  );
}

/** A field of a request, and what the checker holds the value a literal writes for it to. */
export type RequestField = {
  readonly name: string;
  /** The type its value must have; with none, the handler reads the value as it finds it. */
  readonly type?: TypeExpr;
  /** The handler does nothing the effect is there for without it. */
  readonly needed?: true;
  /** The calls building a value of `type` that the handler still fails on here, and why. */
  readonly refused?: {
    readonly calls: readonly string[];
    readonly takes: string;
    readonly why: string;
  };
};

const field = (name: string, type?: TypeExpr): RequestField => ({ name, ...(type && { type }) });
const needed = (name: string, type?: TypeExpr): RequestField => ({
  ...field(name, type),
  needed: true,
});

// The handler decodes the answer by `decode`, so a value no decoder built names no decoding.
const DECODE: RequestField = { name: "decode", type: refType("Decoder") };

const WITH_RESPONSE = "Decoder.Response";
const AS_EVENT = "Decoder.Event";

const STORED_DECODE: RequestField = {
  ...DECODE,
  refused: {
    calls: [WITH_RESPONSE, AS_EVENT],
    takes: "Decoder.Json(T), Decoder.Text, Decoder.Bytes or Decoder.None",
    why: "what is stored has no status and no headers, and is no event",
  },
};

const RESPONSE_DECODE: RequestField = {
  ...DECODE,
  refused: {
    calls: [AS_EVENT],
    takes: "Decoder.Json(T), Decoder.Text, Decoder.Bytes, Decoder.None or Decoder.Response(…)",
    why: "events are read one by one, by an effect that declares out=Stream(ServerEvent(T), HttpError)",
  },
};

const STREAM_DECODE: RequestField = {
  ...DECODE,
  refused: {
    calls: [WITH_RESPONSE, "Decoder.None"],
    takes: "Decoder.Json(T), Decoder.Text, Decoder.Bytes or Decoder.Event(…)",
    why: "it reads one item of the stream, which is a part of the body",
  },
};

const MESSAGE_DECODE: RequestField = {
  ...DECODE,
  refused: {
    calls: [WITH_RESPONSE, AS_EVENT, "Decoder.None"],
    takes: "Decoder.Json(T), Decoder.Text or Decoder.Bytes",
    why: "it reads one message, which has no status, no headers and no name",
  },
};

// IndexedDB holds structured values, not text, so a read by key has nothing these two read.
const RECORD_DECODE: RequestField = {
  ...DECODE,
  refused: {
    calls: ["Decoder.Text", "Decoder.Bytes", WITH_RESPONSE, AS_EVENT],
    takes: "Decoder.Json(T) or Decoder.None",
    why: "an indexed.read by key reads a stored record, which has no text to read",
  },
};

const NO_POS: Pos = { line: 0, col: 0 };

// Nothing declares the type of an index's keys, so a range over keys of any type is one: `?` is
// a key type that no type a program names can be mistaken for.
const RANGE: RequestField = {
  name: "range",
  type: appType("Option", appType("IndexRange", unknownType(NO_POS))),
};

// The type `app.http.headers` has: the handler merges the two, name by name.
const HEADERS = field("headers", textMap);

const HTTP_URL = needed("url", text);
const PARAMS = field("params", textMap);
const QUERY = field("query", KEYED_TEXTS);
const HTTP_READ = [HTTP_URL, PARAMS, HEADERS, QUERY, RESPONSE_DECODE];
const HTTP_SEND = [HTTP_URL, PARAMS, HEADERS, QUERY, field("body"), RESPONSE_DECODE];

// A message has no form and no parts, and an empty one says nothing.
const SOCKET_MESSAGE = unionType({
  Json: [unknownType(NO_POS)],
  Text: [text],
  Bytes: [primType("Bytes")],
});
const PROTOCOLS = field("protocols", appType("List", text));
const SOCKET_OPEN = [HTTP_URL, PARAMS, QUERY, PROTOCOLS, MESSAGE_DECODE];
const SOCKET_SEND = [HTTP_URL, PARAMS, QUERY, needed("body", SOCKET_MESSAGE)];

const KEY = needed("key", text);
const STORE = needed("store", text);
// IndexedDB takes numbers and texts as keys, and `check` does not know which a store holds.
const RECORD_KEY = needed("key");

/** What the built-in `storage.read` / `session.read` handler reads, which codegen hands it. */
export const STORAGE_READ_FIELDS: readonly RequestField[] = [KEY, STORED_DECODE];

const STORAGE_WRITE = [field("key"), field("value")];

const DURATION = refType("Duration");
const BOOL = primType("Bool");

const MOVE = [needed("path", text), PARAMS, QUERY, field("external", BOOL)];
const TOAST = [
  needed("kind", text),
  needed("text", text),
  field("duration", appType("Option", DURATION)),
];
const SAVED_FILE = [needed("name", text), field("type", text), needed("text", text)];
const POSITION = [
  field("high-accuracy", BOOL),
  field("timeout", DURATION),
  field("max-age", DURATION),
];

/**
 * A request whose fields depend on whether it names `key`: the built-in `indexed.read` handler
 * reads one record by key when it does, and runs a query when it does not.
 */
type ByKey = { withKey: readonly RequestField[]; withoutKey: readonly RequestField[] };

/**
 * The fields each capability's built-in handler reads, as the spec publishes them. A field outside
 * them is one the built-in handler never reads; a host provider registered for the capability is
 * handed the same request and held to the same fields, and one that reads others belongs on a
 * custom capability. A capability not listed has no request schema: a custom one, a standard one
 * only a host provider answers, one whose handler takes any request (`log.write`) or reads none
 * (`nav.back`), one whose request is no record ({@link requestValue}), and `http.cancel`, which
 * takes no `map-request` at all.
 * A field's rule is its row's, since one name can be held to different values under two capabilities.
 */
const REQUEST_FIELDS: ReadonlyMap<string, readonly RequestField[] | ByKey> = new Map<
  string,
  readonly RequestField[] | ByKey
>([
  ["http.get", HTTP_READ],
  ["http.post", HTTP_SEND],
  ["http.put", HTTP_SEND],
  ["http.patch", HTTP_SEND],
  ["http.delete", HTTP_SEND],
  ["storage.read", STORAGE_READ_FIELDS],
  ["storage.write", STORAGE_WRITE],
  ["storage.watch", STORAGE_READ_FIELDS],
  ["session.read", STORAGE_READ_FIELDS],
  ["session.write", STORAGE_WRITE],
  [
    "indexed.read",
    {
      withKey: [STORE, RECORD_KEY, RECORD_DECODE],
      withoutKey: [STORE, field("index", appType("Option", text)), RANGE],
    },
  ],
  ["indexed.write", [STORE, RECORD_KEY, needed("value")]],
  ["indexed.delete", [STORE, RECORD_KEY]],
  ["nav.push", MOVE],
  ["nav.replace", MOVE],
  ["notification.show", TOAST],
  ["geo.read", POSITION],
  ["file.save", SAVED_FILE],
  ["socket.connect", SOCKET_OPEN],
  ["socket.send", SOCKET_SEND],
]);

/** The type of a request on `cap` that is one value rather than a record of fields. */
export function requestValue(cap: string): TypeExpr | undefined {
  return cap === "clipboard.write" ? text : undefined;
}

/** The request a literal names, as a message calls it, and the fields it may have. */
export type RequestSchema = { request: string; fields: readonly RequestField[] };

/**
 * The schema of a request on `cap` whose literal names `names`, by an effect that answers with
 * items where `streams`; `undefined` when `cap` has none.
 */
export function requestSchema(
  cap: string,
  names: readonly string[],
  streams = false,
): RequestSchema | undefined {
  const row = REQUEST_FIELDS.get(cap);
  if (row === undefined) return undefined;
  if (!("withKey" in row)) {
    const ofStream = (f: RequestField) => (f === RESPONSE_DECODE ? STREAM_DECODE : f);
    return { request: `${cap} request`, fields: streams ? row.map(ofStream) : row };
  }
  return names.includes("key")
    ? { request: `${cap} request with a key`, fields: row.withKey }
    : { request: `${cap} request with no key`, fields: row.withoutKey };
}

/** The type of a request that has every field of `schema`. */
export function requestType({ fields }: RequestSchema): TypeExpr {
  return recordType(
    Object.fromEntries(fields.map(({ name, type = unknownType(NO_POS) }) => [name, type])),
  );
}

/** An effect declared `in=Unit`, through any alias or nominal over it, is emitted with no argument. */
export function declaresNoInput(inType: TypeExpr | null, env: TypeEnv): boolean {
  const u = unaliasType(inType, env);
  return u?.kind === "TypePrim" && u.name === "Unit";
}

export const REDUCER_REF: TypeExpr = refType("ReducerRef");

/** A standard effect: the capability it is gated on, the input it takes and what it answers. */
export type BuiltinEffect = {
  /** `null` for the one that needs none. */
  readonly cap: string | null;
  readonly inType: TypeExpr;
  readonly okType: TypeExpr;
  readonly errType: TypeExpr;
  /** What each field a call may leave out holds then, as the JavaScript a build writes. */
  readonly defaults: Readonly<Record<string, string>>;
};

const NAVIGATION_DEFAULTS = { params: "{}", query: "{}", external: "false" };
const unit = primType("Unit");
const result = { okType: unit, errType: MESSAGE_FAILURE };

// Keyed by the runtime's `BuiltinEffectName`, so a name added to one and not the other is a type
// error.
const BUILTIN_EFFECT_TABLE: { readonly [N in BuiltinEffectName]: BuiltinEffect } = {
  navigate: { cap: "nav.push", inType: navigation, ...result, defaults: NAVIGATION_DEFAULTS },
  "navigate-replace": {
    cap: "nav.replace",
    inType: navigation,
    ...result,
    defaults: NAVIGATION_DEFAULTS,
  },
  "navigate-back": { cap: "nav.back", inType: unit, ...result, defaults: {} },
  "scroll-to": {
    cap: null,
    inType: recordType({ x: primType("Int"), y: primType("Int") }),
    ...result,
    defaults: {},
  },
  toast: {
    cap: "notification.show",
    inType: recordType({
      kind: text,
      text,
      duration: appType("Option", refType("Duration")),
      dismiss: text,
    }),
    ...result,
    defaults: { duration: "_s.None", dismiss: '"Dismiss"' },
  },
  confirm: {
    cap: "notification.show",
    inType: recordType({
      title: text,
      message: text,
      yes: text,
      no: text,
      value: unknownType(NO_POS),
      onYes: REDUCER_REF,
      onNo: REDUCER_REF,
    }),
    ...result,
    defaults: { message: '""', yes: '"Yes"', no: '"No"', value: "null" },
  },
  log: {
    cap: "log.write",
    inType: recordType({ level: text, message: text, data: textMap }),
    ...result,
    defaults: {},
  },
};

export const BUILTIN_EFFECTS: ReadonlyMap<string, BuiltinEffect> = new Map(
  Object.entries(BUILTIN_EFFECT_TABLE),
);

/** Whether `field` of the argument `effect` takes names a reducer, so a bare name there is no value. */
export function fieldNamesReducer(effect: string, field: string): boolean {
  const inType = BUILTIN_EFFECTS.get(effect)?.inType;
  return (
    inType?.kind === "TypeRecord" &&
    inType.fields.some((f) => f.name === field && f.type === REDUCER_REF)
  );
}

/** Each standard effect's capability, read off `BUILTIN_EFFECTS`. */
export const BUILTIN_EFFECT_CAPS: ReadonlyMap<string, string | null> = new Map(
  [...BUILTIN_EFFECTS].map(([name, e]) => [name, e.cap]),
);

export type CapabilityManifest = { capabilities: string[] };

/** The capabilities registered for a `.kumiki` file, and where they were looked for. */
export type CapabilityLookup = {
  /** The directories consulted, nearest first. */
  searched: string[];
} & (
  | {
      manifestPath: string;
      capabilities: string[];
      /** The manifest is above the source, and no `package.json` is beside it or above it. */
      outsideProject: boolean;
    }
  | { manifestPath: null; capabilities: [] }
);

/**
 * The capabilities `app.caps` accepts beside the standard ones. A lookup also lets a diagnostic
 * about one name the manifest it came from; a list is for a program that has no file.
 */
export type RegisteredCapabilities = readonly string[] | CapabilityLookup;

export type ManifestResult =
  | { ok: true; manifest: CapabilityManifest }
  | { ok: false; error: string };

/** The names `registered` lists, wherever they were looked for. */
export function registeredNames(registered: RegisteredCapabilities): ReadonlySet<string> {
  return new Set("searched" in registered ? registered.capabilities : registered);
}

/**
 * Whether nothing is known to answer an effect on `cap`: a standard capability only a host
 * provider does, which `registered` does not list as one the host has. `app.analytics` answers
 * `analytics.send`.
 */
export function lacksProvider(
  cap: string,
  app: Pick<AppDef, "analytics"> | undefined,
  registered: RegisteredCapabilities,
): boolean {
  if (!HOST_CAPABILITIES.has(cap) || registeredNames(registered).has(cap)) return false;
  return cap !== "analytics.send" || app?.analytics === undefined;
}

/** A capability name must look like `group.action` (lowercase, dot-separated). */
const CAP_NAME = /^[a-z][a-z0-9]*\.[a-z][a-z0-9-]*$/;

export function parseCapabilityManifest(raw: unknown): ManifestResult {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "manifest must be a JSON object" };
  }
  const caps = (raw as Record<string, unknown>).capabilities;
  if (!Array.isArray(caps)) {
    return { ok: false, error: '"capabilities" must be an array' };
  }
  const names: string[] = [];
  for (let i = 0; i < caps.length; i++) {
    const entry = caps[i];
    const name = typeof entry === "string" ? entry : pickName(entry);
    if (typeof name !== "string" || name.length === 0) {
      return {
        ok: false,
        error: `capabilities[${i}] must be a string or an object with a non-empty "name"`,
      };
    }
    if (!CAP_NAME.test(name)) {
      return {
        ok: false,
        error: `capability "${name}" must look like "group.action" (lowercase, dot-separated)`,
      };
    }
    if (!onlyHostAnswers(name)) {
      return {
        ok: false,
        error: `capability "${name}" is a standard capability the runtime implements — remove it from the manifest`,
      };
    }
    names.push(name);
  }
  return { ok: true, manifest: { capabilities: names } };
}

function pickName(entry: unknown): unknown {
  if (typeof entry === "object" && entry !== null) {
    return (entry as Record<string, unknown>).name;
  }
  return undefined;
}

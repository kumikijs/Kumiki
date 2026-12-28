import { VARIANT_TAG_FIELD } from "@kumikijs/runtime/variant-tag";
import type { TypeEnv } from "../assignable.ts";
import type { SentAs, TypeExpr } from "../ast.ts";
import {
  bareKeys,
  type JsonShape,
  jsonShape,
  optionPayload,
  tagKeyOf,
  type UnionType,
} from "../json-shape.ts";
import { expandNamed, GENERIC_SELF_NESTING_LIMIT, typeKey } from "../refinement-positions.ts";
import { literalKey, member } from "./decoders.ts";

/** What a module's requests are written as JSON with, and the declarations it needs. */
export type Encoders = {
  readonly decls: string[];
  /**
   * The request or the body `js` with its body as JSON writes a value of its type: an `Option` as
   * `null` or what its `Some` holds, a variant that carries nothing as its name, and one of a union
   * whose definition names a tag key as its record with the name under that key. `js` itself where
   * the program holds a value of that type in the form JSON writes.
   */
  sentJs(js: string, sent: SentAs): string;
};

const NOTHING_NESTED: readonly string[] = [];

/** The containers whose first argument is the type of the keys they are stored under. */
const KEYED: ReadonlySet<string> = new Set(["Map", "Set"]);

/** The types of what a value of `shape` holds, a stored key's aside. */
function partsOf(shape: TypeExpr): readonly TypeExpr[] {
  switch (shape.kind) {
    case "TypeRecord":
      return shape.fields.map((f) => f.type);
    case "TypeUnion":
      return shape.variants.flatMap((v) => v.payloads);
    case "TypeApp":
      return KEYED.has(shape.name) ? shape.args.slice(1) : shape.args;
    default:
      return [];
  }
}

export function encoders(env: TypeEnv): Encoders {
  const decls: string[] = [];
  let next = 0;
  let some: string | undefined;
  let anything: string | undefined;
  let body: string | undefined;
  let request: string | undefined;

  const declare = (fn: string): string => {
    const name = `_je${next++}`;
    decls.push(`const ${name} = ${fn};`);
    return name;
  };

  // Where what `Some` holds is itself written as an `Option` is, only the tag tells the two apart.
  const someOf = (): string =>
    (some ??= declare(
      `(x) => x === null || x?.${VARIANT_TAG_FIELD} === "Some" || x?.${VARIANT_TAG_FIELD} === "None" ? { ${VARIANT_TAG_FIELD}: "Some", _0: x } : x`,
    ));

  // A value of a type the checker does not know is written by what it holds, which tells all but
  // the key a union's definition names for its tag.
  const anyOf = (): string => {
    if (anything) return anything;
    anything = `_je${next++}`;
    decls.push(
      `const ${anything} = (v) => { if (Array.isArray(v)) return v.map((x) => ${anything}(x)); if (Object.prototype.toString.call(v) !== "[object Object]") return v; const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ${anything}(x)])); const tag = v.${VARIANT_TAG_FIELD}; if (tag === "None") return null; if (tag === "Some") return ${someOf()}(o._0); return typeof tag === "string" && Object.keys(v).length === 1 ? tag : o; };`,
    );
    return anything;
  };

  /** Whether JSON writes some value `t` holds in another form than the program does. */
  const isRewritten = (t: TypeExpr): boolean => {
    const seen = new Set<string>();
    const todo: { t: TypeExpr; generics: readonly string[] }[] = [{ t, generics: NOTHING_NESTED }];
    for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
      const key = typeKey(at.t);
      if (seen.has(key)) continue;
      seen.add(key);
      const inner = nestedIn(at.t, at.generics);
      if (inner === undefined) continue;
      const json = jsonShape(at.t, env);
      if (isWrittenOwnWay(json)) return true;
      for (const part of partsOf(json.shape)) todo.push({ t: part, generics: inner });
    }
    return false;
  };

  /** Whether JSON writes a value of the shape in another form, whatever its parts hold. */
  const isWrittenOwnWay = (json: JsonShape): boolean => {
    const { shape, tagKey } = json;
    if (shape.kind === "TypeRef" || optionPayload(json)) return true;
    if (shape.kind === "TypeUnion") {
      return tagKey !== undefined || shape.variants.some((v) => v.payloads.length === 0);
    }
    const key = shape.kind === "TypeApp" && KEYED.has(shape.name) ? shape.args[0] : undefined;
    return key !== undefined && bareKeys(key, env).length > 0;
  };

  /** The generics `t` stands inside once it is entered, or `undefined` past the limit on one. */
  const nestedIn = (t: TypeExpr, generics: readonly string[]): readonly string[] | undefined => {
    if (t.kind !== "TypeApp" || !env.types.has(t.name)) return generics;
    const inner = [...generics, t.name];
    return inner.filter((n) => n === t.name).length > GENERIC_SELF_NESTING_LIMIT
      ? undefined
      : inner;
  };

  const helpers = new Map<string, string | undefined>();

  /** A helper writing a value of type `t`, or `undefined` when JSON writes it as it is held. */
  const encoderOf = (t: TypeExpr, generics: readonly string[]): string | undefined => {
    const key = typeKey(t);
    if (helpers.has(key)) return helpers.get(key);
    const inner = nestedIn(t, generics);
    if (inner === undefined) return undefined;
    if (!isRewritten(t)) {
      helpers.set(key, undefined);
      return undefined;
    }
    // Named before its body is lowered, so a type that contains itself calls this helper.
    const body = expandNamed(t, env);
    const name = `_je${next++}`;
    helpers.set(key, name);
    const written = body
      ? expressionOf(body, inner, tagKeyOf(t, env))
      : expressionOf(t, inner, undefined);
    decls.push(`const ${name} = (v) => ${written};`);
    return name;
  };

  /** `held` as JSON writes a value of type `t`. */
  const write = (t: TypeExpr | undefined, held: string, generics: readonly string[]): string => {
    const encoder = t && encoderOf(t, generics);
    return encoder ? `${encoder}(${held})` : held;
  };

  /** The expression writing a value `v` of a type JSON writes in another form than it is held in. */
  const expressionOf = (
    t: TypeExpr,
    generics: readonly string[],
    tagKey: string | undefined,
  ): string => {
    const payload = optionPayload({ shape: t, tagKey });
    if (payload) {
      const held = `${someOf()}(${write(payload, "v._0", generics)})`;
      return `v?.${VARIANT_TAG_FIELD} === "None" ? null : v?.${VARIANT_TAG_FIELD} === "Some" ? ${held} : v`;
    }
    switch (t.kind) {
      case "TypeRef":
        return expandNamed(t, env) ? write(t, "v", generics) : `${anyOf()}(v)`;
      case "TypeNominal":
      case "TypeRefinement":
        return write(t.inner, "v", generics);
      case "TypeRecord": {
        const fields = t.fields.flatMap((f) => {
          const held = member("v", f.name);
          const written = write(f.type, held, generics);
          return written === held ? [] : [`${literalKey(f.name)}: ${written}`];
        });
        return `v && typeof v === "object" ? { ...v, ${fields.join(", ")} } : v`;
      }
      case "TypeUnion":
        return unionOf(t, generics, tagKey);
      case "TypeApp":
        return expandNamed(t, env) ? write(t, "v", generics) : containerOf(t, generics);
      default:
        return "v";
    }
  };

  const unionOf = (
    t: UnionType,
    generics: readonly string[],
    tagKey: string | undefined,
  ): string => {
    const cases = t.variants.flatMap(({ name, payloads }) => {
      const tag = JSON.stringify(name);
      const on = `v?.${VARIANT_TAG_FIELD} === ${tag}`;
      if (tagKey !== undefined) {
        const fields = payloads[0] ? `, ...${write(payloads[0], "v._0", generics)}` : "";
        return [`${on} ? { ${literalKey(tagKey)}: ${tag}${fields} }`];
      }
      if (payloads.length === 0) return [`${on} ? ${tag}`];
      const written = payloads.flatMap((p, i) => {
        const payload = write(p, `v._${i}`, generics);
        return payload === `v._${i}` ? [] : [`_${i}: ${payload}`];
      });
      return written.length > 0 ? [`${on} ? { ...v, ${written.join(", ")} }`] : [];
    });
    return [...cases, "v"].join(" : ");
  };

  const containerOf = (t: TypeExpr & { kind: "TypeApp" }, generics: readonly string[]): string => {
    const [a0, a1] = t.args;
    switch (t.name) {
      case "List":
        return `Array.isArray(v) ? v.map((x) => ${write(a0, "x", generics)}) : v`;
      case "Tuple":
        return `Array.isArray(v) ? [${t.args.map((a, i) => write(a, `v[${i}]`, generics)).join(", ")}] : v`;
      case "Result": {
        const [ok, err] = [a0, a1].map((a) => write(a, "v._0", generics));
        return `v && typeof v === "object" ? { ...v, _0: v.${VARIANT_TAG_FIELD} === "Ok" ? ${ok} : ${err} } : v`;
      }
      case "Map":
      case "Set": {
        const names = a0 ? bareKeys(a0, env) : [];
        const named = JSON.stringify(
          Object.fromEntries(names.map((n) => [JSON.stringify({ [VARIANT_TAG_FIELD]: n }), n])),
        );
        const key = names.length > 0 ? `${named}[k] ?? k` : "k";
        const value = t.name === "Map" ? write(a1, "x", generics) : "x";
        return `v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [${key}, ${value}])) : v`;
      }
      default:
        return `${anyOf()}(v)`;
    }
  };

  const httpBody = env.types.get("HttpBody")?.body;
  const bodyTags = httpBody?.kind === "TypeUnion" ? httpBody.variants.map((v) => v.name) : [];

  // The handler sends a body by its tag, whatever type declares it, and one that has none of the
  // tags as JSON.
  const bodyWriter = (): string =>
    (body ??= declare(
      `(b, json, bare) => { if (b?.${VARIANT_TAG_FIELD} === "Json") return json ? { ...b, _0: json(b._0) } : b; return !bare || ${JSON.stringify(bodyTags)}.includes(b?.${VARIANT_TAG_FIELD}) ? b : bare(b); }`,
    ));

  /** The expression writing the body `js`, or `undefined` when it is sent as it is held. */
  const bodyJs = (type: TypeExpr | null, js: string): string | undefined => {
    const shape = type && jsonShape(type, env).shape;
    const variants = shape?.kind === "TypeUnion" ? shape.variants : [];
    const payload = variants.find((v) => v.name === "Json")?.payloads[0];
    const known = type !== null && shape?.kind !== "TypeRef";
    const json = known ? payload && encoderOf(payload, NOTHING_NESTED) : anyOf();
    const isHttpBody = variants.length > 0 && variants.every((v) => bodyTags.includes(v.name));
    const bare = !known ? json : isHttpBody ? undefined : encoderOf(type, NOTHING_NESTED);
    return json || bare ? `${bodyWriter()}(${js}, ${json}, ${bare})` : undefined;
  };

  return {
    decls,
    sentJs: (js, { part, type }) => {
      if (part === "body") return bodyJs(type, js) ?? js;
      const written = bodyJs(type, "r.body");
      if (written === undefined) return js;
      request ??= declare(
        `(r, write) => r !== null && typeof r === "object" && Object.hasOwn(r, "body") ? { ...r, body: write(r) } : r`,
      );
      return `${request}(${js}, (r) => ${written})`;
    },
  };
}

import { VARIANT_TAG_FIELD } from "@kumikijs/runtime/variant-tag";
import type { TypeEnv } from "../assignable.ts";
import type { SentAs, TypeExpr } from "../ast.ts";
import {
  bareKeys,
  growthCuts,
  heldTypes,
  isHttpBody,
  type JsonShape,
  jsonShape,
  optionPayload,
  tagKeyOf,
  type UnionType,
  walkShapes,
} from "../json-shape.ts";
import { expandNamed, typeKey } from "../refinement-positions.ts";
import { BUILTIN_UNION_TAGS, HTTP_BODY_TAGS } from "../stdlib-types.ts";
import { unionsByTag } from "../symbols.ts";
import { literalKey, member } from "./decoders.ts";

/** What a module's requests are written as JSON with, and the declarations it needs. */
export type Encoders = {
  readonly decls: string[];
  /**
   * The value, the body or the request `js` with what it sends as JSON writes a value of its type: an `Option` as
   * `null` or what its `Some` holds, a variant that carries nothing as its name, and one of a union
   * whose definition names a tag key as its record with the name under that key. `js` itself where
   * the program holds a value of that type in the form JSON writes.
   */
  sentJs(js: string, sent: SentAs): string;
};

/** The tags of `Option` and `Result`, which a value of a type the checker does not know is one of. */
const BUILTIN_TAGS: ReadonlySet<string> = new Set([...BUILTIN_UNION_TAGS.values()].flat());

/** The stored key that is a variant carrying nothing, other than the `None` of an `Option`. */
const NAMED_KEY = `/^\\{"${VARIANT_TAG_FIELD}":"(?!None")([\\w-]+)"\\}$/`;

/** The containers whose first argument is the type of the keys they are stored under. */
const KEYED: ReadonlySet<string> = new Set(["Map", "Set"]);

/** The types JSON converts in a value of `shape`: a stored key is not one. */
const converted = (shape: TypeExpr): readonly TypeExpr[] =>
  shape.kind === "TypeApp" && KEYED.has(shape.name) ? shape.args.slice(1) : heldTypes(shape);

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

  // Where what `Some` holds is itself written as an `Option` is, or as `null`, as a number that is
  // not finite is, only the tag tells the two apart.
  const someOf = (): string =>
    (some ??= declare(
      `(x) => x === null || (typeof x === "number" && !Number.isFinite(x)) || x?.${VARIANT_TAG_FIELD} === "Some" || x?.${VARIANT_TAG_FIELD} === "None" ? { ${VARIANT_TAG_FIELD}: "Some", _0: x } : x`,
    ));

  /** Each variant's name with the key it goes under, where every union that declares it agrees on one. */
  const agreedKeys = (): string[][] =>
    [...unionsByTag([...env.types.values()])].flatMap(([tag, unions]) => {
      const keys = new Set(unions.filter((u) => !isHttpBody(u)).map((u) => tagKeyOf(u, env)));
      const [key] = keys;
      return keys.size === 1 && key !== undefined && !BUILTIN_TAGS.has(tag) ? [[tag, key]] : [];
    });

  // A value of a type the checker does not know is written by what it holds. That tells all but the
  // key for a variant's name, which only the program's definitions do.
  const anyOf = (): string => {
    if (anything) return anything;
    const agreed = agreedKeys();
    const keys = agreed.length > 0 && declare(`new Map(${JSON.stringify(agreed)})`);
    anything = `_je${next++}`;
    const steps = [
      `if (Array.isArray(v)) return v.map((x) => ${anything}(x));`,
      `if (Object.prototype.toString.call(v) !== "[object Object]") return v;`,
      `const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [${NAMED_KEY}.exec(k)?.[1] ?? k, ${anything}(x)]));`,
      `const tag = v.${VARIANT_TAG_FIELD};`,
      `if (tag === "None") return null;`,
      `if (tag === "Some") return ${someOf()}(o._0);`,
      `if (typeof tag !== "string") return o;`,
      keys && `const key = ${keys}.get(tag);`,
      keys && "if (key !== undefined) return { [key]: tag, ...o._0, [key]: tag };",
      `return Object.keys(v).length === 1 ? tag : o;`,
    ];
    decls.push(`const ${anything} = (v) => { ${steps.filter(Boolean).join(" ")} };`);
    return anything;
  };

  /** Whether JSON writes some value `t` holds in another form than the program does. */
  const isRewritten = (t: TypeExpr): boolean => {
    let found = false;
    walkShapes(t, env, (json) => {
      found ||= isWrittenOwnWay(json);
      return found ? [] : converted(json.shape);
    });
    return found;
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

  const helpers = new Map<string, string | undefined>();

  /** A helper writing a value of type `t`, or `undefined` when JSON writes it as it is held. */
  const encoderOf = (
    t: TypeExpr,
    cuts: ReadonlySet<string> = growthCuts(t, env),
  ): string | undefined => {
    const key = typeKey(t);
    if (helpers.has(key)) return helpers.get(key);
    if (cuts.has(key)) return undefined;
    if (!isRewritten(t)) {
      helpers.set(key, undefined);
      return undefined;
    }
    // Named before its body is lowered, so a type that contains itself calls this helper.
    const body = expandNamed(t, env);
    const name = `_je${next++}`;
    helpers.set(key, name);
    const written = body
      ? expressionOf(body, cuts, tagKeyOf(t, env))
      : expressionOf(t, cuts, undefined);
    decls.push(`const ${name} = (v) => ${written};`);
    return name;
  };

  /** `held` as JSON writes a value of type `t`. */
  const write = (t: TypeExpr | undefined, held: string, cuts: ReadonlySet<string>): string => {
    const encoder = t && encoderOf(t, cuts);
    return encoder ? `${encoder}(${held})` : held;
  };

  /** The expression writing a value `v` of a type JSON writes in another form than it is held in. */
  const expressionOf = (
    t: TypeExpr,
    cuts: ReadonlySet<string>,
    tagKey: string | undefined,
  ): string => {
    const payload = optionPayload({ shape: t, tagKey });
    if (payload) {
      const held = `${someOf()}(${write(payload, "v._0", cuts)})`;
      return `v?.${VARIANT_TAG_FIELD} === "None" ? null : v?.${VARIANT_TAG_FIELD} === "Some" ? ${held} : v`;
    }
    switch (t.kind) {
      case "TypeRef":
        return expandNamed(t, env) ? write(t, "v", cuts) : `${anyOf()}(v)`;
      case "TypeNominal":
      case "TypeRefinement":
        return write(t.inner, "v", cuts);
      case "TypeRecord": {
        const fields = t.fields.flatMap((f) => {
          const held = member("v", f.name);
          const written = write(f.type, held, cuts);
          return written === held ? [] : [`${literalKey(f.name)}: ${written}`];
        });
        return `v && typeof v === "object" ? { ...v, ${fields.join(", ")} } : v`;
      }
      case "TypeUnion":
        return unionOf(t, cuts, tagKey);
      case "TypeApp":
        return expandNamed(t, env) ? write(t, "v", cuts) : containerOf(t, cuts);
      default:
        return "v";
    }
  };

  const unionOf = (t: UnionType, cuts: ReadonlySet<string>, tagKey: string | undefined): string => {
    const cases = t.variants.flatMap(({ name, payloads }) => {
      const tag = JSON.stringify(name);
      const on = `v?.${VARIANT_TAG_FIELD} === ${tag}`;
      if (tagKey !== undefined) {
        const key = `${literalKey(tagKey)}: ${tag}`;
        if (!payloads[0]) return [`${on} ? { ${key} }`];
        // Written again after the fields: a value can hold one its type does not declare. Computed,
        // since a bundler warns of a key written twice.
        const again = `[${JSON.stringify(tagKey)}]: ${tag}`;
        return [`${on} ? { ${key}, ...${write(payloads[0], "v._0", cuts)}, ${again} }`];
      }
      if (payloads.length === 0) return [`${on} ? ${tag}`];
      const written = payloads.flatMap((p, i) => {
        const payload = write(p, `v._${i}`, cuts);
        return payload === `v._${i}` ? [] : [`_${i}: ${payload}`];
      });
      return written.length > 0 ? [`${on} ? { ...v, ${written.join(", ")} }`] : [];
    });
    return [...cases, "v"].join(" : ");
  };

  const containerOf = (t: TypeExpr & { kind: "TypeApp" }, cuts: ReadonlySet<string>): string => {
    const [a0, a1] = t.args;
    switch (t.name) {
      case "List":
        return `Array.isArray(v) ? v.map((x) => ${write(a0, "x", cuts)}) : v`;
      case "Tuple":
        return `Array.isArray(v) ? [${t.args.map((a, i) => write(a, `v[${i}]`, cuts)).join(", ")}] : v`;
      case "Result": {
        const [ok, err] = [a0, a1].map((a) => write(a, "v._0", cuts));
        return `v && typeof v === "object" ? { ...v, _0: v.${VARIANT_TAG_FIELD} === "Ok" ? ${ok} : ${err} } : v`;
      }
      case "Map":
      case "Set": {
        const names = a0 ? bareKeys(a0, env) : [];
        const named = JSON.stringify(
          Object.fromEntries(names.map((n) => [JSON.stringify({ [VARIANT_TAG_FIELD]: n }), n])),
        );
        const key = names.length > 0 ? `${named}[k] ?? k` : "k";
        const value = t.name === "Map" ? write(a1, "x", cuts) : "x";
        return `v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [${key}, ${value}])) : v`;
      }
      default:
        return `${anyOf()}(v)`;
    }
  };

  // The handler sends a body by its tag, whatever type declares it, and one that has none of the
  // tags as JSON. So one whose own tag is gone, as `Some`'s is, is sent as the `Json` of the rest.
  const bodyWriter = (): string =>
    (body ??= declare(
      `(b, json, bare) => { const sent = (x) => ${JSON.stringify([...HTTP_BODY_TAGS])}.includes(x?.${VARIANT_TAG_FIELD}); if (sent(b)) return json && b.${VARIANT_TAG_FIELD} === "Json" ? { ...b, _0: json(b._0) } : b; const x = bare ? bare(b) : b; return sent(x) ? { ${VARIANT_TAG_FIELD}: "Json", _0: x } : x; }`,
    ));

  /** The helper writing a value of type `type`, or `undefined` when it is sent as it is held. */
  const valueWriter = (type: TypeExpr | null): string | undefined =>
    type === null ? anyOf() : encoderOf(type);

  /** The expression writing the body `js`, or `undefined` when it is sent as it is held. */
  const bodyJs = (type: TypeExpr | null, js: string): string | undefined => {
    const shape = type && jsonShape(type, env).shape;
    const variants = shape?.kind === "TypeUnion" ? shape.variants : [];
    const payload = variants.find((v) => v.name === "Json")?.payloads[0];
    const known = type !== null && shape?.kind !== "TypeRef";
    const json = known ? payload && encoderOf(payload) : anyOf();
    const onlyBodies = variants.length > 0 && variants.every((v) => HTTP_BODY_TAGS.has(v.name));
    const bare = !known ? json : onlyBodies ? undefined : encoderOf(type);
    return json || bare ? `${bodyWriter()}(${js}, ${json}, ${bare})` : undefined;
  };

  return {
    decls,
    sentJs: (js, { part, type }) => {
      if (part === "value") {
        const writer = valueWriter(type);
        return writer ? `${writer}(${js})` : js;
      }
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

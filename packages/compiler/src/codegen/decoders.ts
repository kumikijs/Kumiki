import { VARIANT_TAG_FIELD } from "@kumikijs/runtime/variant-tag";
import { type TypeEnv, typeToString, unaliasType } from "../assignable.ts";
import { assertNever, type Expr, type LeftOutField, type TypeExpr } from "../ast.ts";
import {
  bareKeys,
  bareVariants,
  growthCuts,
  jsonShape,
  optionPayload,
  tagKeyOf,
  type UnionType,
} from "../json-shape.ts";
import { keyRepresentation } from "../key-representation.ts";
import { expandNamed, typeKey } from "../refinement-positions.ts";
import { FILE_FIELDS, fieldLeftOut, ONE_OR_MANY, ROUTE_TYPE } from "../stdlib-types.ts";
import { propertyKey } from "./context.ts";
import { leftOutJs } from "./left-out.ts";
import type { NestedRefinements } from "./nested-refinements.ts";

/** The checks a module's `Decoder.Json(T)`s lower to, and the declarations they need. */
export type Decoders = {
  readonly decls: string[];
  /**
   * What `Decoder.Json(t)` hands its capability as `decode`, or `undefined` when `t` names nothing
   * it can check: a function answering `{kind: "ok", value}` with the `t` it read, or
   * `{kind: "err", value}` with the first position that is not one (the shape a refused predicate
   * has, so the handlers report both alike). It leaves the value it is given as it was and builds
   * `value` anew at every position it checks, holding there only what the type declares: a
   * record's fields, a variant's tag and payloads, and the keys the runtime keeps beside a type's
   * fields (a `File`'s `_file`, a `Route`'s `childPattern`). A `Time` given as text is the instant
   * `Time.parse`'s grammar reads in it. An `Option` and a union read both the form the program
   * holds them in and the one `encoders` writes. A `Bytes`, and a position past the limit on a
   * growing generic, which it does not check, are handed on as they came.
   */
  decoderOf(t: TypeExpr): string | undefined;
  /**
   * What reads a `t` as `decoderOf(t)` does, and leaves out the predicates of `t`: a slot, which
   * takes its declared default whatever they say, asks those itself.
   */
  readerOf(t: TypeExpr): string | undefined;
};

const expected = (t: TypeExpr): string => `expected ${typeToString(t)}`;

/**
 * A number an `Int` or a `Time` holds: a whole one that no other is read as, or one that is not
 * finite, which an `Int` computed from a `Float` can be (`(-1.0).sqrt.floor` is `NaN`) and storage
 * keeps.
 */
const whole = (x: string): string =>
  `typeof ${x} === "number" && (Number.isSafeInteger(${x}) || !Number.isFinite(${x}))`;

/**
 * A key taken as the text it is stored as: a `Text` key needs no check, and a key with no
 * representation has none to make.
 */
const KEY_AS_STORED = "const kk = k;";

/**
 * What the runtime keeps in a `route` value beside `Route`'s fields: the sub-route's pattern under a
 * nested route. A route the program stored in a `Set(Route)` keeps it in the stored key too.
 */
const ROUTE_KEPT = ["childPattern"];

/** The primitives a structured key's JSON holds as `null` when they are not finite. */
const NUMERIC_IN_KEY: ReadonlySet<string> = new Set(["Int", "Float", "Time"]);

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** The literal of the variant `name` with the payloads `fields` writes. */
const variantJs = (name: string, fields = ""): string =>
  `{ ${VARIANT_TAG_FIELD}: ${JSON.stringify(name)}${fields} }`;

const NONE_JS = variantJs("None");

/** The variant whose name is the text `v`. */
const VARIANT_OF_V = `{ ${VARIANT_TAG_FIELD}: v }`;

const tagIs = (x: string, name: string): string =>
  `${x}?.${VARIANT_TAG_FIELD} === ${JSON.stringify(name)}`;

const anyOf = (checks: readonly string[]): string => checks.join(" || ");

/** `name` as an object literal's key, written bare when it is an identifier other than `__proto__`. */
export const literalKey = (name: string): string =>
  name !== "__proto__" && IDENTIFIER.test(name) ? name : propertyKey(name);

/** The field `name` of `x`. */
export const member = (x: string, name: string): string =>
  IDENTIFIER.test(name) && name !== "__proto__" ? `${x}.${name}` : `${x}[${JSON.stringify(name)}]`;

/**
 * `defaultJs` lowers the default a type's field declares. Those `ofScripts` also read a `Bytes` from
 * the Base64 text a scenario writes it as, under names of their own, so the app's stay as they are.
 */
export function decoders(
  env: TypeEnv,
  refinements: NestedRefinements,
  defaultJs: (e: Expr) => string,
  ofScripts = false,
): Decoders {
  const names = ofScripts ? "_ds" : "_dj";
  const decls: string[] = [];
  let next = 0;
  let refusal: string | undefined;
  let timeReader: string | undefined;
  let plainObject: string | undefined;
  let entry: string | undefined;
  let answer: string | undefined;

  const declare = (fn: string): string => {
    const name = `${names}${next++}`;
    decls.push(`const ${name} = ${fn};`);
    return name;
  };

  const isTime = (t: TypeExpr): boolean => {
    const base = unaliasType(t, env);
    return base?.kind === "TypePrim" && base.name === "Time";
  };

  // A refusal is a class of its own, so no value a check reads is taken for one. `at` puts the
  // step it was found under before its path, as the walk returns through each position.
  const no = (): string =>
    (refusal ??= declare(
      "class { constructor(kind, path = []) { this.kind = kind; this.args = []; this.path = path; } at(step) { this.path.unshift(step); return this; } }",
    ));

  const fail = (kind: string, path?: string): string =>
    `new ${no()}(${JSON.stringify(kind)}${path ? `, ${path}` : ""})`;

  /** A statement refusing a whole number `x` that stands for its neighbours too, shown as `text`. */
  const unlessPast = (x: string, text: string, path = "[]"): string =>
    `if (Number.isInteger(${x}) && !Number.isSafeInteger(${x})) return new ${no()}(${text} + " is past the integers an Int holds", ${path});`;

  // A record, a Map and a Set are objects JSON or a structured clone makes, never a `Uint8Array`,
  // a `Date` or a JS `Map` that a storage tag or an IndexedDB clone holds. Read off the prototype
  // chain rather than `Object.prototype`, so an object made in another realm is still plain.
  const plain = (): string =>
    (plainObject ??= declare(
      '(v) => { if (v === null || typeof v !== "object") return false; const p = Object.getPrototypeOf(v); return p === null || Object.getPrototypeOf(p) === null; }',
    ));

  // A Map's keys and a Set's members are data, so one named `__proto__` is defined as a key
  // rather than assigned, which would set the object's prototype.
  const put = (): string =>
    (entry ??= declare(
      '(o, k, x) => { if (k === "__proto__") Object.defineProperty(o, k, { value: x, writable: true, enumerable: true, configurable: true }); else o[k] = x; }',
    ));

  /** Whether the program defines what `t` names. */
  const isNamed = (t: TypeExpr): boolean =>
    (t.kind === "TypeRef" || t.kind === "TypeApp") && env.types.has(t.name);

  /** What a record without `field` is read as holding there, or `undefined` when it has to be there. */
  const absentJs = (field: { type: TypeExpr; default?: Expr }): string | undefined => {
    if (field.default) return `(${defaultJs(field.default)})`;
    return optionPayload(jsonShape(field.type, env)) ? NONE_JS : undefined;
  };

  /** A `Time` read from a number, or from text by `Time.parse`'s grammar, refused as `kind`. */
  const time = (): string =>
    (timeReader ??= declare(
      `(x, kind) => { if (${whole("x")}) return x; if (typeof x === "string") { const t = _s.parseTime(x); if (t.${VARIANT_TAG_FIELD} === "Some") return t._0; } return new ${no()}(kind); }`,
    ));

  /** A statement returning the refusal at `v`'s own position when `check` does not hold. */
  const unless = (check: string, label: string): string =>
    `if (!(${check})) return ${fail(label)};`;

  /** A statement returning `v` as it is when `check` holds, and the refusal at it otherwise. */
  const accept = (check: string, label: string): string => `return ${check} ? v : ${fail(label)};`;

  /**
   * The statements binding `local` to what `read` (an expression, or `undefined` when the
   * position goes unchecked) makes of `held`, returning a refusal with its path under `step`.
   */
  const take = (read: string | undefined, held: string, step: string, local: string): string[] =>
    read === undefined
      ? [`const ${local} = ${held};`]
      : [
          `const ${local} = ${read};`,
          `if (${local} instanceof ${no()}) return ${local}.at(${step});`,
        ];

  /**
   * The checks of one reading of a type: of a value as the program holds it, or, `inKey`, of a
   * structured Map key or Set member as `_s.entryKey` stores it, where a number that is not finite
   * is `null`, a `Bytes` is a plain object, and a `Time` is the number it holds.
   */
  const walker = (inKey: boolean) => {
    const helpers = new Map<string, string | undefined>();

    /** An expression reading `held` as a `t`, or `undefined` when it needs no check. */
    const at = (t: TypeExpr, held: string, cuts: ReadonlySet<string>) => {
      if (!inKey && isTime(t)) return `${time()}(${held}, ${JSON.stringify(expected(t))})`;
      const check = valueCheck(t, cuts);
      return check && `${check}(${held})`;
    };

    /**
     * The last of the definitions that `t` goes through to its shape, each another name of the
     * next, or `undefined` where one of them is in `cuts`. Nothing bounds how many there are, so
     * neither this nor the code made of them may nest with them.
     */
    const endOfChain = (t: TypeExpr, cuts: ReadonlySet<string>): TypeExpr | undefined => {
      let end = t;
      for (;;) {
        if (cuts.size > 0 && cuts.has(typeKey(end))) return undefined;
        let next = expandNamed(end, env);
        while (next?.kind === "TypeNominal" || next?.kind === "TypeRefinement") next = next.inner;
        if (!next || !isNamed(next)) return end;
        end = next;
      }
    };

    /** A helper reading a value of type `t`, or `undefined` when `t` is opaque. */
    const valueCheck = (t: TypeExpr, cuts: ReadonlySet<string>): string | undefined => {
      const key = typeKey(t);
      if (helpers.has(key)) return helpers.get(key);
      if (isNamed(t)) {
        const end = endOfChain(t, cuts);
        if (end === undefined) return undefined;
        if (end !== t) {
          const check = valueCheck(end, cuts);
          helpers.set(key, check);
          return check;
        }
      }
      const body = expandNamed(t, env);
      if (body && (t.kind === "TypeRef" || t.kind === "TypeApp")) {
        // Named before its body is lowered, so a type that contains itself calls this helper.
        const name = `${names}${next++}`;
        helpers.set(key, name);
        const steps = shapeOf(body, expected(t), cuts, tagKeyOf(t, env)) ?? [];
        decls.push(`const ${name} = ${fnOf(steps)};`);
        return name;
      }
      const steps = shapeOf(t, expected(t), cuts);
      const name = steps && declare(fnOf(steps));
      helpers.set(key, name);
      return name;
    };

    /**
     * The statements reading a value `v` of shape `t` into what they return, refused as `label`.
     * `tagKey` is the key the definition `t` is the body of names for its union's tag.
     */
    const shapeOf = (
      t: TypeExpr,
      label: string,
      cuts: ReadonlySet<string>,
      tagKey?: string,
    ): string[] | undefined => {
      switch (t.kind) {
        case "TypePrim":
          return primOf(t.name, label, cuts);
        case "TypeRef":
        case "TypeApp": {
          if (isNamed(t)) {
            const check = valueCheck(t, cuts);
            return check ? [`return ${check}(v);`] : undefined;
          }
          return t.kind === "TypeApp" ? containerOf(t, label, cuts) : undefined;
        }
        case "TypeNominal":
        case "TypeRefinement":
          return shapeOf(t.inner, label, cuts);
        case "TypeRecord":
          return recordOf(
            t.fields,
            label,
            cuts,
            t === ROUTE_TYPE ? ROUTE_KEPT : [],
            fieldLeftOut(t),
          );
        case "TypeUnion":
          return unionOf(t, label, cuts, tagKey);
        default:
          assertNever(t);
          return undefined;
      }
    };

    const unionOf = (
      t: UnionType,
      label: string,
      cuts: ReadonlySet<string>,
      tagKey: string | undefined,
    ): string[] => {
      const held = anyOf(t.variants.map((variant) => tagIs("v", variant.name)));
      if (inKey) return variantsOf(t.variants, unless(held, label), cuts);
      const payload = optionPayload({ shape: t, tagKey });
      if (payload) return optionOf(payload, label, cuts);
      const bare = bareVariants(t).map((name) => `v === ${JSON.stringify(name)}`);
      const named = bare.length > 0 ? [`if (${anyOf(bare)}) return ${VARIANT_OF_V};`] : [];
      if (tagKey === undefined) {
        return [...named, ...variantsOf(t.variants, unless(held, label), cuts)];
      }
      const key = JSON.stringify(tagKey);
      const beside = t.variants.map(({ name, payloads: [fields] }) => {
        // The fields stand beside the tag, so where one is refused has no step for the variant.
        const read = fields
          ? `const x0 = ${at(fields, "v", cuts) ?? "v"}; if (x0 instanceof ${no()}) return x0; return ${variantJs(name, ", _0: x0")};`
          : `return ${variantJs(name)};`;
        return `if (${member("v", tagKey)} === ${JSON.stringify(name)}) { ${read} }`;
      });
      return [
        ...named,
        `if (${held}) { ${variantsOf(t.variants, "", cuts).join(" ")} }`,
        unless(`${plain()}(v)`, label),
        `if (!Object.hasOwn(v, ${key})) return ${fail("missing", `[${key}]`)};`,
        ...beside,
        `return ${fail(label, `[${key}]`)};`,
      ];
    };

    /**
     * The statements reading an `Option`: `null`, or the `undefined` of a host's own value, as
     * `None`, the variants as the program holds them, and anything else as what its `Some` holds.
     */
    const optionOf = (
      payload: TypeExpr | undefined,
      label: string,
      cuts: ReadonlySet<string>,
    ): string[] => {
      const some = variantJs("Some", ", _0: x0");
      const read = (held: string) => (payload ? at(payload, held, cuts) : undefined);
      const boxed = take(read("v._0"), "v._0", '{ variant: "Some" }', "x0");
      const bare = read("v");
      return [
        `if (v == null || ${tagIs("v", "None")}) return ${NONE_JS};`,
        `if (${tagIs("v", "Some")}) { ${boxed.join(" ")} return ${some}; }`,
        ...(bare === undefined
          ? ["const x0 = v;"]
          : [
              `const x0 = ${bare};`,
              // What is no `T` at its own root is no `Option` of one either.
              `if (x0 instanceof ${no()}) return x0.path.length > 0 ? x0 : ${fail(label)};`,
            ]),
        `return ${some};`,
      ];
    };

    /**
     * The statements reading a variant of one of `variants`, once `guard` has refused any other
     * tag: its tag and payloads, each payload read as its type, the last variant's taken as the
     * tag that is left.
     */
    const variantsOf = (
      variants: readonly { name: string; payloads: readonly TypeExpr[] }[],
      guard: string,
      cuts: ReadonlySet<string>,
    ): string[] => {
      const read = (variant: (typeof variants)[number]): string[] => {
        const tag = JSON.stringify(variant.name);
        const payloads = variant.payloads.flatMap((p, i) =>
          take(
            at(p, `v._${i}`, cuts),
            `v._${i}`,
            variant.payloads.length === 1
              ? `{ variant: ${tag} }`
              : `{ variant: ${tag}, payload: ${i} }`,
            `x${i}`,
          ),
        );
        const fields = variant.payloads.map((_, i) => `, _${i}: x${i}`).join("");
        return [...payloads, `return ${variantJs(variant.name, fields)};`];
      };
      const last = variants.at(-1);
      return [
        guard,
        ...variants
          .slice(0, -1)
          .map(
            (variant) =>
              `if (v.${VARIANT_TAG_FIELD} === ${JSON.stringify(variant.name)}) { ${read(variant).join(" ")} }`,
          ),
        ...(last ? read(last) : []),
      ];
    };

    /** A record's checks, reading each field it declares and each key `also` names that it holds. */
    const recordOf = (
      fields: readonly { name: string; type: TypeExpr; default?: Expr }[],
      label: string,
      cuts: ReadonlySet<string>,
      also: readonly string[] = [],
      leftOut?: LeftOutField,
    ): string[] => {
      const query = `x${fields.findIndex((f) => f.name === "query")}`;
      const built = `{ ${fields.map((field, i) => `${literalKey(field.name)}: x${i}`).join(", ")} }`;
      const kept = also.map((k) => {
        const name = JSON.stringify(k);
        return `if (Object.hasOwn(v, ${name})) o[${name}] = v[${name}];`;
      });
      return [
        unless(`${plain()}(v)`, label),
        ...fields.flatMap((field, i) => {
          const name = JSON.stringify(field.name);
          const held = member("v", field.name);
          const read = at(field.type, held, cuts);
          const absent = inKey
            ? undefined
            : field.name === leftOut
              ? leftOutJs(leftOut, query)
              : absentJs(field);
          if (absent !== undefined) {
            const orAbsent = `Object.hasOwn(v, ${name}) ? ${read ?? held} : ${absent}`;
            return take(orAbsent, held, name, `x${i}`);
          }
          return [
            `if (!Object.hasOwn(v, ${name})) return ${fail("missing", `[${name}]`)};`,
            ...take(read, held, name, `x${i}`),
          ];
        }),
        ...(kept.length > 0 ? [`const o = ${built};`, ...kept, "return o;"] : [`return ${built};`]),
      ];
    };

    const primOf = (
      name: Extract<TypeExpr, { kind: "TypePrim" }>["name"],
      label: string,
      cuts: ReadonlySet<string>,
    ): string[] => {
      const number = (check: string) =>
        accept(
          inKey && NUMERIC_IN_KEY.has(name) ? `(v === null || (${check}))` : `(${check})`,
          label,
        );
      switch (name) {
        case "Int":
          return [unlessPast("v", "v"), number(whole("v"))];
        case "Time":
          return [number(whole("v"))];
        case "Float":
          return [number('typeof v === "number"')];
        case "Text":
          return [accept('typeof v === "string"', label)];
        case "Bool":
          return [accept('typeof v === "boolean"', label)];
        case "Unit":
          return [accept("v === null", label)];
        case "Bytes": {
          const text =
            'if (typeof v === "string") { const b = _s.bytesFromBase64(v); if (_s.show(b) === v) return b; }';
          return [
            ...(ofScripts && !inKey ? [text] : []),
            accept(inKey ? `${plain()}(v)` : "v instanceof Uint8Array", label),
          ];
        }
        // `_file` is the runtime's handle on the picked file, held beside the fields.
        case "File":
          return recordOf(FILE_FIELDS.fields, label, cuts, ["_file"]);
        // JSON holds no decoder or effect id, and the checker refuses either in the type a
        // `Decoder.Json(T)` reads.
        case "EffectId":
        case "Decoder":
          return [`return ${fail(label)};`];
        default:
          assertNever(name);
          return [];
      }
    };

    const containerOf = (
      t: TypeExpr & { kind: "TypeApp" },
      label: string,
      cuts: ReadonlySet<string>,
    ): string[] | undefined => {
      const [a0, a1] = t.args;
      const sub = (x: TypeExpr | undefined, held: string) => (x ? at(x, held, cuts) : undefined);
      switch (t.name) {
        case "List": {
          const each = sub(a0, "v[i]");
          return [
            unless("Array.isArray(v)", label),
            each === undefined
              ? "return v.slice();"
              : `const o = []; for (let i = 0; i < v.length; i++) { ${take(each, "v[i]", "i", "x").join(" ")} o.push(x); } return o;`,
          ];
        }
        case ONE_OR_MANY: {
          const list: TypeExpr = { ...t, name: "List" };
          return [`return Array.isArray(v) ? ${at(list, "v", cuts)} : ${sub(a0, "v") ?? "v"};`];
        }
        case "Tuple":
          return [
            unless(`Array.isArray(v) && v.length === ${t.args.length}`, label),
            ...t.args.flatMap((x, i) => take(sub(x, `v[${i}]`), `v[${i}]`, String(i), `x${i}`)),
            `return [${t.args.map((_, i) => `x${i}`).join(", ")}];`,
          ];
        case "Option":
          if (!inKey) return optionOf(a0, label, cuts);
          return variantsOf(
            [
              { name: "Some", payloads: a0 ? [a0] : [] },
              { name: "None", payloads: [] },
            ],
            unless(anyOf([tagIs("v", "Some"), tagIs("v", "None")]), label),
            cuts,
          );
        case "Result":
          return variantsOf(
            [
              { name: "Ok", payloads: a0 ? [a0] : [] },
              { name: "Err", payloads: a1 ? [a1] : [] },
            ],
            unless(anyOf([tagIs("v", "Ok"), tagIs("v", "Err")]), label),
            cuts,
          );
        case "Map":
          return keyed(a0, label, (held) => [
            ...keyOf(a0, "{ key: k }", cuts),
            ...take(sub(a1, held), held, "{ entry: kk }", "x"),
            `${put()}(o, k, x);`,
          ]);
        case "Set":
          return keyed(a0, label, (held) => [
            `if (${held} !== true) return ${fail(label)};`,
            ...keyOf(a0, "{ member: k }", cuts),
            `${put()}(o, k, true);`,
          ]);
        default:
          return undefined;
      }
    };

    /**
     * The statements reading an object keyed by `key`s into `o`, each entry by the statements
     * `steps` gives for the expression that holds its value, with its key as it is stored in `k`.
     */
    const keyed = (
      key: TypeExpr | undefined,
      label: string,
      steps: (held: string) => string[],
    ): string[] => {
      const names = key && !inKey ? bareKeys(key, env) : [];
      const [written, stored] =
        names.length === 0
          ? ["k", ""]
          : [
              "w",
              `const k = ${JSON.stringify(names)}.includes(w) ? _s.entryKey({ ${VARIANT_TAG_FIELD}: w }) : w; `,
            ];
      return [
        unless(`${plain()}(v)`, label),
        `const o = {}; for (const ${written} of Object.keys(v)) { ${stored}${steps(`v[${written}]`).join(" ")} } return o;`,
      ];
    };

    return valueCheck;
  };

  const held = walker(false);
  const stored = walker(true);

  /**
   * A Map key or a Set member, stored as the text `_s.entryKey` makes of it: the statements that
   * read `k` into `kk` as `t` reads it back, refusing a key that is no `t` or not stored as one. A
   * structured key is refused when the `t` read from it is stored as other text, as it is when the
   * key holds what `t` does not declare: a key with fewer keys is another key.
   */
  function keyOf(t: TypeExpr | undefined, step: string, cuts: ReadonlySet<string>): string[] {
    if (!t) return [KEY_AS_STORED];
    const refused = `return ${fail(expected(t), `[${step}]`)};`;
    const base = unaliasType(t, env);
    const prim = base?.kind === "TypePrim" ? base.name : undefined;
    const representation = keyRepresentation(t, env);
    if (representation === "number") {
      const holds = prim === "Float" ? "String(kk) === k" : `(${whole("kk")}) && String(kk) === k`;
      const past = prim === "Int" ? [unlessPast("kk", "k", `[${step}]`)] : [];
      return ["const kk = Number(k);", ...past, `if (!(${holds})) ${refused}`];
    }
    if (representation === "bool") {
      return [`if (k !== "true" && k !== "false") ${refused}`, 'const kk = k === "true";'];
    }
    if (prim === "Unit") return [`if (k !== "null") ${refused}`, "const kk = null;"];
    if (representation === "value" || prim === "Bytes" || prim === "File") {
      const check = stored(t, cuts);
      return [
        `let kk; try { kk = JSON.parse(k); } catch { ${refused} }`,
        ...take(check && `${check}(kk)`, "kk", step, "kr"),
        `if (_s.entryKey(kr) !== k) ${refused}`,
      ];
    }
    return [KEY_AS_STORED];
  }

  /**
   * The answer a check gives: the `Time` or shape `read` made of `v`, once the predicates `t`
   * carries hold of it, as `{kind: "ok", value}`, or the first refusal as `{kind: "err", value}`.
   */
  const answered = (): string =>
    (answer ??= declare(
      `(read, predicates, v) => { const x = read ? read(v) : v; if (x instanceof ${no()}) return { kind: "err", value: { kind: x.kind, args: x.args, path: x.path } }; const f = predicates?.(x); return f ? { kind: "err", value: f } : { kind: "ok", value: x }; }`,
    ));

  const memo = new Map<string, string | undefined>();
  const once = (key: string, lower: () => string | undefined): string | undefined => {
    if (!memo.has(key)) memo.set(key, lower());
    return memo.get(key);
  };

  /** What answers the `t` that `v` is, as the first of its `predicates` that fails or as it is. */
  const answering = (t: TypeExpr, predicates: string | undefined): string | undefined => {
    const key = typeKey(t);
    const shape = once(`shape ${key}`, () =>
      // A `Time` that is the whole value is read from text too, as one at any other position is.
      isTime(t)
        ? declare(`(v) => ${time()}(v, ${JSON.stringify(expected(t))})`)
        : held(t, growthCuts(t, env)),
    );
    if (!shape && !predicates) return undefined;
    return once(`${predicates ?? ""} ${key}`, () =>
      declare(`(v) => ${answered()}(${shape ?? "undefined"}, ${predicates ?? "undefined"}, v)`),
    );
  };

  return {
    decls,
    decoderOf: (t) => answering(t, refinements.explainerOf(t)),
    readerOf: (t) => answering(t, undefined),
  };
}

/** A reading of `v` from its statements, which end by returning what they read. */
function fnOf(steps: readonly string[]): string {
  if (steps.length === 0) return "(v) => v";
  const only = steps.length === 1 ? /^return (.*);$/.exec(steps[0] ?? "") : null;
  if (only?.[1] && !only[1].startsWith("{")) return `(v) => ${only[1]}`;
  return `(v) => { ${steps.join(" ")} }`;
}

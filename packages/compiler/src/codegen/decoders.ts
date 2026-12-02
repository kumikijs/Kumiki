import { VARIANT_TAG_FIELD } from "@kumikijs/runtime/variant-tag";
import { type TypeEnv, typeToString, unaliasType } from "../assignable.ts";
import { assertNever, type TypeExpr } from "../ast.ts";
import { keyRepresentation } from "../key-representation.ts";
import { expandNamed, GENERIC_SELF_NESTING_LIMIT, typeKey } from "../refinement-positions.ts";
import { FILE_FIELDS, ROUTE_TYPE } from "../stdlib-types.ts";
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
   * `Time.parse`'s grammar reads in it. A `Bytes`, and a position past the limit on a growing
   * generic, which it does not check, are handed on as they came.
   */
  decoderOf(t: TypeExpr): string | undefined;
};

const expected = (t: TypeExpr): string => `expected ${typeToString(t)}`;

/**
 * A number an `Int` or a `Time` holds: a whole one, or one that is not finite, which an `Int`
 * computed from a `Float` can be (`(-1.0).sqrt.floor` is `NaN`) and storage keeps.
 */
const whole = (x: string): string =>
  `typeof ${x} === "number" && (Number.isInteger(${x}) || !Number.isFinite(${x}))`;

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

/**
 * `name` as an object literal's key. `__proto__` is computed, since written plainly it sets the
 * literal's prototype instead of a field.
 */
const literalKey = (name: string): string =>
  name === "__proto__" ? `["__proto__"]` : IDENTIFIER.test(name) ? name : JSON.stringify(name);

/** The field `name` of `x`. */
const member = (x: string, name: string): string =>
  IDENTIFIER.test(name) && name !== "__proto__" ? `${x}.${name}` : `${x}[${JSON.stringify(name)}]`;

export function decoders(env: TypeEnv, refinements: NestedRefinements): Decoders {
  const decls: string[] = [];
  let next = 0;
  let refusal: string | undefined;
  let timeReader: string | undefined;
  let plainObject: string | undefined;
  let entry: string | undefined;
  let answer: string | undefined;

  const declare = (fn: string): string => {
    const name = `_dj${next++}`;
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
    const at = (t: TypeExpr, held: string, generics: readonly string[]) => {
      if (!inKey && isTime(t)) return `${time()}(${held}, ${JSON.stringify(expected(t))})`;
      const check = valueCheck(t, generics);
      return check && `${check}(${held})`;
    };

    /** A helper reading a value of type `t`, or `undefined` when `t` is opaque. */
    const valueCheck = (t: TypeExpr, generics: readonly string[]): string | undefined => {
      const key = typeKey(t);
      if (helpers.has(key)) return helpers.get(key);
      const body = expandNamed(t, env);
      if (body && (t.kind === "TypeRef" || t.kind === "TypeApp")) {
        const inner = t.kind === "TypeApp" ? [...generics, t.name] : generics;
        // A generic that applies itself to a growing argument is a new type at every level, so
        // past the limit the position goes unchecked.
        if (inner.filter((n) => n === t.name).length > GENERIC_SELF_NESTING_LIMIT) return undefined;
        // Named before its body is lowered, so a type that contains itself calls this helper.
        const name = `_dj${next++}`;
        helpers.set(key, name);
        const steps = shapeOf(body, expected(t), inner) ?? [];
        decls.push(`const ${name} = ${fnOf(steps)};`);
        return name;
      }
      const steps = shapeOf(t, expected(t), generics);
      const name = steps && declare(fnOf(steps));
      helpers.set(key, name);
      return name;
    };

    /** The statements reading a value `v` of shape `t` into what they return, refused as `label`. */
    const shapeOf = (
      t: TypeExpr,
      label: string,
      generics: readonly string[],
    ): string[] | undefined => {
      switch (t.kind) {
        case "TypePrim":
          return primOf(t.name, label, generics);
        case "TypeRef":
        case "TypeApp": {
          if (expandNamed(t, env)) {
            const check = valueCheck(t, generics);
            return check ? [`return ${check}(v);`] : undefined;
          }
          return t.kind === "TypeApp" ? containerOf(t, label, generics) : undefined;
        }
        case "TypeNominal":
        case "TypeRefinement":
          return shapeOf(t.inner, label, generics);
        case "TypeRecord":
          return recordOf(t.fields, label, generics, t === ROUTE_TYPE ? ROUTE_KEPT : []);
        case "TypeUnion": {
          const tags = t.variants.map(
            (variant) => `v?.${VARIANT_TAG_FIELD} === ${JSON.stringify(variant.name)}`,
          );
          return variantsOf(
            t.variants.map((variant) => ({ name: variant.name, payloads: variant.payloads })),
            unless(tags.join(" || "), label),
            generics,
          );
        }
        default:
          assertNever(t);
          return undefined;
      }
    };

    /**
     * The statements reading a variant of one of `variants`, once `guard` has refused any other
     * tag: its tag and payloads, each payload read as its type, the last variant's taken as the
     * tag that is left.
     */
    const variantsOf = (
      variants: readonly { name: string; payloads: readonly TypeExpr[] }[],
      guard: string,
      generics: readonly string[],
    ): string[] => {
      const read = (variant: (typeof variants)[number]): string[] => {
        const tag = JSON.stringify(variant.name);
        const payloads = variant.payloads.flatMap((p, i) =>
          take(
            at(p, `v._${i}`, generics),
            `v._${i}`,
            variant.payloads.length === 1
              ? `{ variant: ${tag} }`
              : `{ variant: ${tag}, payload: ${i} }`,
            `x${i}`,
          ),
        );
        const fields = variant.payloads.map((_, i) => `, _${i}: x${i}`).join("");
        return [...payloads, `return { ${literalKey(VARIANT_TAG_FIELD)}: ${tag}${fields} };`];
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
      fields: readonly { name: string; type: TypeExpr }[],
      label: string,
      generics: readonly string[],
      also: readonly string[] = [],
    ): string[] => {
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
          return [
            `if (!Object.hasOwn(v, ${name})) return ${fail("missing", `[${name}]`)};`,
            ...take(at(field.type, held, generics), held, name, `x${i}`),
          ];
        }),
        ...(kept.length > 0 ? [`const o = ${built};`, ...kept, "return o;"] : [`return ${built};`]),
      ];
    };

    const primOf = (
      name: Extract<TypeExpr, { kind: "TypePrim" }>["name"],
      label: string,
      generics: readonly string[],
    ): string[] => {
      const number = (check: string) =>
        accept(
          inKey && NUMERIC_IN_KEY.has(name) ? `(v === null || (${check}))` : `(${check})`,
          label,
        );
      switch (name) {
        case "Int":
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
        case "Bytes":
          return [accept(inKey ? `${plain()}(v)` : "v instanceof Uint8Array", label)];
        // `_file` is the runtime's handle on the picked file, held beside the fields.
        case "File":
          return recordOf(FILE_FIELDS.fields, label, generics, ["_file"]);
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
      generics: readonly string[],
    ): string[] | undefined => {
      const [a0, a1] = t.args;
      const sub = (x: TypeExpr | undefined, held: string) =>
        x ? at(x, held, generics) : undefined;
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
        case "Tuple":
          return [
            unless(`Array.isArray(v) && v.length === ${t.args.length}`, label),
            ...t.args.flatMap((x, i) => take(sub(x, `v[${i}]`), `v[${i}]`, String(i), `x${i}`)),
            `return [${t.args.map((_, i) => `x${i}`).join(", ")}];`,
          ];
        case "Option":
          return variantsOf(
            [
              { name: "Some", payloads: a0 ? [a0] : [] },
              { name: "None", payloads: [] },
            ],
            unless(
              `v?.${VARIANT_TAG_FIELD} === "Some" || v?.${VARIANT_TAG_FIELD} === "None"`,
              label,
            ),
            generics,
          );
        case "Result":
          return variantsOf(
            [
              { name: "Ok", payloads: a0 ? [a0] : [] },
              { name: "Err", payloads: a1 ? [a1] : [] },
            ],
            unless(`v?.${VARIANT_TAG_FIELD} === "Ok" || v?.${VARIANT_TAG_FIELD} === "Err"`, label),
            generics,
          );
        case "Map": {
          const steps = [
            ...keyOf(a0, "{ key: k }", generics),
            ...take(sub(a1, "v[k]"), "v[k]", "{ entry: kk }", "x"),
            `${put()}(o, k, x);`,
          ];
          return [
            unless(`${plain()}(v)`, label),
            `const o = {}; for (const k of Object.keys(v)) { ${steps.join(" ")} } return o;`,
          ];
        }
        case "Set": {
          const steps = [
            `if (v[k] !== true) return ${fail(label)};`,
            ...keyOf(a0, "{ member: k }", generics),
            `${put()}(o, k, true);`,
          ];
          return [
            unless(`${plain()}(v)`, label),
            `const o = {}; for (const k of Object.keys(v)) { ${steps.join(" ")} } return o;`,
          ];
        }
        default:
          return undefined;
      }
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
  function keyOf(t: TypeExpr | undefined, step: string, generics: readonly string[]): string[] {
    if (!t) return [KEY_AS_STORED];
    const refused = `return ${fail(expected(t), `[${step}]`)};`;
    const base = unaliasType(t, env);
    const prim = base?.kind === "TypePrim" ? base.name : undefined;
    const representation = keyRepresentation(t, env);
    if (representation === "number") {
      const holds = prim === "Float" ? "String(kk) === k" : `(${whole("kk")}) && String(kk) === k`;
      return ["const kk = Number(k);", `if (!(${holds})) ${refused}`];
    }
    if (representation === "bool") {
      return [`if (k !== "true" && k !== "false") ${refused}`, 'const kk = k === "true";'];
    }
    if (prim === "Unit") return [`if (k !== "null") ${refused}`, "const kk = null;"];
    if (representation === "value" || prim === "Bytes" || prim === "File") {
      const check = stored(t, generics);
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

  const lowered = new Map<string, string | undefined>();

  return {
    decls,
    decoderOf: (t) => {
      const key = typeKey(t);
      if (lowered.has(key)) return lowered.get(key);
      // A `Time` that is the whole value is read from text too, as one at any other position is.
      const shape = isTime(t)
        ? declare(`(v) => ${time()}(v, ${JSON.stringify(expected(t))})`)
        : held(t, []);
      const predicates = refinements.explainerOf(t);
      const name =
        shape || predicates
          ? declare(
              `(v) => ${answered()}(${shape ?? "undefined"}, ${predicates ?? "undefined"}, v)`,
            )
          : undefined;
      lowered.set(key, name);
      return name;
    },
  };
}

/** A reading of `v` from its statements, which end by returning what they read. */
function fnOf(steps: readonly string[]): string {
  if (steps.length === 0) return "(v) => v";
  const only = steps.length === 1 ? /^return (.*);$/.exec(steps[0] ?? "") : null;
  if (only?.[1] && !only[1].startsWith("{")) return `(v) => ${only[1]}`;
  return `(v) => { ${steps.join(" ")} }`;
}

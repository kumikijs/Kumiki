import type { TypeEnv } from "../assignable.ts";
import { assertNever, type TypeDef, type TypeExpr } from "../ast.ts";
import { expandNamed, GENERIC_SELF_NESTING_LIMIT, typeKey } from "../refinement-positions.ts";

/**
 * How many type nodes one slot's key may visit. A type that needs more, such as a generic whose
 * recursion branches into ever new applications, gets {@link writtenKey} instead.
 */
export const SLOT_TYPE_KEY_BUDGET = 20_000;

/**
 * A key of the values a slot of type `t` holds. Two slots get the same key only when their types
 * are the same with every type name in them expanded (up to a 106-bit hash): a recursive type is
 * compared by where it recurs, not by its name. A record's field order, a union's variant order,
 * `nominal` and refinements are left out, since none of them changes what a value is, so renaming
 * a type keeps its key. A type too big to compare within {@link SLOT_TYPE_KEY_BUDGET} gets a key of
 * its definitions as written, names included, which never equals a structural key.
 */
export function slotTypeKey(t: TypeExpr, env: TypeEnv): string {
  try {
    return structuralKey(t, env);
  } catch (e) {
    if (e === OVER_BUDGET) return writtenKey(t, env);
    throw e;
  }
}

const OVER_BUDGET = new Error("the slot's type is too big to compare by its structure");

/**
 * A node's key, and the shallowest depth a back-reference in it returns to: `Infinity` when none
 * returns above the node, so its key is the same wherever it sits.
 */
type Shape = { key: string; reach: number };

// The depth goes up by one at each record field, variant payload and built-in type argument, and a
// named type is expanded where it is read. One met again while it is being expanded becomes
// `@<how many levels up it started>`, which says where it recurs without naming it.
function structuralKey(root: TypeExpr, env: TypeEnv): string {
  const open: { at: string; name: string; depth: number }[] = [];
  const closed = new Map<string, string>();
  let visits = 0;
  const walk = (t: TypeExpr, depth: number): Shape => {
    visits += 1;
    if (visits > SLOT_TYPE_KEY_BUDGET) throw OVER_BUDGET;
    switch (t.kind) {
      case "TypePrim":
        return { key: t.name, reach: Infinity };
      case "TypeRef":
      case "TypeApp": {
        const body = expandNamed(t, env);
        if (body === undefined) {
          if (t.kind === "TypeRef" || t.args.length === 0) return { key: t.name, reach: Infinity };
          const args = t.args.map((a) => walk(a, depth + 1));
          return node(`${t.name}(${args.map((a) => a.key).join(",")})`, args);
        }
        const at = typeKey(t);
        const back = open.find((o) => o.at === at);
        if (back) return { key: `@${depth - back.depth}`, reach: back.depth };
        const known = closed.get(at);
        if (known !== undefined) return { key: known, reach: Infinity };
        if (open.filter((o) => o.name === t.name).length >= GENERIC_SELF_NESTING_LIMIT) {
          throw OVER_BUDGET;
        }
        open.push({ at, name: t.name, depth });
        const shape = walk(body, depth);
        open.pop();
        if (shape.reach < depth) return shape;
        closed.set(at, shape.key);
        return { key: shape.key, reach: Infinity };
      }
      case "TypeRecord": {
        const fields = [...t.fields].sort((a, b) => order(a.name, b.name));
        const shapes = fields.map((f) => walk(f.type, depth + 1));
        return node(`{${fields.map((f, i) => `${f.name}:${shapes[i]?.key}`).join(",")}}`, shapes);
      }
      case "TypeUnion": {
        const variants = [...t.variants].sort((a, b) => order(a.name, b.name));
        const shapes: Shape[] = [];
        const written = variants.map((v) => {
          if (v.payloads.length === 0) return v.name;
          const payloads = v.payloads.map((p) => walk(p, depth + 1));
          shapes.push(...payloads);
          return `${v.name}(${payloads.map((p) => p.key).join(",")})`;
        });
        return node(`<${written.join("|")}>`, shapes);
      }
      case "TypeNominal":
      case "TypeRefinement":
        return walk(t.inner, depth);
      default:
        assertNever(t);
        return { key: "", reach: Infinity };
    }
  };
  return walk(root, 0).key;
}

const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function node(written: string, children: readonly Shape[]): Shape {
  return { key: digest(written), reach: Math.min(Infinity, ...children.map((c) => c.reach)) };
}

/**
 * The fallback: a key of `t` and of every type definition it reaches, as written. Different types
 * are written differently, so they never share it; the `~` keeps it from equalling a structural key.
 */
function writtenKey(t: TypeExpr, env: TypeEnv): string {
  const reached = new Map<string, TypeDef>();
  const todo: TypeExpr[] = [t];
  for (let x = todo.pop(); x !== undefined; x = todo.pop()) {
    switch (x.kind) {
      case "TypePrim":
        break;
      case "TypeRef":
      case "TypeApp": {
        const def = env.types.get(x.name);
        if (def && !reached.has(x.name)) {
          reached.set(x.name, def);
          todo.push(def.body);
        }
        if (x.kind === "TypeApp") todo.push(...x.args);
        break;
      }
      case "TypeRecord":
        todo.push(...x.fields.map((f) => f.type));
        break;
      case "TypeUnion":
        for (const v of x.variants) todo.push(...v.payloads);
        break;
      case "TypeNominal":
      case "TypeRefinement":
        todo.push(x.inner);
        break;
      default:
        assertNever(x);
    }
  }
  const defs = [...reached.values()]
    .sort((a, b) => order(a.name, b.name))
    .map((d) => `${d.name}(${d.params.join(",")})=${typeKey(d.body)}`);
  return `~${digest([typeKey(t), ...defs].join(";"))}`;
}

/** A 106-bit hash of `s`, as 22 base-36 digits: two 53-bit cyrb53 hashes with different seeds. */
function digest(s: string): string {
  return `${cyrb53(s, 0).toString(36).padStart(11, "0")}${cyrb53(s, 1).toString(36).padStart(11, "0")}`;
}

function cyrb53(s: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

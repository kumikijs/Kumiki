import type { TileArg, TileDef, TileExpr } from "./ast.ts";
import { isTileExpr, writtenProp } from "./ast.ts";
import { BUILTIN_TILES, tileNamedAt } from "./builtins.ts";
import { boundaryTarget, type GraphEdge, type KeyedByPlace, reachedFrom } from "./def-graph.ts";

type Loop = TileExpr & { kind: "TileFor" };

/** What a tree puts straight into the container it stands in. */
type Placed = {
  /**
   * The `for`s, the outermost ones only: a loop's name leads the key of every node under it, so
   * those of the loops inside it never stand alone.
   */
  readonly loops: readonly Loop[];
  /** The calls that may bring the loops of another tile, which one with a `{key: …}` leads. */
  readonly calls: readonly GraphEdge[];
  /** Whether some of it has a key of its own: what a `for` renders, or a call with a `{key: …}`. */
  readonly keyed: boolean;
};

function placedBy(t: TileExpr): Placed {
  switch (t.kind) {
    case "TileFor":
      return { loops: [t], calls: [], keyed: true };
    case "TileWhen":
      return placedBy(t.body);
    case "TileIf":
      return merged([placedBy(t.consequent), placedBy(t.alternate)]);
    case "TileMatch":
      return merged(t.arms.map((arm) => placedBy(arm.body)));
    case "TileCall": {
      if (writtenProp(t, "key")) return { loops: [], calls: [], keyed: true };
      const calls = BUILTIN_TILES.has(t.name) ? [] : [{ to: t.name, pos: t.pos }];
      return { loops: [], calls, keyed: false };
    }
  }
}

const merged = (parts: readonly Placed[]): Placed => ({
  loops: parts.flatMap((p) => p.loops),
  calls: parts.flatMap((p) => p.calls),
  keyed: parts.some((p) => p.keyed),
});

type TileNamed = (name: string) => TileDef | undefined;

/** What each written child of a container puts in it. */
function placedIn(container: string, args: readonly TileArg[], tileNamed: TileNamed) {
  const placed = new Map<TileArg, Placed>();
  for (const arg of args) {
    if (arg.name !== undefined) continue;
    const child = isTileExpr(arg.value) ? arg.value : tileNamedAt(container, arg, tileNamed)?.call;
    if (child) placed.set(arg, placedBy(child));
  }
  return placed;
}

/** `own` of every tile whose body stands where a call of one does, that one included. */
const reachedInPlace = <T>(tileNamed: TileNamed, own: (placed: Placed) => readonly T[]) =>
  reachedFrom<T>(
    (name) => {
      const def = tileNamed(name);
      if (!def) return [];
      const boundary = boundaryTarget(def);
      return [...placedBy(def.body).calls, ...(boundary ? [boundary] : [])];
    },
    (name) => {
      const def = tileNamed(name);
      return def ? own(placedBy(def.body)) : [];
    },
  );

export type HoldsKeys = (container: string, args: readonly TileArg[]) => boolean;

/**
 * Which children of a container are keyed by their place in it: those that can render a loop
 * another of its children can render too, whose nodes would carry the same keys in both. Codegen
 * wraps each of them, and the check on how deep the inlined tree nests counts that wrapper.
 */
export function keyedByPlace(tileNamed: TileNamed): KeyedByPlace {
  const loopsOfTile = reachedInPlace(tileNamed, (placed) => placed.loops);
  return (container, args) => {
    const childrenOf = new Map<Loop, Set<TileArg>>();
    for (const [arg, { loops, calls }] of placedIn(container, args, tileNamed)) {
      for (const loop of [...loops, ...calls.flatMap((c) => [...loopsOfTile(c.to)])]) {
        childrenOf.set(loop, (childrenOf.get(loop) ?? new Set()).add(arg));
      }
    }
    return new Set([...childrenOf.values()].filter((c) => c.size > 1).flatMap((c) => [...c]));
  };
}

/**
 * Whether a container holds a node with a key of its own. Codegen then says of its other children
 * which written child each is, so that the reconciler can tell every node in it from the rest.
 */
export function holdsKeys(tileNamed: TileNamed): HoldsKeys {
  const keysOfTile = reachedInPlace(tileNamed, (placed) => (placed.keyed ? [true] : []));
  return (container, args) =>
    [...placedIn(container, args, tileNamed).values()].some(
      ({ keyed, calls }) => keyed || calls.some((c) => keysOfTile(c.to).size > 0),
    );
}

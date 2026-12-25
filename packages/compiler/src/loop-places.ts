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
};

function placedBy(t: TileExpr): Placed {
  switch (t.kind) {
    case "TileFor":
      return { loops: [t], calls: [] };
    case "TileWhen":
      return placedBy(t.body);
    case "TileIf":
      return merged([placedBy(t.consequent), placedBy(t.alternate)]);
    case "TileMatch":
      return merged(t.arms.map((arm) => placedBy(arm.body)));
    case "TileCall":
      return BUILTIN_TILES.has(t.name) || writtenProp(t, "key")
        ? merged([])
        : { loops: [], calls: [{ to: t.name, pos: t.pos }] };
  }
}

const merged = (parts: readonly Placed[]): Placed => ({
  loops: parts.flatMap((p) => p.loops),
  calls: parts.flatMap((p) => p.calls),
});

/**
 * Which children of a container are keyed by their place in it: those that can render a loop
 * another of its children can render too, whose nodes would carry the same keys in both. Codegen
 * wraps each of them, and the check on how deep the inlined tree nests counts that wrapper.
 */
export function keyedByPlace(tileNamed: (name: string) => TileDef | undefined): KeyedByPlace {
  const loopsOfTile = reachedFrom<Loop>(
    (name) => {
      const def = tileNamed(name);
      if (!def) return [];
      const boundary = boundaryTarget(def);
      return [...placedBy(def.body).calls, ...(boundary ? [boundary] : [])];
    },
    (name) => {
      const def = tileNamed(name);
      return def ? placedBy(def.body).loops : [];
    },
  );
  return (container, args) => {
    const childrenOf = new Map<Loop, Set<TileArg>>();
    for (const arg of args) {
      if (arg.name !== undefined) continue;
      const child = isTileExpr(arg.value)
        ? arg.value
        : tileNamedAt(container, arg, tileNamed)?.call;
      if (!child) continue;
      const { loops, calls } = placedBy(child);
      for (const loop of [...loops, ...calls.flatMap((c) => [...loopsOfTile(c.to)])]) {
        childrenOf.set(loop, (childrenOf.get(loop) ?? new Set()).add(arg));
      }
    }
    return new Set([...childrenOf.values()].filter((c) => c.size > 1).flatMap((c) => [...c]));
  };
}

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
  readonly traits: ReadonlySet<Trait>;
};

/**
 * `keyed`: some of it has a key of its own, being what a `for` renders or a call with a `{key: …}`.
 * `optional`: some of it is there in one render and not in another. `varying`: one render of it can
 * have more nodes than another. `animated`: some of it has a `transition`.
 */
type Trait = "keyed" | "optional" | "varying" | "animated";

function placedBy(t: TileExpr): Placed {
  switch (t.kind) {
    case "TileFor":
      return { loops: [t], calls: [], traits: new Set(["keyed"]) };
    case "TileNothing":
      return NOTHING;
    case "TileWhen":
      return anyOf([placedBy(t.body), NOTHING]);
    case "TileIf":
      return anyOf([placedBy(t.consequent), placedBy(t.alternate)]);
    case "TileMatch":
      return anyOf(t.arms.map((arm) => placedBy(arm.body)));
    case "TileCall": {
      const keyed = writtenProp(t, "key") !== undefined;
      const traits = new Set<Trait>(keyed ? ["keyed"] : []);
      if (writtenProp(t, "transition")) traits.add("animated");
      const calls = keyed || BUILTIN_TILES.has(t.name) ? [] : [{ to: t.name, pos: t.pos }];
      return { loops: [], calls, traits };
    }
  }
}

const NOTHING: Placed = { loops: [], calls: [], traits: new Set(["varying"]) };

/** What a condition chooses between, one of which is there. */
const anyOf = (parts: readonly Placed[]): Placed => ({
  loops: parts.flatMap((p) => p.loops),
  calls: parts.flatMap((p) => p.calls),
  traits: new Set<Trait>(["optional", ...parts.flatMap((p) => [...p.traits])]),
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

/** The traits of what is placed, those of the tiles it calls included. */
function traitsHeld(tileNamed: TileNamed): (placed: Placed) => ReadonlySet<Trait> {
  const traitsOfTile = reachedInPlace(tileNamed, (placed) => [...placed.traits]);
  return ({ traits, calls }) =>
    new Set([...traits, ...calls.flatMap((c) => [...traitsOfTile(c.to)])]);
}

/**
 * Whether the position of a node in a container does not say which written child it is, or its
 * `transition` needs it said: where the container holds a node with a key of its own, a child beside
 * others that comes and goes, or one that plays a transition as it does. Codegen then says of each
 * child without a key which written child it is, so that the reconciler can tell every node from the
 * rest.
 */
export function holdsKeys(tileNamed: TileNamed): HoldsKeys {
  const traitsOf = traitsHeld(tileNamed);
  return (container, args) => {
    const placed = [...placedIn(container, args, tileNamed).values()];
    const held = new Set(placed.flatMap((p) => [...traitsOf(p)]));
    return (
      held.has("keyed") ||
      (held.has("varying") && placed.length > 1) ||
      (held.has("optional") && held.has("animated"))
    );
  };
}

export type IsAnimated = (call: TileExpr & { kind: "TileCall" }) => boolean;

/** Whether what a call renders in its place has a `transition`, its own or one its tile writes. */
export function isAnimated(tileNamed: TileNamed): IsAnimated {
  const traitsOfTile = reachedInPlace(tileNamed, (placed) => [...placed.traits]);
  return (call) =>
    writtenProp(call, "transition") !== undefined || traitsOfTile(call.name).has("animated");
}

export type PlaysWithoutKey = (row: TileExpr) => boolean;

/** Whether what a `for` renders plays a transition and has no key but the one the loop gives it. */
export function playsWithoutKey(tileNamed: TileNamed): PlaysWithoutKey {
  const traitsOf = traitsHeld(tileNamed);
  return (row) => {
    const held = traitsOf(placedBy(row));
    return held.has("animated") && !held.has("keyed");
  };
}

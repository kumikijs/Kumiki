import {
  type AppDef,
  type Expr,
  type TileDef,
  type TileExpr,
  type UiEventKind,
  writtenProp,
} from "../ast.ts";
import { BUILTIN_TILES } from "../builtins.ts";
import { expansionTargets } from "../def-graph.ts";
import { elFields } from "../el-payload.ts";
import {
  focusReach,
  HANDLER_NAMES,
  HANDLER_PROP_TILES,
  handlerReducerName,
  liftForHandler,
  mayHoldFocus,
  UI_EVENT_TILE_KINDS,
} from "../ui-lifts.ts";
import { fallbackChain, placedTile, rendersBuiltin, type TileKinds } from "./tile-collect.ts";

type Call = TileExpr & { kind: "TileCall" };

/**
 * What calls write for one field of an element's `$el`: each value, with the call it is written in.
 * `always` is whether every way the element renders writes one. A field with no value is an `aria`,
 * which is merged from its parts.
 */
export type ElValues = { readonly values: ReadonlyMap<Expr, Call>; readonly always: boolean };

type Fields = ReadonlyMap<string, ElValues>;

/** An `id` an element is written with: a literal, `null` where it is computed, `undefined` for none. */
type WrittenId = string | null | undefined;

/** What an element's `$el` holds, by the id it is written with. */
type Written = ReadonlyMap<WrittenId, Fields>;

/** A builtin tile the program renders, and what the calls it renders through write on it. */
export type TileElement = { readonly call: Call; readonly written: Written };

/** What an event on `element` hands a reducer comes through `handler`, which its call wires. */
export type WiredElement = { readonly element: TileElement; readonly handler: string };

/** A call that names a reducer in a handler prop, in the body of the tile `by`, at its root or not. */
type HandlerCall = { readonly by: string; readonly root: boolean; readonly call: Call };

/** A tile the body of another places: at its root or not, and what the call that places it writes. */
type Placed = {
  readonly to: string;
  readonly root: boolean;
  /** Whether it is there as the `error-boundary` fallback of the tile called. */
  readonly fallback: boolean;
  readonly written: Written;
};

type Body = {
  readonly elements: readonly (TileElement & { readonly root: boolean })[];
  readonly places: readonly Placed[];
  /** Whether a name in it is no tile, so that what it renders is not known. */
  readonly unresolved: boolean;
};

/** Where the elements an event is subscribed to on a tile render, worked out once per tile. */
export type TileElements = {
  /** The elements a subscription to the event `ev` on the tile reaches, `undefined` where a name in it is no tile. */
  readonly subscribed: (tile: string, ev: UiEventKind) => readonly TileElement[] | undefined;
  /** The ids those elements have, or that one of them is computed or missing. */
  readonly ids: (tile: string, ev: UiEventKind) => TileIds;
  /** The tiles whose own body writes an element with the id. */
  readonly holders: (id: string) => readonly string[];
  /** The elements whose handler prop names the reducer. */
  readonly wired: (reducer: string) => readonly WiredElement[];
  /**
   * Whether a route shows a tile in the outlets the tile renders: it, or a tile that renders it,
   * declares `sub-routes`, so that tile's outlet is the route target's. A tile that renders one
   * declaring `sub-routes` does not fill its outlet, which that tile fills only as the route target.
   */
  readonly outletFilled: (tile: string) => boolean;
};

type TileIds =
  | { readonly known: true; readonly ids: ReadonlySet<string> }
  | { readonly known: false };

const NO_FIELDS: Fields = new Map();
const NOTHING_WRITTEN: Written = new Map([[undefined, NO_FIELDS]]);
const EMPTY_BODY: Body = { elements: [], places: [], unresolved: true };

function writtenBy(call: Call): Written {
  const id = writtenProp(call, "id")?.value;
  const { fields, aria } = elFields(call);
  const out = new Map<string, ElValues>();
  for (const f of fields) out.set(f.name, { values: new Map([[f.value, call]]), always: true });
  if (aria) out.set("aria", { values: new Map(), always: true });
  return new Map([[id === undefined ? undefined : id.kind === "Str" ? id.value : null, out]]);
}

const together = (a: ElValues, b: ElValues): ReadonlyMap<Expr, Call> =>
  new Map([...a.values, ...b.values]);

/** `inner` under a call that writes `outer`, whose props replace its own one at a time. */
function overlaid(outer: Fields, inner: Fields): Fields {
  if (outer.size === 0) return inner;
  const out = new Map(inner);
  for (const [name, over] of outer) {
    const under = inner.get(name);
    out.set(
      name,
      over.always || under === undefined
        ? over
        : { values: together(over, under), always: under.always },
    );
  }
  return out;
}

/** What is written one way or the other. */
function either(a: Fields, b: Fields): Fields {
  const out = new Map<string, ElValues>();
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const one = a.get(name);
    const other = b.get(name);
    if (one && other) {
      out.set(name, { values: together(one, other), always: one.always && other.always });
    } else {
      const only = one ?? other;
      if (only) out.set(name, { values: only.values, always: false });
    }
  }
  return out;
}

function addWritten(into: Map<WrittenId, Fields>, from: Written): void {
  for (const [id, fields] of from) {
    const known = into.get(id);
    into.set(id, known === undefined ? fields : either(known, fields));
  }
}

function under(outer: Written, inner: Written): Written {
  if (outer === NOTHING_WRITTEN) return inner;
  const out = new Map<WrittenId, Fields>();
  for (const [outerId, over] of outer) {
    for (const [innerId, own] of inner) {
      const id = outerId === undefined ? innerId : outerId;
      addWritten(out, new Map([[id, overlaid(over, own)]]));
    }
  }
  return out;
}

function alternatively<K>(into: Map<K, Written>, at: K, written: Written): void {
  const known = into.get(at);
  if (known === undefined || known === written) {
    into.set(at, written);
    return;
  }
  const both = new Map(known);
  addWritten(both, written);
  into.set(at, both);
}

export function tileElements(
  tiles: ReadonlyMap<string, TileDef>,
  kinds: TileKinds,
  stops: ReadonlySet<TileExpr>,
  app: AppDef | undefined,
): TileElements {
  const bodies = new Map<string, Body>();
  const bodyOf = (name: string): Body => {
    const known = bodies.get(name);
    if (known) return known;
    const def = tiles.get(name);
    const body = def ? readBody(def, tiles) : EMPTY_BODY;
    bodies.set(name, body);
    return body;
  };

  /**
   * What each tile rendered from `starts` has written on its root there, along the places `follow`
   * accepts. A tile is read after every tile that places it, so its places add to what is known of
   * it; a place on a loop, which E0005 reports, adds nothing.
   */
  const spread = (
    starts: ReadonlyMap<string, Written>,
    follow: (place: Placed) => boolean = () => true,
  ): ReadonlyMap<string, Written> => {
    const at = new Map(starts);
    const placesOf = (name: string) => bodyOf(name).places.filter(follow);
    for (const name of placersFirst(starts.keys(), (n) => placesOf(n).map((p) => p.to))) {
      const imposed = at.get(name) ?? NOTHING_WRITTEN;
      at.set(name, imposed);
      for (const place of placesOf(name)) {
        const written = place.root ? under(imposed, place.written) : place.written;
        alternatively(at, place.to, written);
      }
    }
    return at;
  };

  const elementsAt = (at: ReadonlyMap<string, Written>, rootOnly = false): TileElement[] => {
    const out = new Map<Call, Written>();
    for (const [name, imposed] of at) {
      for (const { call, root, written } of bodyOf(name).elements) {
        if (root) alternatively(out, call, under(imposed, written));
        else if (!rootOnly) alternatively(out, call, written);
      }
    }
    return [...out].map(([call, written]) => ({ call, written }));
  };

  // Each call site up a chain of tiles that render the tile at their root merges its props onto
  // the same elements, the outermost last (`_attachProps`), so what the calls write is followed
  // down that chain. A route renders its tile, or one of that tile's fallbacks, with no call at all.
  const shown = lazy(() =>
    spread(new Map([...routeTargets(tiles, app)].map((t) => [t, NOTHING_WRITTEN]))),
  );
  // A tile no route comes to is read as it would render from the tiles nothing places.
  const unshown = lazy(() => {
    const placed = new Set([...tiles.keys()].flatMap((t) => bodyOf(t).places.map((p) => p.to)));
    const tops = [...tiles.keys()].filter((t) => !placed.has(t));
    return spread(new Map(tops.map((t) => [t, NOTHING_WRITTEN])));
  });
  const imposedOn = (tile: string): Written =>
    shown().get(tile) ?? unshown().get(tile) ?? NOTHING_WRITTEN;

  type Subscribed = { readonly elements: readonly TileElement[]; readonly unresolved: boolean };
  const rendered = new Map<string, Subscribed>();
  // The subscription reaches the tile wherever it renders, so each element at its root has what
  // every use leaves it with.
  const renderedBy = (tile: string): Subscribed => {
    const known = rendered.get(tile);
    if (known) return known;
    const at = spread(new Map([[tile, imposedOn(tile)]]));
    const made = {
      elements: elementsAt(at),
      unresolved: [...at.keys()].some((name) => bodyOf(name).unresolved),
    };
    rendered.set(tile, made);
    return made;
  };
  /** Whether `ev` reaches a handler attached to the element of `call`; W0213 names the kinds it never does. */
  const hears = (ev: UiEventKind, call: Call): boolean => {
    switch (focusReach(ev)) {
      case "at-target":
        if (stops.has(call)) return true;
        return (
          UI_EVENT_TILE_KINDS[ev]?.has(call.name) === true &&
          (call.name !== "scroll" || kinds.mayTakeFocus(call))
        );
      case "bubbling": {
        const inside = kinds.inCall(call);
        return !inside?.size || mayHoldFocus(inside) || kinds.stops.inCall(call);
      }
      default:
        return true;
    }
  };
  const firing = (tile: string, ev: UiEventKind): readonly TileElement[] => {
    const fires = UI_EVENT_TILE_KINDS[ev];
    const { elements } = renderedBy(tile);
    if (!fires) return elements;
    const isLifted = (call: Call): boolean =>
      fires.has(call.name) || (focusReach(ev) !== undefined && stops.has(call));
    return elements.filter(({ call }) => isLifted(call) && hears(ev, call));
  };

  /** Each call that names a reducer in a handler prop, by the reducer and the handler. */
  const handlers = lazy(() => {
    const out = new Map<string, Map<string, HandlerCall[]>>();
    for (const def of tiles.values()) {
      for (const { call, root } of expansionTargets(def.body)) {
        for (const [handler, reducer] of call ? handlersOf(call) : []) {
          const named = out.get(reducer) ?? new Map();
          named.set(handler, [...(named.get(handler) ?? []), { by: def.name, root, call }]);
          out.set(reducer, named);
        }
      }
    }
    return out;
  });
  const wiredTo = (handler: string, calls: readonly HandlerCall[]) => {
    const takes = HANDLER_PROP_TILES[handler];
    const ev = liftForHandler(handler)?.ev;
    const runs = (call: Call): boolean =>
      takes ? takes.has(call.name) : ev === undefined || hears(ev, call);
    const own = new Map<Call, Written>();
    const starts = new Map<string, Written>();
    for (const { by, root, call } of calls) {
      const written = root ? under(imposedOn(by), writtenBy(call)) : writtenBy(call);
      if (!BUILTIN_TILES.has(call.name)) alternatively(starts, call.name, written);
      else alternatively(own, call, written);
    }
    // A user tile's call wires its handlers on the nodes its body may come to, and on none of a
    // fallback's.
    const at = spread(starts, (place) => place.root && !place.fallback);
    const elements = [
      ...[...own].map(([call, written]) => ({ call, written })),
      ...elementsAt(at, true),
    ];
    return elements.filter(({ call }) => runs(call));
  };

  const placers = lazy(() => {
    const out = new Map<string, string[]>();
    for (const by of tiles.keys()) {
      for (const { to } of bodyOf(by).places) {
        const known = out.get(to);
        if (known) known.push(by);
        else out.set(to, [by]);
      }
    }
    return out;
  });

  return {
    subscribed: (tile, ev) => (renderedBy(tile).unresolved ? undefined : firing(tile, ev)),
    ids: (tile, ev) => {
      const ids = new Set<string>();
      for (const { written } of firing(tile, ev)) {
        for (const id of written.keys()) {
          if (id === undefined || id === null) return { known: false };
          ids.add(id);
        }
      }
      return { known: true, ids };
    },
    holders: (id) =>
      [...tiles.keys()].filter((tile) =>
        bodyOf(tile).elements.some(({ written }) => written.has(id)),
      ),
    wired: (reducer) => {
      const named = [...(handlers().get(reducer) ?? [])];
      const renders = (c: HandlerCall): boolean => shown().has(c.by);
      const some = named.some(([, calls]) => calls.some(renders));
      return named.flatMap(([handler, calls]) =>
        wiredTo(handler, some ? calls.filter(renders) : calls).map((element) => ({
          element,
          handler,
        })),
      );
    },
    outletFilled: (tile) => {
      const seen = new Set<string>();
      const open = [tile];
      for (let name = open.pop(); name !== undefined; name = open.pop()) {
        if (seen.has(name)) continue;
        seen.add(name);
        if (tiles.get(name)?.subRoutes !== undefined) return true;
        open.push(...(placers().get(name) ?? []));
      }
      return false;
    },
  };
}

// The edges codegen lowers a tile by: its body's expansion, plus the error-boundary fallbacks of
// each tile placed in it, which render in that tile's place, outside the props its call writes. A
// bare child that names the tile is lowered as its call, so it is placed with its boundary as a call
// is. The tile's own fallback replaces its tree and renders outside it, so it is not included.
function readBody(def: TileDef, tiles: ReadonlyMap<string, TileDef>): Body {
  const elements: (TileElement & { root: boolean })[] = [];
  const places: Placed[] = [];
  let unresolved = false;
  for (const edge of expansionTargets(def.body)) {
    const { root } = edge;
    if (rendersBuiltin(edge)) {
      elements.push({ call: edge.call, written: writtenBy(edge.call), root });
      continue;
    }
    const callee = placedTile(edge, tiles);
    if (!callee) {
      unresolved ||= edge.call !== undefined;
      continue;
    }
    const written = edge.call ? writtenBy(edge.call) : NOTHING_WRITTEN;
    places.push({ to: callee.name, root, fallback: false, written });
    for (const { to } of fallbackChain(callee, tiles)) {
      places.push({ to, root, fallback: true, written: NOTHING_WRITTEN });
    }
  }
  return { elements, places, unresolved };
}

/** Every tile `next` leads to from `starts`, each after all the tiles that lead to it, bar on a loop. */
function placersFirst(
  starts: Iterable<string>,
  next: (name: string) => readonly string[],
): string[] {
  const seen = new Set<string>();
  const finished: string[] = [];
  for (const start of starts) {
    if (seen.has(start)) continue;
    seen.add(start);
    // The walk keeps its own stack: it runs before E0237 refuses a tree too deep to inline.
    const frames = [{ name: start, next: next(start), at: 0 }];
    for (let frame = frames.at(-1); frame !== undefined; frame = frames.at(-1)) {
      const to = frame.next[frame.at];
      frame.at += 1;
      if (to === undefined) {
        finished.push(frame.name);
        frames.pop();
      } else if (!seen.has(to)) {
        seen.add(to);
        frames.push({ name: to, next: next(to), at: 0 });
      }
    }
  }
  return finished.reverse();
}

function lazy<T extends object>(make: () => T): () => T {
  let made: T | undefined;
  return () => {
    made ??= make();
    return made;
  };
}

/** Each handler prop the call writes, with the reducer it names. */
function handlersOf(call: Call): [handler: string, reducer: string][] {
  const written = [
    ...call.args.flatMap((a) => (a.name === undefined ? [] : [{ name: a.name, value: a.value }])),
    ...call.props,
  ];
  return written.flatMap(({ name, value }): [string, string][] => {
    const reducer = HANDLER_NAMES.has(name) ? handlerReducerName(value) : null;
    return reducer === null ? [] : [[name, reducer]];
  });
}

function routeTargets(
  tiles: ReadonlyMap<string, TileDef>,
  app: AppDef | undefined,
): ReadonlySet<string> {
  const targets = [
    ...(app?.routes ?? []),
    ...[...tiles.values()].flatMap((t) => t.subRoutes ?? []),
  ].flatMap((r) => (r.tile.startsWith(">>") ? [] : [r.tile]));
  return new Set(
    targets.flatMap((name) => {
      const def = tiles.get(name);
      return def ? [name, ...fallbackChain(def, tiles).map((fb) => fb.to)] : [name];
    }),
  );
}

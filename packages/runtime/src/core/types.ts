import type { DecodeCheck } from "../effects-decode.ts";
import type { Episode, EpisodeLogger } from "../episode.ts";
import type { KeyChord, KeyPress } from "../key-chord.ts";
import type { createNavigation } from "../navigation.ts";
import type { WrittenPlace } from "./binding.ts";
import type { reconcileKeyed } from "./keyed-children.ts";
import type { PanicRecord } from "./panic.ts";
import type { BindSegment } from "./path.ts";
import type { reportRejectedBatch } from "./refinement.ts";
import type { RenderPanic } from "./rendering.ts";
import type { RefusedWrite, SlotMeta } from "./slot-write.ts";
import type { ResponsivePick, StyleDecl } from "./style.ts";
import type { AppStyles, SheetsImpl } from "./style-root.ts";
import type { TileElementMap } from "./tile-ctx.ts";

export type SsrSnapshot = Record<string, unknown>;

export type RefinementCheck = (v: unknown) => boolean;

/**
 * Runs the reducers of an event with what it hands them, and with the key pressed where it is that
 * event. `e` is the one event for every element on the way of the press. `true` of a key that one of
 * them takes, which then does not do what the browser does with it.
 */
export type EventHandler = (el: Record<string, unknown>, press?: KeyPress, e?: Event) => unknown;

export type TileNode = (
  | { kind: "page" | "column" | "row" | "card" | "box"; children: TileNode[]; props?: TileProps }
  | { kind: "heading" | "text"; text: string; props?: TileProps }
  | {
      kind: "button";
      text: string;
      /** `loading`, `disabled` and `variant` live here — see `applyButtonState`. */
      props?: TileProps;
      type?: string;
    }
  | {
      kind: "input";
      props?: TileProps;
      bind?: string;
      bindPath?: BindSegment[];
      parse?: BindReader;
      value?: string;
      type?: string;
      placeholder?: string;
      id?: string;
      accept?: string;
      multiple?: boolean;
      min?: string;
      max?: string;
      step?: string;
      pattern?: string;
    }
  | {
      kind: "textarea";
      props?: TileProps;
      bind?: string;
      bindPath?: BindSegment[];
      value?: string;
      rows?: number;
      placeholder?: string;
      id?: string;
    }
  | {
      kind: "check";
      /** Absent where the program gives it no value, so that what it shows is the user's own. */
      checked?: boolean;
      /** Whether it goes back to that value where no reducer takes up what the user does to it. */
      oneWay?: boolean;
      props?: TileProps;
      bind?: string;
      bindPath?: BindSegment[];
    }
  | {
      kind: "switch";
      checked?: boolean;
      oneWay?: boolean;
      props?: TileProps;
      bind?: string;
      bindPath?: BindSegment[];
    }
  | { kind: "spinner"; props?: TileProps }
  | { kind: "skeleton"; props?: TileProps }
  | { kind: "form"; children: TileNode[]; props?: TileProps }
  | { kind: "label"; text: string; props?: TileProps }
  | {
      kind: "link";
      text: string;
      to: string;
      /** Why no click follows the link, where its `params` lead elsewhere than `to` says. */
      refused?: string;
      /** The reducer to dispatch when the link enters the viewport. */
      prefetch?: string;
      /** The payload that reducer's `$el` / `$event` binding receives. */
      prefetchArgs?: Record<string, unknown>;
      props?: TileProps;
    }
  | { kind: "markdown"; text: string; props?: TileProps }
  | { kind: "image"; src: string; props?: TileProps }
  | { kind: "icon"; name: string; props?: TileProps }
  | {
      kind: "select";
      props?: TileProps;
      bind?: string;
      bindPath?: BindSegment[];
      value?: unknown;
      options?: Array<{ label: unknown; value: unknown }>;
      placeholder?: string;
    }
  | {
      kind: "radio";
      props?: TileProps;
      group?: string;
      /** The name that makes it one of a set to the browser, where it has no `group`. */
      set?: string;
      value?: unknown;
      selected?: boolean;
      bind?: string;
      bindPath?: BindSegment[];
    }
  | {
      kind: "grid" | "stack" | "region" | "scroll" | "panel" | "fieldset" | "overlay";
      children: TileNode[];
      props?: TileProps;
    }
  | { kind: "divider"; props?: TileProps }
  | { kind: "code"; text: string; lang?: string; props?: TileProps }
  | { kind: "video"; src?: string; controls?: boolean; autoplay?: boolean; props?: TileProps }
  | { kind: "list"; ordered?: boolean; children: TileNode[]; props?: TileProps }
  | {
      kind: "list-item" | "table" | "table-head" | "table-body" | "table-row";
      children: TileNode[];
      props?: TileProps;
    }
  | {
      kind: "table-cell";
      children: TileNode[];
      /** What the cell is the header of. `""` is a cell in a `table-head` that the program makes none. */
      header?: "col" | "row" | "";
      colspan?: number;
      rowspan?: number;
      props?: TileProps;
    }
  | {
      kind: "modal" | "drawer" | "popover";
      children: TileNode[];
      open?: boolean;
      title?: string;
      side?: string;
      placement?: string;
      props?: TileProps;
    }
  | {
      kind: "tooltip";
      children: TileNode[];
      text?: string;
      placement?: string;
      /** The `id` of its text, which describes the controls in it. */
      tip?: string;
      props?: TileProps;
    }
  | { kind: "toast"; level?: string; text?: string; props?: TileProps }
  | { kind: "progress"; value?: number; max?: number; props?: TileProps }
  | {
      kind: "slider";
      props?: TileProps;
      bind?: string;
      bindPath?: BindSegment[];
      value?: number;
      min?: number;
      max?: number;
      step?: number;
    }
  | {
      kind: "error";
      field: string;
      /** Empty, or absent, for the whole slot. */
      path?: BindSegment[];
      /** `"always"` for a reason that waits for nothing its user does. */
      when?: string;
      /** The places whose reason it has to give by now, the first first. Absent, it is its own. */
      due?: readonly (readonly BindSegment[])[];
      props?: TileProps;
    }
  | { kind: "route-outlet"; children: TileNode[]; props?: TileProps }
  | {
      kind: "details";
      summary: string;
      children: TileNode[];
      open?: boolean;
      props?: TileProps;
    }
  | {
      kind: "editable";
      text?: string;
      oneWay?: boolean;
      props?: TileProps;
      bind?: string;
      bindPath?: BindSegment[];
      id?: string;
    }
) & {
  readonly key?: string;
  /** Siblings with one `alike` may take each other's element; their `key`s still tell them apart. */
  readonly alike?: string;
  /** Which child of which written container a node without a `key` is. */
  readonly place?: string;
  /** For a node a `for` keys: the row of the loop's list it is, and what the loop shows of it. */
  readonly row?: { readonly at: string; readonly shown: string };
  /** Which of the controls the program writes it is: one number for all that are written alike. */
  readonly written?: number;
};

export type TileProps = Record<string, unknown> & {
  onClick?: EventHandler;
  onSubmit?: EventHandler;
  onChange?: EventHandler;
  onInput?: EventHandler;
  onClose?: EventHandler;
  onKeyDown?: EventHandler;
  onMouseEnter?: EventHandler;
  onFocus?: EventHandler;
  onBlur?: EventHandler;
  el?: Record<string, unknown>;
  /** The tile's text goes to a `volatile` slot, or comes from one. */
  _volatile?: boolean;
};

export type ReducerSpec = {
  name: string;
  selector?: { tile: string; id?: string };
  event:
    | {
        kind: "ui";
        ev: "click" | "submit" | "change" | "input" | "key" | "focus" | "blur" | "hover";
        /** The keys a `ui.key` reducer takes, which is run on any key where it names none. */
        keys?: readonly KeyChord[];
      }
    | { kind: "effect"; effect: string; outcome: EffectOutcome }
    | { kind: "timer"; intervalMs: number; name?: string }
    | { kind: "lifecycle"; name: string };
  /** It writes something of what it runs on to a `volatile` slot. */
  takesVolatile?: true;
  apply: (
    slots: Record<string, unknown>,
    payload: Record<string, unknown>,
  ) => {
    slots: Record<string, unknown>;
    emits: EmitSpec[];
    stopTimers?: string[];
    rejected?: RefusedWrite[];
    /** The places in bound slots the run gave a value of its own, where it held that one before too. */
    written?: WrittenPlace[];
  };
};

export type EmitSpec = {
  effect: string;
  args: unknown[];
  key?: string;
  id?: string;
  /** Send the request whatever `policy=share` knows of its key. */
  refetch?: true;
};

/**
 * An `app.init` entry: the emit it makes, or what computing its arguments threw as the app object
 * was built. The mount reports that throw where it would dispatch the entry.
 */
export type InitEntry = (EmitSpec | { effect: string; thrown: unknown }) & {
  /** Computes its arguments again, for a test that gives the environment they are read from. */
  compute?: () => unknown[];
};

/** What a result of an effect is: an item of a stream, or the one `ok` or `err` it ends in. */
export type EffectOutcome = "item" | "ok" | "err";

/** Hands over an item of a stream, before its end. */
export type GiveItem = (value: unknown) => void;

export type EffectSpec = {
  name: string;
  cap: string;
  policy?:
    | { kind: "latest" }
    | { kind: "latest-per-key"; keyOf: (input: unknown) => string }
    | { kind: "queue" }
    | { kind: "debounce"; ms: number }
    | { kind: "throttle"; ms: number }
    | { kind: "skip-while-running" }
    | {
        kind: "share";
        keyOf: (input: unknown) => string;
        /** How long after an `ok` an emit of its key sends nothing. */
        freshMs: number;
      }
    | { kind: "once" };
  retry?:
    | { kind: "linear"; n: number; ms: number }
    | { kind: "exponential"; n: number; ms: number; factor: number };
  /** Set on an effect declared to answer with a `Stream`: any number of items, and then its end. */
  stream?: true;
  invoke: (
    input: unknown,
    caps: CapabilityRegistry,
    signal: AbortSignal,
    item: GiveItem,
  ) => Promise<EffectResult>;
  /** Reads what stands for a failure, which may be a `{message}`, as the error the effect fails with. */
  errOf?: (value: unknown) => unknown;
  /** Set on an effect declared to fail with an `HttpError`, the only failures a status handler takes. */
  httpError?: boolean;
  /**
   * Reads an answer of a host's provider, an item among them as an ok, as the `out=` declares it.
   * Set where the runtime has no implementation of the capability.
   */
  holds?: (result: EffectResult) => EffectResult;
  /**
   * What reads the value a scenario scripts for it as its `out=` declares it: `gives` an ok or an
   * item, `fails` an err. Set where the app was compiled for a scenario.
   */
  scripted?: { readonly gives?: DecodeCheck; readonly fails?: DecodeCheck };
};

export type EffectResult =
  | { kind: "ok"; value: unknown }
  | {
      kind: "err";
      value: unknown;
      /**
       * Whether another attempt would fail the same way, so that `retry` makes none. Left out, the
       * status that the value carries decides.
       */
      final?: boolean;
      /** Set where the call failed because the runtime has no such capability and no provider was given. */
      noProvider?: boolean;
      /** Set where the effect declares no error that can say why it failed, which `value` does as `{message}`. */
      unheld?: boolean;
    };

/**
 * A host's implementation of a capability. What it answers ends the effect, and ahead of that it may
 * give `item` to an effect that answers with a `Stream`, until `signal` aborts. The input is what the effects bound to it declare, which
 * only their program knows, so a provider may name a narrower one: TypeScript takes that of a
 * method, and refuses it of a function type.
 */
export type CapabilityProvider = {
  provider(
    input: unknown,
    caps: CapabilityRegistry,
    signal: AbortSignal,
    item: GiveItem,
  ): Promise<EffectResult> | EffectResult;
}["provider"];

export type CapabilityRegistry = {
  has(cap: string): boolean;
  /** The host provider registered for `cap` at mount, or undefined. */
  provider(cap: string): CapabilityProvider | undefined;
};

export type TileCtx = { render(node: TileNode): HTMLElement };

export type TileRenderer<K extends TileNode["kind"] = TileNode["kind"]> = (
  node: TileNode & { kind: K },
  ctx: TileCtx,
) => HTMLElement;

/** A registry of tile renderers, keyed by `TileNode["kind"]`. */
export type TileRenderers = { [K in TileNode["kind"]]?: TileRenderer<K> };

export type TilePatcher<K extends TileNode["kind"] = TileNode["kind"]> = (
  el: HTMLElement,
  oldNode: TileNode & { kind: K },
  newNode: TileNode & { kind: K },
  ctx: TileCtx,
) => void;

/** A registry of tile patchers, keyed by `TileNode["kind"]`. */
export type TilePatchers = { [K in TileNode["kind"]]?: TilePatcher<K> };

export type ReconcileFallbackReason = ReconcileFallback["reason"];

export type ReconcileFallback =
  | { reason: "no-patcher" }
  | { reason: "child-count-change"; oldCount: number; newCount: number }
  | { reason: "child-hole"; index: number }
  | { reason: "child-unmapped"; index: number; childKind: string }
  | { reason: "wrapped-children"; index: number; childKind: string };

export type NeverEqualCause = "non-plain-object" | "nan" | "function-identity";

/**
 * Why the id an `http.cancel` named can have named no request, by its effect's name: the app has no
 * such effect, an emit yields no id of that form under its policy, or no emit ran under its key
 * while requests under other keys, `running`, are in flight.
 */
export type UnmatchableCancel =
  | { reason: "unknown-effect" | "policy-mismatch"; effect: string }
  | { reason: "key-never-run"; effect: string; running: string[] };

export type RuntimeDiagnostic =
  | ({ kind: "unmatchable-cancel"; targetId: string } & UnmatchableCancel)
  /** A call of `effect` failed for want of a provider: neither the runtime nor the host has its `cap`. */
  | { kind: "capability-without-provider"; effect: string; cap: string }
  | (DiagnosticSite & { kind: "reconcile-fallback" } & ReconcileFallback)
  | (DiagnosticSite & {
      kind: "never-equal-prop";
      /** Dotted path of the offending field, e.g. `props.at` or a bare `at`. */
      field: string;
      cause: NeverEqualCause;
    });

/** A panic an `error-boundary` caught, at the `tile` its fallback's `PanicInfo.location` names. */
export type CaughtPanic = { message: string; tile: string };

export type DiagnosticSite = {
  /** The tile kind the walker was deciding about. */
  tileKind: string;
  /** Same identifier the episode log uses: bind path, else key, else kind. */
  id: string;
  /** The authored tile this node came from, the outermost when it is the whole tree of several. */
  tile?: string | undefined;
};

/**
 * The standard effects' names. The compiler keys its table of standard effects by this union and
 * refuses an `effect` declared under one: the installer writes over it at mount.
 */
export type BuiltinEffectName =
  | "navigate"
  | "navigate-replace"
  | "navigate-back"
  | "scroll-to"
  | "toast"
  | "confirm"
  | "log";

/**
 * What an installer writes `app.effects` through, so it can register a standard effect only under
 * its own name.
 */
export type BuiltinEffects = { [N in BuiltinEffectName]?: EffectSpec & { name: N } };

/** Mount-internal navigation handles handed to builtin-effect installers. */
export type NavContext = {
  /** Answers what waits for the move, where it has to wait for the browser first. */
  navigate: (path: string, replace: boolean) => Promise<void> | void;
  back: () => Promise<void> | void;
};

export type BuiltinInstaller = (app: AppShape, nav: NavContext) => void;

/**
 * A `confirm` modal hands over how to close it unanswered and gets back how to settle by its
 * answer the move it holds. It calls this as it opens, inside the dispatch of its `confirm`, which
 * is how the seam tells whose `confirm` it is: one a leave guard of a move emitted holds that move
 * until it is answered or a navigation replaces the move; any other, even one another reducer
 * opens while the guards run, gets nothing, so its answer settles no move.
 */
export type HoldLeave = (close: () => void) => ((outcome: "yes" | "no") => void) | undefined;

/**
 * A `confirm` modal hands over how to close it unanswered, and a toast how to take it away, so
 * disposing the app closes it; each gets back what to call once it has closed.
 */
export type CloseOnDispose = (close: () => void) => () => void;

export type RoutingImpl = {
  /**
   * Every path the router takes and answers is below `base`, the path the app is served under.
   * `routes` say whether a page outside it is one the app is not at.
   */
  createRouter(
    mode: "history" | "memory" | undefined,
    initialPath?: string,
    base?: string,
    routes?: AppShape["routes"],
  ): Router;
  parseLocation(routes: AppShape["routes"], loc: LocationLike): ParsedRoute;
  /** The `/404` route at a location, which `parseLocation` reads for one no entry takes. */
  notFound(loc: LocationLike): ParsedRoute;
  matchPattern(pattern: string, path: string): Record<string, string> | null;
  findRedirect(routes: AppShape["routes"], loc: LocationLike): string | null;
  /** The URL a parsed route was read from: its path, query and hash. */
  href(route: ParsedRoute): string;
  /** Whether `path` leads to `route`, whichever way its query is written. Left out, as `href` writes it. */
  isAt?(routes: AppShape["routes"], route: ParsedRoute, path: string): boolean;
  /** For an in-page jump, what brings the hash's element into view once the page has rendered; `undefined` for any other move. */
  jump(from: ParsedRoute, to: ParsedRoute, root: Node): (() => void) | undefined;
  /** Register navigate / navigate-replace / navigate-back / scroll-to on `app.effects`. */
  installNavEffects(app: AppShape, nav: NavContext): void;
};

/** What {@link CoreParts.routeEvents} is given of the app whose route reducers it runs. */
export type RouteEventHost = {
  app: AppShape;
  /** The app's slot values, whose `route` is where the app is. */
  slots: Record<string, unknown>;
  /**
   * Runs a reducer. `escaped` takes each throw past its body, which is thrown on without one, and
   * what the reducer emits is dispatched for `move`.
   */
  applyReducer: (
    reducer: ReducerSpec,
    payload: Record<string, unknown>,
    escaped?: (e: unknown) => void,
    move?: object,
  ) => void;
  /** Reports what `reducer` threw past its body as a panic in its body is. */
  reportFailure: (reducer: ReducerSpec, e: unknown) => void;
};

export type RouteEvents = {
  /**
   * Runs the event's reducers for `route`'s chain while `current()` holds, dispatching what they
   * emit for `move`, the move leaving `route`, so a dialog one of them opens can hold it. Those
   * named in `done` have run, on the server that rendered the page.
   */
  fire(
    kind: "enter" | "leave",
    route: ParsedRoute,
    current: () => boolean,
    options?: { move?: object; done?: ReadonlySet<string> | undefined },
  ): void;
  /** Hands a render's panic to the `route.error` reducers of where the app is; false when it has none. */
  fireError(panic: RenderPanic): boolean;
  /** Whether `route.error` reducers are running: a render waits until they have. */
  handlingError(): boolean;
};

/** What {@link CoreParts.startEffects} is given of the app it runs effects for. */
export type EffectHost = {
  app: AppShape;
  providers: Record<string, CapabilityProvider> | undefined;
  episode: EpisodeLogger | null;
  onDiagnostic: ((d: RuntimeDiagnostic) => void) | undefined;
  /** Runs a reducer a result reached; `escaped` takes each throw past its body. */
  applyReducer: (
    reducer: ReducerSpec,
    payload: Record<string, unknown>,
    escaped: (e: unknown) => void,
  ) => void;
  /** Runs `body` as one run of the app: what waits for a run to end waits for all of it. */
  asRun: (body: () => void) => void;
  render: () => void;
  fireAppError: (
    rec: PanicRecord,
    location: string,
    extra?: { name?: string },
    token?: string,
  ) => void;
};

export type EffectRuns = {
  /**
   * Takes a reducer's batch before the first of its emits is dispatched: the batch's slot writes
   * have committed, so a reducer one emit runs can already cancel a later one by the id kept of it.
   */
  announce(emits: readonly EmitSpec[]): void;
  dispatch(emit: EmitSpec): void;
  /** Runs the app's `init` entries. */
  init(): void;
  /** Runs what the server that rendered the page left for it. */
  resume(deferred: readonly EmitSpec[]): void;
  /**
   * Runs `reducers`, those of the `app.stop` event. What they emit launches at once, and a write to
   * the browser's storage that a policy holds back launches before them.
   */
  stop(reducers: () => void): void;
  isRunning: NonNullable<MountedApp["_running"]>;
  dispose(): void;
};

/** A control with `auto-focus` in a view. It is the same one while a pass patches its element, or rebuilds it where it stood. */
export type AutoFocusControl = {
  el: HTMLElement;
  /** Its tile, its `id` and what it is bound to, whichever row of a list it is in. */
  what: string;
  displayed: boolean;
  /** The elements from the view's root down to `el`, and each one's place in the one before. */
  chain: readonly Element[];
  path: readonly number[];
};

export type PassFocus = {
  /** The controls with `auto-focus` the pass brought on screen. */
  shown: readonly AutoFocusControl[];
  /** The view had the focus as the pass began. */
  held: boolean;
};

export type AutoFocusRuns = {
  /** Call it as a pass over `view` begins, and what it answers once the pass has painted `path`. */
  beginPass(view: { target: HTMLElement }, hydrating: boolean): (path: string) => PassFocus;
  /** Takes the passes of one render. */
  owe(passes: readonly PassFocus[]): void;
  /** Gives the focus out once no run is under way, so the reducer it runs opens its own episode. */
  settle(): void;
  /** Runs `body` as one run of the app, inside any that is under way. */
  asRun(body: () => void): void;
  /** Ends the run the mount is. */
  endMount(): void;
};

export type MotionImpl = {
  ensureStyles(app: AppShape): void;
  applyMotion(el: HTMLElement, props?: TileProps): void;
  applyTransition(el: HTMLElement, props?: TileProps): void;
  /** Applies another `transition` or `transition-duration` to a tile already on the page. */
  patchTransition(
    el: HTMLElement,
    before: TileProps | undefined,
    after: TileProps | undefined,
  ): void;
  /** Keeps what is animated in `seat` from playing again, as moving it in the page would have it. */
  settle(seat: HTMLElement): void;
  /**
   * Called before a render changes `host`: the tiles in it that are `gone` stay until their
   * transition has played out. `replaced` is whether something takes a place in the same render.
   */
  leave(host: Element, gone: readonly SeatedTile[], replaced: boolean): LeavingTiles;
  /** Draws in `from.el` what `to.el` holds, where the children of one of the two are none. */
  swapChildren(from: DrawnTile, to: DrawnTile): void;
};

/** The element of a tile, its child nodes, and the elements a pass drew nodes as. */
export type DrawnTile = {
  readonly el: HTMLElement;
  readonly children: readonly TileNode[];
  readonly map: TileElementMap;
};

/** A tile's element, and what stands in the parent for it: the same one, or a wrapper. */
export type SeatedTile = {
  /** What tells it from the parent's other children, before and after a render. */
  readonly name: string;
  readonly el: HTMLElement;
  readonly seat: HTMLElement;
};

export type LeavingTiles = {
  /** Whether `node` stands for a tile that plays out, since this render or an earlier one. */
  holds(node: Node): boolean;
  /**
   * Plays them out, once the tiles that `entered` are in place. One that stood where a node `taking`
   * a place now does is drawn over it.
   */
  play(entered: readonly SeatedTile[], taking: readonly Node[]): void;
};

export type ThemingImpl = {
  /** Styles the page, or `target` where the app has not got the page, by the theme from here on. */
  enter(app: AppShape, target: HTMLElement): void;
  /** Applies the theme again when the app has chosen another since. */
  reapply(app: AppShape): void;
  /** Gives back what `enter` styled, which is the page only with the `last` target of the app. */
  leave(app: AppShape, target: HTMLElement, last: boolean): void;
};

/** The widths of the window from `from` up to the first of `below`, with no end where there is none, and a style at them. */
export type Band = { from?: string; below: string[]; decls: StyleDecl[] };

/** What a prop with a value for each breakpoint does. */
export type BreakpointsImpl = {
  /**
   * Styles `el`, on which the props of its tile wrote `was` before, by rules where they do not come to
   * one style at every width. Answers what the element is to hold itself.
   */
  apply(
    el: HTMLElement,
    props: TileProps | undefined,
    kind: string | undefined,
    was: readonly StyleDecl[],
  ): StyleDecl[];
  /** What `declsAt` answers at each width at which a prop that it picks from has a value of its own. */
  bands(declsAt: (pick: ResponsivePick) => StyleDecl[]): Band[];
  /** The text of `rule` for the widths of `band` alone. */
  within(band: Band, rule: string): string;
};

/** What a pass drew: the tree, and the element each of its nodes became. */
export type Drawn = { readonly tree: TileNode | null; readonly map: TileElementMap };

/** What a pass drew in the `target` of a view. */
export type DrawnView = Drawn & { readonly target: Element };

/**
 * Gives the focus and the caret back to the control that had them ahead of a pass, where the pass
 * moved it or drew it again. Answers what is to run once the page is drawn, where the control is on
 * it and its user is not in it any more.
 */
export type GiveFocusBack = (before: Drawn, now: DrawnView) => (() => void) | undefined;

/** What the fields of a view are followed with. */
export type FieldsHost = {
  readonly app: MountedApp;
  /** The element the app is drawn in. */
  readonly view: HTMLElement;
  /** The element the last pass drew `node` as. */
  readonly elementOf: (node: TileNode) => Element | undefined;
};

/** Ties the tiles of each field of a view to each other: a control, its labels and its `error`s. */
export type Fields = {
  /** Writes what ties them in the tiles of `tree`, ahead of the pass that draws it. */
  relate(tree: TileNode): void;
  /** Takes note of the `places` the app, and not their user, has written. */
  written(places: readonly WrittenPlace[]): void;
  stop(): void;
};

/**
 * Has the document say what the app does of its page, where the app `hasPage`, and the element it is
 * drawn in otherwise say its language. Answers what is told each tree the app shows, `null` for one
 * that could not be drawn, and nothing at all once the app is gone.
 */
export type PageHead = (
  app: AppShape,
  hasPage: boolean,
  served: boolean,
) => (tree?: TileNode | null) => void;

/**
 * The parts of a mount an app can do without, each in a runtime module of its own. The package's
 * `mount` and `mountCore` bring them all; a build made of the runtime's modules hands the core only
 * those the app uses.
 */
export type CoreParts = {
  /** Used once the app emits an effect. */
  startEffects: (host: EffectHost) => EffectRuns;
  /** Used once the app routes: follows the location through the mount's `routing`. */
  createNavigation: typeof createNavigation;
  /**
   * Used once the app has a control a user types or chooses in, or can draw one tile where it drew
   * another, or a served page. Called ahead of each pass over a view.
   */
  keepFocus: (view: HTMLElement) => GiveFocusBack | undefined;
  /** Used once a control has an `auto-focus` prop. */
  startAutoFocus: (isDisposed: () => boolean) => AutoFocusRuns;
  /** Used once a tile has a `motion` or `transition` prop. */
  motion: MotionImpl;
  /** Used once a prop may have a value for each breakpoint, and once a tile has a `hidden`. */
  breakpointStyles: BreakpointsImpl;
  /** Used once a tile has a style for one of its states. */
  applyStateStyles: (el: HTMLElement, props: TileProps | undefined, kind: string) => void;
  /** Used once the app declares a theme. */
  theming: ThemingImpl;
  /**
   * Used once a page that is not the app's own may show it: has its styles in `<style>` elements. A
   * mount without it has them in sheets that the document adopts.
   */
  styleElements: SheetsImpl;
  /**
   * Used once the app has a `meta` or a `page` says something of itself: `showMeta`, `titlePages`
   * once a `page` has a `title`, and `describePages` once one says more.
   */
  pageHead: PageHead;
  /** Used once a slot is refined. */
  reportRejectedBatch: typeof reportRejectedBatch;
  /** Used once sibling tiles have keys, which a `for` gives them as `{key: …}` does. */
  reconcileKeyed: typeof reconcileKeyed;
  /** Used once a reducer is on an event the page raises, such as `app.visible`. */
  listenPageEvents: (
    app: AppShape,
    fire: (name: string) => void,
    effects: EffectRuns | undefined,
  ) => Array<() => void>;
  /**
   * Used once a reducer is on a `tile.mount` or a `tile.unmount`: answers what each render hands
   * its tree, to fire those the render owes. A mount without it runs no reducer on either.
   */
  trackTileEvents: (app: AppShape, fire: (name: string) => void) => (tree: TileNode | null) => void;
  /**
   * Used once a reducer is on a `route.enter`, a `route.leave` or a `route.error`. A mount without
   * it runs no reducer on any of them, and shows a render's panic as an app with no `route.error`
   * does.
   */
  routeEvents: (host: RouteEventHost) => RouteEvents;
  /**
   * Used once a tile is a control: notes what a visitor entered in those served in `view` before
   * the script ran, and answers what hands it to the ones the start of the app put in their place.
   */
  keepEntries: (app: AppShape, view: HTMLElement) => () => void;
  /** Used once a tile is a control. */
  startFields: (host: FieldsHost) => Fields;
  /**
   * Used once a reducer names the keys it takes: whether a press is one of them. A mount without it
   * runs such a reducer on no key.
   */
  takesKey: (keys: readonly KeyChord[], press: KeyPress) => boolean;
};

/** The runtime an app is mounted with: the core, and the parts it is given. */
export type AppRuntime = Partial<CoreParts> &
  Pick<MountOptions, "routing" | "builtins"> &
  Required<Pick<MountOptions, "tiles" | "tilePatchers">> & {
    mountCore: (app: AppShape, target: HTMLElement, options?: CoreMountOptions) => CoreHandle;
  };

/** Options accepted by the core, which `mount` fills in from the runtime it mounts an app with. */
export type CoreMountOptions = Omit<MountOptions, "slots" | "onSlots"> & {
  /** Told of each tile a render draws, before it is drawn. */
  onTile?: (node: TileNode) => void;
  /** Told of each time the page has been drawn for what the slots hold. */
  rendered?: () => void;
};

/**
 * Options accepted by `mount`. The parts among them are for what a host's renderers draw: the app's
 * own runtime has the ones its source uses, and those are the ones it is mounted with.
 */
export type MountOptions = Partial<CoreParts> & {
  /** Host implementations for custom capabilities, keyed by capability name. */
  providers?: Record<string, CapabilityProvider>;
  /**
   * What slots start with in place of their declared defaults, by name. An app that runs already is
   * written them, as by {@link MountHandle.setSlots}.
   */
  slots?: Readonly<Record<string, unknown>>;
  /**
   * Called with the value of a slot each time the app has changed it, by the name of the slot. What
   * the host writes itself is not told.
   */
  onSlots?: Readonly<Record<string, (value: unknown) => void>>;
  /**
   * Whether the page is the app's: its title and the rest of what its `<head>` says, its language,
   * and the background and the font of its `<body>`. An app without it changes nothing outside the
   * element it is mounted in. Default: whether the app follows the URL, outside a shadow root.
   */
  document?: boolean;
  styleRoot?: Document | ShadowRoot;
  styleHost?: HTMLElement;
  /** The nonce the page's Content-Security-Policy has for the `<style>`s the runtime writes. */
  nonce?: string;
  /**
   * Whether the styles of the app are in sheets that the document adopts, in place of `<style>`s. No
   * Content-Security-Policy refuses those, and they come after every sheet of the page.
   */
  adoptStyles?: boolean;
  router?: "history" | "memory";
  /** Initial path for the memory router (default `"/"`). Ignored in history mode. */
  initialPath?: string;
  /**
   * The path the app is served under, such as `/my-app/`: its routes, links and `navigate`s are
   * paths below it. Default: {@link AppShape.base}.
   */
  base?: string;
  tiles?: TileRenderers;
  tilePatchers?: TilePatchers;
  /** The routing feature module (`routing` from `router.ts`), when the app routes. */
  routing?: RoutingImpl;
  /** Built-in effect installers (e.g. `installToast`) this app can emit. */
  builtins?: BuiltinInstaller[];
  episodeLogger?: EpisodeLogger | null;
  onDiagnostic?: (d: RuntimeDiagnostic) => void;
  /** Told of each panic an `error-boundary` catches, on every render that catches one. */
  onCaughtPanic?: (panic: CaughtPanic) => void;
  hostTileKinds?: readonly string[];
  ssrSnapshot?: SsrSnapshot;
  bootstrapEpisode?: Episode;
  /** The `entered` of the server's snapshot. Without it, the page enters its route itself. */
  enteredEpisodes?: readonly Episode[];
  hydrate?: boolean;
  /**
   * The target holds markup served for this app, such as `renderToString`'s `html`: the first
   * render replaces it instead of adding the client's tree after it. `hydrate` implies it.
   */
  served?: boolean;
};

export type OutletFill = <T extends TileNode | TileNode[] | null>(tree: T) => T;

export type RouteEntry = {
  pattern: string;
  name?: string;
  tile: (fill?: OutletFill) => TileNode;
  subRoutes?: Array<RouteEntry | RedirectEntry>;
  scrollRestoration?: false;
  /** Set on the page of an app that has no other: a path that no entry matches is this one's. */
  everyPath?: true;
};

export type RedirectEntry = { pattern: string; redirectTo: string };

export type ThemeValue = string | number | { [k: string]: ThemeValue };

export type Theme = { [k: string]: ThemeValue };

/** The statuses that may name an effect which gets the app let in again. */
export type RenewableStatus = 401 | 403;

/** How `app.http` has the requests a server refused sent again. */
export type HttpRenewal = {
  /** Whether a failure of `eff` with `value` is one that is sent again. */
  needed(eff: Pick<EffectSpec, "name" | "httpError">, value: unknown): boolean;
  /** For one mounted app, where `run` launches the effect a status names. */
  start(run: (effect: string, status: RenewableStatus) => void): Renewals;
};

export type Renewals = {
  /** Told of each run of any effect: `outcome` is `undefined` for one that delivers no result. */
  follow(effect: string, outcome: Promise<EffectResult["kind"] | undefined>): void;
  /** What `send` answers, after it was called again where its failure was made good. */
  through(
    eff: EffectSpec,
    send: () => Promise<EffectResult>,
    signal: AbortSignal,
    onWait: (waiting: boolean) => void,
  ): Promise<EffectResult>;
};

/** What the app says of its page, in the `<head>` and, for the last two, on the `<html>`. */
export type AppMeta = {
  title?: string;
  description?: string;
  ogImage?: string;
  favicon?: string;
  lang?: string;
  dir?: "ltr" | "rtl" | "auto";
};

export type AppShape = {
  slots: Record<string, SlotMeta>;
  caps: string[];
  /** The path the app was built to be served under, where that is not the root of its origin. */
  base?: string;
  reducers: ReducerSpec[];
  effects: Record<string, EffectSpec>;
  init: InitEntry[];
  /** The checks that a program hands an effect in its input, by name. */
  decoders?: Readonly<Record<string, unknown>>;
  routes?: Array<RouteEntry | RedirectEntry>;
  http?: {
    baseUrl?: string;
    headers?: () => Record<string, string>;
    on401?: string;
    on403?: string;
    on5xx?: string;
    /** Set where a status names an effect to run before the request is sent again. */
    renewal?: HttpRenewal;
    timeout?: number;
    credentials?: RequestCredentials;
  };
  /** Declared IndexedDB stores, opened on the first indexed-* effect. */
  indexedDb?: {
    name: string;
    version: number;
    stores: { name: string; key: string; indexes?: string[] }[];
  };
  themes?: Record<string, Theme>;
  /** selected theme name. */
  themeName?: string | null;
  icons?: Record<string, string>;
  /** reusable scoped animations by name (closed-grammar keyframes + timing). */
  motions?: Record<string, unknown>;
  meta?: AppMeta;
  analytics?: {
    provider: "console" | "noop";
    appId?: string;
  };
  root?: () => TileNode;
  /**
   * What `mount` mounts the app with: the parts of the runtime it uses, as the compiler tells them.
   * An app without one is mounted with every part.
   */
  runtime?: AppRuntime;
  live?: Record<string, unknown>;
  _rerender?: () => void;
};

export type OptionOf<T> = { _tag: "Some"; _0: T } | { _tag: "None" };

export const someOf = <T>(value: T): OptionOf<T> => ({ _tag: "Some", _0: value });

export const NONE: OptionOf<never> = { _tag: "None" };

/** Own keys only: a name every object inherits (`toString`, `__proto__`) finds nothing. */
export const own = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(table, key) ? table[key] : undefined;

/**
 * Sets slot `name` in `live` to `value` as an own entry. Assigning `live["__proto__"]` would reach
 * the inherited setter instead, which keeps no entry.
 */
export function putSlot(live: Record<string, unknown>, name: string, value: unknown): void {
  Object.defineProperty(live, name, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/**
 * Sets each of `slots` in `live` to its initial value with `putSlot`. It does not check for an
 * initial value that threw, which holds `undefined`; `seedInitialValues` throws that instead.
 */
export function seedSlotDefaults(
  live: Record<string, unknown>,
  slots: Readonly<Record<string, { value: unknown }>>,
): void {
  for (const [k, meta] of Object.entries(slots)) putSlot(live, k, meta.value);
}

/** `HttpError` as `.err` receives it. */
export type HttpError = {
  status: number;
  message: string;
  body: OptionOf<string>;
  /** Those of the response, each under its name in small letters. `{}` where a provider gives none. */
  headers?: Record<string, string>;
};

export type ParsedRoute = {
  path: string;
  pattern: string;
  params: Record<string, string>;
  /** The last value of each key. */
  query: Record<string, string>;
  "query-all": Record<string, readonly string[]>;
  /** `Option(Text)`: what a `match route.hash` expects. */
  hash: OptionOf<string>;
  /** Matched sub-route pattern when the parent route delegates to `route-outlet`. */
  childPattern?: string;
};

/** The slice of `Location` the routing path actually reads. */
export type LocationLike = { pathname: string; search: string; hash: string };

export interface Router {
  read(): LocationLike;
  /**
   * The location `push` and `replace` would take `path` to. Without it, `path` is resolved against
   * the one `read` answers, as a browser resolves an `href`.
   */
  locate?(path: string): LocationLike;
  push(path: string): void;
  replace(path: string): void;
  back(): void;
  /** Names the history entry the router is at, or `undefined` where the browser cannot tell it from another. */
  entry?(): string | undefined;
  /**
   * Go back to `entry`, one that `entry()` named, telling no subscriber. `settled` is called once:
   * with `true` at the entry, or with `false` where the history has no way to it. A move of the
   * visitor's that comes first replaces the return, and the subscribers hear of that instead.
   * Without it, the entry the router is at is given the URL of the page still shown.
   */
  returnTo?(entry: string | undefined, settled: (there: boolean) => void): void;
  /** Subscribe to out-of-band location changes (browser back/forward). */
  subscribe(cb: () => void): () => void;
}

/** One place an app is shown at. */
export type AppView = Drawn & {
  target: HTMLElement;
  /**
   * Set while the element it is in is out of the page, which its host may yet put back, or put
   * another in the place of: disposes the view.
   */
  away?: (() => void) | undefined;
};

export type MountedApp = AppShape & {
  /**
   * Runs the reducer on `el`, and on what `more` has of its payload. Answers whether it took the key
   * of `press`, as one of those it names.
   */
  _dispatch: (
    name: string,
    el: Record<string, unknown>,
    press?: KeyPress,
    more?: Record<string, unknown>,
  ) => boolean;
  /**
   * Write `value`, the whole slot, to slot `name` when its refinement takes it, and say whether it
   * did. A bound control passes `from`: itself, and what it wrote at `at`, which journals the write
   * ({@link EpisodeLogger.recordBind}). With `more` to come, the page is left to the last one.
   */
  _setSlot: (
    name: string,
    value: unknown,
    at?: readonly BindSegment[],
    from?: { control: HTMLElement; written: unknown },
    more?: boolean,
  ) => boolean;
  _navigate: (path: string, replace?: boolean) => void;
  /** Whether the app is mounted without the router, so that `_navigate` leads nowhere. */
  _unrouted?: boolean;
  _prefetch: (name: string, args: Record<string, string>, to: string) => void;
  _rerender: () => void;
  /** The base path the app is mounted or rendered under, for the links and the router. */
  _base?: string | undefined;
  /** Where the app has its styles, while it is mounted. */
  _styles?: AppStyles | undefined;
  /** The app's {@link CoreParts.motion}, for the tiles it renders. */
  _motion?: MotionImpl | undefined;
  /** The app's {@link CoreParts.breakpointStyles}, likewise. */
  _breakpoints?: BreakpointsImpl | undefined;
  /** The app's {@link CoreParts.applyStateStyles}, likewise. */
  _applyStateStyles?: CoreParts["applyStateStyles"] | undefined;
  /** Answers `<effect>.running`, with the input asked about in `about` if one is. Unset, none runs. */
  _running?: ((effect: string, about: readonly unknown[]) => boolean) | undefined;
  /** Has the text of a toast read aloud, by a screen reader there is. */
  _announce?: (said: { readonly text: string; readonly level?: string | undefined }) => void;
  /** Has that of each `toast` tile announced that the render under way brings in, or changes. */
  _noteToasts?: () => void;
  /** The views of the mount that runs the app, those in elements out of the page included. */
  _views?: AppView[];
  _submitHeldBy: (e: Event) => readonly string[] | undefined;
  /** Prefetch dedupe set, created on the first link prefetch. */
  _prefetched?: Set<string>;
  live: Record<string, unknown>;
};

export type BindReader = {
  as: "Int" | "Float" | "Time";
  read: (text: string) => { _tag: string; _0?: unknown };
};

/** What a mount (or an additional view of one) gives its caller back. */
export type CoreHandle = {
  dispose: () => void;
  episodes: () => ReturnType<EpisodeLogger["list"]>;
};

/** What a host has of a program it mounted. */
export type MountHandle = CoreHandle & {
  /**
   * Writes `value` to the slot `name`, and says whether it was: not for a name the app declares no
   * slot for, a value the slot's type or its refinement does not take, or an app that has stopped.
   */
  setSlot: (name: string, value: unknown) => boolean;
  /** {@link setSlot} for each of `values`, in one drawing of the page. Says whether all were written. */
  setSlots: (values: Readonly<Record<string, unknown>>) => boolean;
  getSlot: (name: string) => unknown;
  /** What every slot holds now. */
  readonly slots: Record<string, unknown>;
};

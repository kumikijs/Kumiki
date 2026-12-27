import { startAutoFocus } from "./auto-focus.ts";
import {
  type AppShape,
  applyAppMeta,
  type CoreParts,
  type MountHandle,
  type MountOptions,
  mountCore as mountParts,
  reconcileKeyed,
  reportRejectedBatch,
  type TilePatchers,
  type TileRenderers,
  theming,
  titlePages,
} from "./core.ts";
import { startEffects } from "./effects.ts";
import { installConfirm } from "./effects-confirm.ts";
import { httpFetch } from "./effects-http.ts";
import { indexedDelete, indexedQuery, indexedRead, indexedWrite } from "./effects-indexed.ts";
import {
  sessionClear,
  sessionRead,
  sessionWrite,
  storageClear,
  storageRead,
  storageWrite,
} from "./effects-storage.ts";
import { installToast } from "./effects-toast.ts";
import { motion } from "./motion.ts";
import { listenPageEvents } from "./page-events.ts";
import { routeEvents } from "./route-events.ts";
import { createNavigation, routing } from "./router.ts";
import type { RenderToStringResult } from "./ssr.ts";
import { applyStateStyles } from "./state-styles.ts";
import { _stdlibCore } from "./stdlib-object.ts";
import { _stdlibTest } from "./testkit.ts";
import { trackTileEvents } from "./tile-events.ts";
import { collectionPatchers, collectionTiles } from "./tiles-collection.ts";
import { inputPatchers, inputTiles } from "./tiles-input.ts";
import { layoutPatchers, layoutTiles } from "./tiles-layout.ts";
import { mediaPatchers, mediaTiles } from "./tiles-media.ts";
import { overlayPatchers, overlayTiles } from "./tiles-overlay.ts";
import { statusPatchers, statusTiles } from "./tiles-status.ts";
import { textPatchers, textTiles } from "./tiles-text.ts";

export {
  type Choice,
  type ChosenOption,
  chooseOption,
  OptionRefusal,
  refuseChoice,
} from "./choose-check.ts";
export {
  ActionNotRun,
  CONTROL_DEMANDS,
  type ControlDemand,
  ControlRefusal,
  type ControlRefusalReason,
  type ControlState,
  type ControlVerb,
  controlFault,
  judgeRefusal,
  notRun,
  type RefusalVerdict,
  readControl,
  refusesControl,
  type StepFault,
  StepRefusal,
} from "./control-check.ts";
export { beginEnvRecord, endEnvScope, withEnvRecord } from "./core/env.ts";
export { showRefinementPath } from "./core/refinement.ts";
export { emptyRoute } from "./core/route.ts";
export { putSlot } from "./core/types.ts";
export {
  _setPathHelper,
  type AppShape,
  applyContainerProps,
  applyTextProps,
  type BindSegment,
  type BuiltinEffectName,
  type BuiltinInstaller,
  bindLabel,
  type CapabilityProvider,
  type CapabilityRegistry,
  type CaughtPanic,
  currentTheme,
  type DiagnosticSite,
  type EffectResult,
  type EffectSpec,
  type EmitSpec,
  type EnvRead,
  type EnvReadKind,
  type EnvScopeOutcome,
  type EnvScopeReport,
  type EventHandler,
  isPanic,
  KumikiPanic,
  type LocationLike,
  type MountedApp,
  type MountOptions,
  type NavContext,
  type NeverEqualCause,
  type OutletFill,
  overridableInvoke,
  type PanicCategory,
  type PanicCauseLink,
  type PanicRecord,
  type ParsedRoute,
  type PathSegment,
  panicInfo,
  type ReconcileFallback,
  type ReconcileFallbackReason,
  type RedirectEntry,
  type ReducerSpec,
  type RefinementCheck,
  type RefinementFailure,
  type RefinementPart,
  type RefinementStep,
  type RouteEntry,
  type Router,
  type RoutingImpl,
  type RuntimeDiagnostic,
  resolveApp,
  type SlotMeta,
  type SsrSnapshot,
  slotAccepts,
  type Theme,
  type ThemeValue,
  type TileCtx,
  type TileNode,
  type TilePatcher,
  type TilePatchers,
  type TileProps,
  type TileRenderer,
  type TileRenderers,
  tokenRef,
  type UnmatchableCancel,
  userPanicInfo,
} from "./core.ts";
export { type DispatchTarget, dispatchFault } from "./dispatch-check.ts";
export { installConfirm } from "./effects-confirm.ts";
export { httpFetch } from "./effects-http.ts";
export {
  type IndexedDbCfg,
  type IndexedDbStore,
  type IndexRange,
  indexedDelete,
  indexedQuery,
  indexedRead,
  indexedWrite,
} from "./effects-indexed.ts";
export {
  sessionClear,
  sessionRead,
  sessionWrite,
  storageClear,
  storageRead,
  storageWrite,
} from "./effects-storage.ts";
export { installToast } from "./effects-toast.ts";
export {
  type AttributeSlotBinding,
  defineKumikiElement,
  type KumikiElementOptions,
} from "./element.ts";
export { beginEnvReplay, withEnvReplay } from "./env-replay.ts";
export {
  type BindWrite,
  createEpisodeLogger,
  type DeferredEmit,
  type Episode,
  type EpisodeLocalStorage,
  type EpisodeLogger,
  type EpisodeLoggerOptions,
  type EpisodeStatus,
  type EpisodeStep,
  type EpisodeTrigger,
  isUnhandledPanic,
  type PanicStep,
  type SlotDiff,
} from "./episode.ts";
export type { JoinedWrite } from "./joined-writes.ts";
export { navigateFault } from "./navigate-check.ts";
export { RUNTIME_OVERLAY_SELECTORS, TOAST_STACK_SELECTOR } from "./overlays.ts";
export { routing } from "./router.ts";
export {
  partialMatch,
  readDottedPath,
  showValue,
  stateMismatches,
  textMismatches,
} from "./scenario/expect.ts";
export {
  type Action,
  BROWSER_ACTION_KEYS,
  BROWSER_EXPECT_KEYS,
  type BrowserAction,
  type BrowserExpect,
  describeAction,
  type EffectScript,
  type Expect,
  HEADLESS_ACTION_KEYS,
  HEADLESS_EXPECT_KEYS,
  type ScenarioStep,
  type ScenarioTier,
  type StepOutcome,
  validateScenario,
} from "./scenario/vocabulary.ts";
export {
  describeCaughtPanic,
  runScenario,
  type Scenario,
  type ScenarioReport,
  type StepResult,
} from "./scenario.ts";
export {
  describeDiagnostic,
  SMOKE_CONTENT_SELECTORS,
  type SmokeDiagnostic,
  type SmokeIssue,
  type SmokeOptions,
  type SmokePhase,
  type SmokeReport,
  smoke,
} from "./smoke.ts";
export {
  type RenderedSnapshot,
  type RenderToStringOptions,
  type RenderToStringResult,
  renderToString,
} from "./ssr.ts";
export { renderTileToString } from "./ssr-render.ts";
export type { KeyKind, ShowShape } from "./stdlib.ts";
export {
  ConstraintRefusal,
  constraintFault,
  type InvalidControl,
  readInvalidControls,
  SubmitRefusal,
  submitFault,
} from "./submit-check.ts";
export {
  _stdlibTest,
  type EnvDrift,
  type EpisodeLogEntry,
  type EpisodeMockPolicy,
  type GenDesc,
  type RecordedRenderPanic,
  type ReplayApp,
  type ReplayEvent,
  type ReplayObserver,
  type ReplayReport,
  replayEpisodes,
  reportText,
  type TestResult,
} from "./testkit.ts";
export { levenshtein, nearestName, nearestNames } from "./text-distance.ts";
export { collectionPatchers, collectionTiles } from "./tiles-collection.ts";
export { inputPatchers, inputTiles } from "./tiles-input.ts";
export { layoutPatchers, layoutTiles } from "./tiles-layout.ts";
export { mediaPatchers, mediaTiles } from "./tiles-media.ts";
export { overlayPatchers, overlayTiles } from "./tiles-overlay.ts";
export { statusPatchers, statusTiles } from "./tiles-status.ts";
export { textPatchers, textTiles } from "./tiles-text.ts";

/** Every built-in tile renderer, keyed by `TileNode["kind"]`. */
const allTiles: TileRenderers = {
  ...layoutTiles,
  ...textTiles,
  ...inputTiles,
  ...collectionTiles,
  ...overlayTiles,
  ...mediaTiles,
  ...statusTiles,
};

const allTilePatchers: TilePatchers = {
  ...layoutPatchers,
  ...textPatchers,
  ...inputPatchers,
  ...collectionPatchers,
  ...overlayPatchers,
  ...mediaPatchers,
  ...statusPatchers,
};

const coreParts: CoreParts = {
  startEffects,
  createNavigation,
  startAutoFocus,
  motion,
  applyStateStyles,
  theming,
  applyAppMeta,
  titlePages,
  reportRejectedBatch,
  reconcileKeyed,
  listenPageEvents,
  trackTileEvents,
  routeEvents,
};

/** `mount` for a host that brings its own tiles, routing and effect installers. */
export function mountCore(
  app: AppShape,
  target: HTMLElement,
  options: MountOptions = {},
): MountHandle {
  return mountParts(app, target, { ...options, ...coreParts });
}

export function mount(app: AppShape, target: HTMLElement, options: MountOptions = {}): MountHandle {
  return mountCore(app, target, {
    ...options,
    hostTileKinds: options.hostTileKinds ?? Object.keys(options.tiles ?? {}),
    tiles: options.tiles ? { ...allTiles, ...options.tiles } : allTiles,
    tilePatchers: options.tilePatchers
      ? { ...allTilePatchers, ...options.tilePatchers }
      : allTilePatchers,
    routing: options.routing ?? routing,
    builtins: [installToast, installConfirm, ...(options.builtins ?? [])],
  });
}

export function hydrate(
  app: AppShape,
  target: HTMLElement,
  rendered: Pick<RenderToStringResult, "snapshot" | "bootstrapEpisode">,
  options: MountOptions = {},
): MountHandle {
  if (rendered?.snapshot?.kumiki !== 1) {
    return mount(app, target, { ...options, served: true });
  }
  return mount(app, target, {
    ...options,
    ssrSnapshot: rendered.snapshot.slots,
    bootstrapEpisode: rendered.bootstrapEpisode,
    hydrate: true,
  });
}

const stdlib = { ..._stdlibCore, ..._stdlibTest };
export const _stdlib: Omit<typeof _stdlibCore, keyof typeof _stdlibTest> & typeof _stdlibTest =
  stdlib;
// Spread members get no excess-property check: a third spread in `stdlib` fails here instead of
// leaving the declared type behind the value.
_stdlib satisfies typeof stdlib;

export const builtinEffects: {
  storageRead: typeof storageRead;
  storageWrite: typeof storageWrite;
  storageClear: typeof storageClear;
  sessionRead: typeof sessionRead;
  sessionWrite: typeof sessionWrite;
  sessionClear: typeof sessionClear;
  httpFetch: typeof httpFetch;
  indexedRead: typeof indexedRead;
  indexedWrite: typeof indexedWrite;
  indexedDelete: typeof indexedDelete;
  indexedQuery: typeof indexedQuery;
} = {
  storageRead,
  storageWrite,
  storageClear,
  sessionRead,
  sessionWrite,
  sessionClear,
  httpFetch,
  indexedRead,
  indexedWrite,
  indexedDelete,
  indexedQuery,
};

import {
  type AppRuntime,
  type AppShape,
  catchUp,
  configuresApp,
  isAway,
  letGoOfAway,
  type MountHandle,
  type MountOptions,
  mountCore as mountParts,
} from "./core.ts";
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
import { coreParts, fullRuntime } from "./full-runtime.ts";
import { tellMissingParts } from "./missing-parts.ts";
import type { RenderToStringResult } from "./ssr.ts";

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
  type AppRuntime,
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
export { httpFetch, type RequestTarget, requestUrl } from "./effects-http.ts";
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
  type PanicReport,
  type PanicStep,
  type SlotDiff,
  type VolatileValues,
} from "./episode.ts";
export type { JoinedWrite } from "./joined-writes.ts";
export { navigateFault } from "./navigate-check.ts";
export { RUNTIME_OVERLAY_SELECTORS, TOAST_STACK_SELECTOR } from "./overlays.ts";
export { linkTarget, routing } from "./router.ts";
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
export { _stdlib } from "./stdlib-full.ts";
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

/** `mount` for a host that brings its own tiles, routing and effect installers. */
export function mountCore(
  app: AppShape,
  target: HTMLElement,
  options: MountOptions = {},
): MountHandle {
  return mountParts(app, target, { ...options, ...coreParts });
}

/**
 * `false` in the build of a page whose apps all carry their runtime, as the ones the Vite plugin
 * compiles do, which leaves the full one out of it. Anywhere else nothing defines it.
 */
declare const __KUMIKI_FULL_RUNTIME__: boolean;

function runtimeOf(app: AppShape): AppRuntime {
  if (app.runtime) return app.runtime;
  if (typeof __KUMIKI_FULL_RUNTIME__ === "undefined" || __KUMIKI_FULL_RUNTIME__) return fullRuntime;
  throw new Error(
    "mount: this app carries no `runtime`, and this build has only the parts its compiled apps carry. Define `__KUMIKI_FULL_RUNTIME__` as `true` in the bundler's configuration to mount it with every part.",
  );
}

export function mount(app: AppShape, target: HTMLElement, options: MountOptions = {}): MountHandle {
  const { mountCore, tiles, tilePatchers, builtins = [], ...parts } = runtimeOf(app);
  const given = { ...options, ...parts };
  // What only the mount that starts an app can say has it started, where nothing in the page shows it.
  if (isAway(app) && configuresApp(options)) letGoOfAway(app);
  const handle = mountCore(app, target, {
    ...given,
    ...(options.tiles || options.tilePatchers ? { onTile: tellMissingParts(given) } : {}),
    hostTileKinds: options.hostTileKinds ?? Object.keys(options.tiles ?? {}),
    tiles: options.tiles ? { ...tiles, ...options.tiles } : tiles,
    tilePatchers: options.tilePatchers
      ? { ...tilePatchers, ...options.tilePatchers }
      : tilePatchers,
    ...(options.routing ? { routing: options.routing } : {}),
    builtins: [...builtins, ...(options.builtins ?? [])],
  });
  catchUp(app);
  return handle;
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

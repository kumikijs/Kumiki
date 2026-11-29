export { HEADLESS_ACTION_KEYS } from "@kumikijs/runtime";
export { type CheckScope, filterByScope } from "./commands/check.ts";
export { type DevCmdOptions, devCmd, startDevServer } from "./dev.ts";
export { formatDiagnostic } from "./diagnostic.ts";
export {
  type AutoPatch,
  applyFixPlan,
  type CompilePatch,
  type FixApplyResult,
  type FixFromTestOutcome,
  type FixPlan,
  fixCmd,
  fixFromTest,
  type GateVerdict,
  gateComposed,
  iterStringLiterals,
  planFix,
  planFixes,
  planFixesExplained,
  planTestPatch,
  planTestPatchExplained,
  runFixFromTest,
  type SkipReason,
  type TestPatchBlock,
} from "./fix.ts";
export {
  clearStorage,
  type HttpFixture,
  type HttpResponseFixture,
  httpRequests,
  installTestDoubles,
  readHttpFixture,
  useHttpFixture,
} from "./harness.ts";
export { type LoadedApp, loadApp } from "./load.ts";
export {
  addDef,
  CASCADE_HELP,
  type DefSpec,
  describeEdit,
  describeSkipped,
  type EditReport,
  editDef,
  episodeLogPathFor,
  lockDef,
  type OpLogEntry,
  type OpLogOptions,
  patchApplyFile,
  patchRevert,
  type RemovedNames,
  readOpLog,
  removeDef,
  renameDef,
  replaceDef,
  type SkippedOpLogLine,
  UnreadableLockFileError,
  unlockDef,
  viewHash,
  viewHistory,
} from "./mutate.ts";
export {
  type Coverage,
  runCmd,
  runScenarioSource,
  runTests,
  smokeCmd,
  smokeFile,
  smokeSource,
  type TestReport,
  testCmd,
  testFile,
} from "./smoke.ts";
export {
  directDeps,
  findReferences,
  LAYERS,
  listDefs,
  load,
  requireSourceFile,
  type Store,
  viewDef,
  viewWithDeps,
} from "./store.ts";
export { plural } from "./text.ts";

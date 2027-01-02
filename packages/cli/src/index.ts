export { describeCaughtPanic, HEADLESS_ACTION_KEYS, reportText } from "@kumikijs/runtime";
export { type BuildOptions, type BuildReport, buildFile } from "./commands/build.ts";
export { type CheckScope, filterByScope } from "./commands/check.ts";
export { type DevCmdOptions, devCmd, startDevServer } from "./dev.ts";
export { formatDiagnostic, type ProgramDiagnostic } from "./diagnostic.ts";
export { type DocRoots, docRoots } from "./docs-roots.ts";
export {
  type AutoPatch,
  advisoryRepairs,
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
  atPageRoot,
  clearStorage,
  type HttpFixture,
  type HttpResponseFixture,
  httpRequests,
  installTestDoubles,
  readHttpFixture,
  useHttpFixture,
} from "./harness.ts";
export { type Coverage, type LoadedApp, loadApp } from "./load.ts";
export {
  addDef,
  type BundleReport,
  CASCADE_HELP,
  type DefSpec,
  describeBundle,
  describeEdit,
  describeRevert,
  describeSkipped,
  type EditReport,
  editDef,
  episodeLogPathFor,
  lockDef,
  type OpLogEntry,
  type OpLogOptions,
  type PlacedError,
  patchApply,
  patchApplyFile,
  patchRevert,
  patchRevertAll,
  type RemovedNames,
  type RevertAllReport,
  type RevertReport,
  readOpLog,
  removeDef,
  removeDefs,
  renameDef,
  replaceDef,
  type SkippedOpLogLine,
  UnreadableLockFileError,
  unlockDef,
  viewHash,
  viewHistory,
} from "./mutate.ts";
export { type DeclaredVerb, declaredCli } from "./program.ts";
export { describeScenario, PAGE_TEXT_LIMIT } from "./scenario-trace.ts";
export {
  listSkills,
  missingSkills,
  readSkill,
  type Skill,
  skillsListing,
  unknownSkill,
} from "./skills.ts";
export {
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
  explain,
  missingCatalog,
  missingSpec,
  readSpec,
  type SpecAnswer,
  searchSpec,
  specDocs,
  specListing,
  specPages,
  unexplained,
} from "./spec.ts";
export {
  directDeps,
  findReferences,
  LAYERS,
  linesInFile,
  listDefs,
  load,
  requireSourceFile,
  type Store,
  viewDef,
  viewWithDeps,
} from "./store.ts";
export { plural } from "./text.ts";

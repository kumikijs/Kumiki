export { describeCaughtPanic, HEADLESS_ACTION_KEYS, reportText } from "@kumikijs/runtime";
export { servedUnder } from "./commands/_shared/base.ts";
export { type BuildOptions, type BuildReport, buildFile, describeBuild } from "./commands/build.ts";
export { type CheckScope, filterByScope } from "./commands/check.ts";
export { type DevCmdOptions, devCmd, startDevServer } from "./dev.ts";
export { formatDiagnostic, type ProgramDiagnostic } from "./diagnostic.ts";
export { type DocRoots, docRoots } from "./docs-roots.ts";
export {
  type AutoPatch,
  advisoryRepairs,
  applyFixPlan,
  type CompilePatch,
  describePatch,
  type FixApplyResult,
  type FixBlock,
  type FixFromTestOutcome,
  type FixPlan,
  fixCmd,
  fixFromTest,
  type GateVerdict,
  gateComposed,
  iterStringLiterals,
  type PlacedPatch,
  planFix,
  planFixes,
  planFixesExplained,
  planTestPatch,
  planTestPatchExplained,
  proposalLines,
  type RefusedRepair,
  type RefusedTestPatch,
  refusalLines,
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
  opLogPath,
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
  type WriteOptions,
} from "./mutate.ts";
export { type DeclaredVerb, declaredCli } from "./program.ts";
export { providerProblems } from "./providers.ts";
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
  NoPageError,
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
export { type SmokeRun, type SmokeSurface, smokeLines } from "./smoke-report.ts";
export type { SourceChange } from "./source-changes.ts";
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
  type DefEntry,
  definitionsWithDeps,
  describeFault,
  directDeps,
  type Entry,
  findEntry,
  findReferences,
  LAYERS,
  labelOf,
  linesInFile,
  listDefs,
  load,
  MAY_REFER,
  type Mention,
  mentionsOf,
  requireSourceFile,
  type Store,
  type UnreadEntry,
  type ViewedDefinition,
  viewDef,
  viewedErrors,
  viewWithDeps,
} from "./store.ts";
export { plural } from "./text.ts";
export { packageVersion } from "./version.ts";

export { type BundleReport, patchApply, patchApplyFile } from "./mutate/bundle.ts";
export {
  describeBundle,
  describeEdit,
  describeRevert,
  type EditReport,
  type RemovedNames,
  type RevertAllReport,
  type RevertReport,
} from "./mutate/edit-report.ts";
export { viewHash } from "./mutate/hash.ts";
export { patchRevert, patchRevertAll, viewHistory } from "./mutate/history.ts";
export {
  lockDef,
  lockPatternProblem,
  UnreadableLockFileError,
  unlockDef,
} from "./mutate/locks.ts";
export {
  type DefSpec,
  describeSkipped,
  newId,
  type OpLogEntry,
  type OpLogOptions,
  opLogPath,
  readOpLog,
  type SkippedOpLogLine,
  type WriteOptions,
} from "./mutate/op-log.ts";
export {
  addDef,
  CASCADE_HELP,
  editDef,
  removeDef,
  removeDefs,
  renameDef,
  replaceDef,
} from "./mutate/verbs.ts";
export type { PlacedError } from "./mutate/write-errors.ts";

export function episodeLogPathFor(path: string): string {
  return `${path}.kumiki-episodes.jsonl`;
}

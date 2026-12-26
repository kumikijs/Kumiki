export { describeEdit, type EditReport, type RemovedNames } from "./mutate/edit-report.ts";
export { viewHash } from "./mutate/hash.ts";
export { patchRevert, viewHistory } from "./mutate/history.ts";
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
  readOpLog,
  type SkippedOpLogLine,
} from "./mutate/op-log.ts";
export {
  addDef,
  CASCADE_HELP,
  editDef,
  patchApplyFile,
  removeDef,
  removeDefs,
  renameDef,
  replaceDef,
} from "./mutate/verbs.ts";

export function episodeLogPathFor(path: string): string {
  return `${path}.kumiki-episodes.jsonl`;
}

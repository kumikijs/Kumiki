import type { BundleReport } from "./bundle.ts";
import type { Committed } from "./commit.ts";
import { errorLines, type PlacedError } from "./write-errors.ts";

/** The definitions one remove takes, by qualified name. */
export type RemovedNames = readonly [string, ...string[]];

type EditDetails = {
  add: {
    /** The path of the program, when the edit is the one that began it. */
    began?: string;
  };
  replace: {
    /** The clauses and type parameters the new body left out. */
    dropped: readonly string[];
  };
  edit: unknown;
  rename: { newName: string };
  remove: {
    /** Every definition removed: the ones asked for, then the ones the cascade took. */
    removed: RemovedNames;
    cascaded: readonly string[];
  };
};

/**
 * What an edit did, as the function that made it returns it. `describeEdit` words it; a caller that
 * wants only the op's id reads `opId`.
 */
export type EditReport<Op extends keyof EditDetails = keyof EditDetails> = {
  [K in Op]: {
    op: K;
    /** The definition as the edit was given it: a rename's is the old name. */
    qname: string;
  } & Committed &
    EditDetails[K];
}[Op];

/** The report as `kumiki` and the MCP tools print it. */
export function describeEdit(report: EditReport): string {
  return [describeOp(report), ...errorLines("already there", report.remaining)].join("\n");
}

/** What reverting an op did: the op it is itself, and the errors it leaves. */
export type RevertReport = Committed & { reverted: string };

/** What reverting several ops did: the op logged for each one it undid, and the errors they leave. */
export type RevertAllReport = {
  reverts: readonly Pick<RevertReport, "reverted" | "opId">[];
  remaining: readonly PlacedError[];
};

/** The report of a revert as `kumiki` prints it. */
export const describeRevert = ({ reverts, remaining }: RevertAllReport): string =>
  [
    ...reverts.map(({ reverted, opId }) => `reverted ${reverted}  (${opId})`),
    ...errorLines("already there", remaining),
  ].join("\n");

/** What a bundle did, as `kumiki` and the MCP tools print it. */
export function describeBundle({ edits, remaining, ...bundle }: BundleReport): string {
  return [
    `applied ${edits.length} ops: ${edits.map((e) => e.opId).join(", ")}`,
    ...beganLine(bundle),
    // One with nothing to say beside its id has been named by it.
    ...edits.map(describeOp).filter((said) => said.includes("\n")),
    ...errorLines("already there", remaining),
  ].join("\n");
}

// Said, as a misspelt path begins a program too.
const beganLine = ({ began }: { began?: string }): string[] =>
  began === undefined ? [] : [`  began the program ${began}`];

function describeOp(report: EditReport): string {
  const opIdSuffix = `  (${report.opId})`;
  switch (report.op) {
    case "add":
      return [`added ${report.qname}${opIdSuffix}`, ...beganLine(report)].join("\n");
    case "replace":
      return [
        `replaced ${report.qname}${opIdSuffix}`,
        ...report.dropped.map((item) => `  dropped ${item}`),
      ].join("\n");
    case "edit":
      return `edited ${report.qname}${opIdSuffix}`;
    case "rename":
      return `renamed ${report.qname} -> ${report.newName}${opIdSuffix}`;
    case "remove": {
      const requested = report.removed.filter((q) => !report.cascaded.includes(q));
      return [
        `removed ${requested.join(", ")}${opIdSuffix}`,
        ...report.cascaded.map((q) => `  cascaded ${q}`),
      ].join("\n");
    }
  }
}

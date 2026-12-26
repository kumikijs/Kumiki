/** The definitions one remove takes, by qualified name. */
export type RemovedNames = readonly [string, ...string[]];

type EditDetails = {
  add: unknown;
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
    /** The op's `op-id` in the op log. */
    opId: string;
  } & EditDetails[K];
}[Op];

/** The report as `kumiki` and the MCP tools print it. */
export function describeEdit(report: EditReport): string {
  const opIdSuffix = `  (${report.opId})`;
  switch (report.op) {
    case "add":
      return `added ${report.qname}${opIdSuffix}`;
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

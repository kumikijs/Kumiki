import type { LeftOutField } from "../ast.ts";

/** What a record holds in a field that is left out, where `query` is its `query`, in JavaScript. */
export const leftOutJs = (field: LeftOutField, query = "{}"): string =>
  field === "headers"
    ? "{}"
    : `Object.fromEntries(Object.entries(${query}).map(([k, v]) => [k, [v]]))`;

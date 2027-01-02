import type { ParsedRoute } from "../core/types.ts";

/** `seed` with what its `query` and its `query-all` say of each other where it gives one of them. */
export function withBothQueries(seed: Partial<ParsedRoute>): Partial<ParsedRoute> {
  const { query, "query-all": all } = seed;
  if (query && !all) {
    const each = Object.entries(query).map(([k, v]) => [k, [v]] as const);
    return { ...seed, "query-all": Object.fromEntries(each) };
  }
  if (all && !query) {
    const last = Object.entries(all).flatMap(([k, vs]) => vs.slice(-1).map((v) => [k, v] as const));
    return { ...seed, query: Object.fromEntries(last) };
  }
  return seed;
}

/** The `query-all` of a route that gives `query`, a JavaScript expression, alone. */
export const queryAllJs = (query: string): string =>
  `Object.fromEntries(Object.entries(${query}).map(([k, v]) => [k, [v]]))`;

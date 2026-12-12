type FixtureResponse = {
  status?: number;
  json?: unknown;
  text?: string;
  headers?: Record<string, string>;
};
export type HttpFixture = Record<string, FixtureResponse | FixtureResponse[]>;
/** How far each queue of a fixture has been read, by its key. */
export type FixtureCursors = Record<string, number>;
export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * A `fetch` that answers from `fixture` as a backend would, by method and path. It advances
 * `cursors` as it walks a queue, so a page can carry on from where the server pass stopped.
 * Serialized into the preview iframe with Function#toString, so it must not close over anything.
 */
export function fixtureFetch(
  fixture: HttpFixture,
  latencyMs: number,
  cursors: FixtureCursors = {},
): FetchLike {
  const next = (key: string): FixtureResponse | undefined => {
    const entry = fixture[key];
    if (!Array.isArray(entry)) return entry;
    const at = cursors[key] ?? 0;
    cursors[key] = at + 1;
    return entry[Math.min(at, entry.length - 1)];
  };
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const target = new URL(url, "http://localhost/");
    const withQuery = `${method} ${target.pathname}${target.search}`;
    const key = withQuery in fixture ? withQuery : `${method} ${target.pathname}`;
    await new Promise((resolve) => setTimeout(resolve, latencyMs));
    const found = next(key);
    if (!found) {
      // The runtime reports a failed response by its statusText, so the miss has to be named there.
      const miss = `no demo response for ${withQuery}`;
      console.error(miss);
      return new Response(miss, { status: 404, statusText: miss });
    }
    const status = found.status ?? 200;
    const body = found.json !== undefined ? JSON.stringify(found.json) : (found.text ?? "");
    const headers = new Headers(found.headers);
    if (found.json !== undefined) headers.set("content-type", "application/json");
    // The Response constructor throws on a 204 or 205 that carries any body, even an empty string.
    return new Response(status === 204 || status === 205 ? null : body, { status, headers });
  };
}

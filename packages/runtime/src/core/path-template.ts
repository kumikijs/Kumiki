/** `text` percent-encoded as one path segment; half of a surrogate pair, which has no encoding, as U+FFFD. */
export function percentEncoded(text: string): string {
  return encodeURIComponent(text.replace(/\p{Surrogate}/gu, "\uFFFD"));
}

/**
 * `template` with each `{name}` that `params` holds filled by its value, encoded so that it stays
 * within the one path segment or query value it is written in. Any other is left as written.
 */
export function fillNames(template: string, params: Record<string, string>): string {
  return template.replace(/\{([^{}]+)\}/g, (written, name: string) =>
    Object.hasOwn(params, name) ? percentEncoded(String(params[name])) : written,
  );
}

/** `url` with `query` after the query string it already has, in front of its fragment. */
export function withQuery(url: string, query: Record<string, string> = {}): string {
  const qs = new URLSearchParams(query).toString();
  if (!qs) return url;
  const hash = url.indexOf("#");
  const path = hash < 0 ? url : url.slice(0, hash);
  const fragment = hash < 0 ? "" : url.slice(hash);
  const sep = !path.includes("?") ? "?" : path.endsWith("?") || path.endsWith("&") ? "" : "&";
  return path + sep + qs + fragment;
}

/**
 * One write of a run of typing as its `bind` step carries it: the value, or, for text that follows
 * text, what the write put in place of the `cut` characters at `at`. Whole values would make the
 * log of a long text grow with the square of its length.
 */
export type JoinedWrite = { value: unknown } | { at: number; cut?: number; put?: string };

/** The write of `value` that follows a write of `previous`. */
export function joinedWrite(value: unknown, previous: unknown): JoinedWrite {
  if (typeof value !== "string" || typeof previous !== "string") return { value };
  const shorter = Math.min(value.length, previous.length);
  let at = 0;
  while (at < shorter && value[at] === previous[at]) at++;
  let tail = 0;
  while (tail < shorter - at && value.at(-1 - tail) === previous.at(-1 - tail)) tail++;
  const cut = previous.length - at - tail;
  const put = value.slice(at, value.length - tail);
  return { at, ...(cut > 0 ? { cut } : {}), ...(put !== "" ? { put } : {}) };
}

/** The value each of `writes` wrote, in order. */
export function writtenValues(writes: readonly JoinedWrite[]): unknown[] {
  let last: unknown;
  return writes.map((w) => {
    if ("value" in w) last = w.value;
    else {
      const text = String(last);
      last = text.slice(0, w.at) + (w.put ?? "") + text.slice(w.at + (w.cut ?? 0));
    }
    return last;
  });
}

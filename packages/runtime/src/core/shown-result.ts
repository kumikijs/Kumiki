/** The most characters of an answer's text that `shownResult` keeps before cutting it with `…`. */
const SHOWN_MAX = 200;

// The likeliest such answer is a payload or a function left unwrapped, so its text is cut short:
// the message reaches the page and the console. It is cut between characters, never inside one.
export function shownResult(v: unknown): string {
  if (v instanceof Error) return String(v);
  const chars = Array.from(writtenOut(v));
  return chars.length > SHOWN_MAX ? `${chars.slice(0, SHOWN_MAX).join("")}…` : chars.join("");
}

function writtenOut(v: unknown): string {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    // `JSON.stringify` throws on a cycle or a BigInt, and `String` on an object with no prototype.
    try {
      return String(v);
    } catch {
      return Object.prototype.toString.call(v);
    }
  }
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function plural(n: number): string {
  return `${n} warning${n === 1 ? "" : "s"}`;
}

// A name ends before a `-` that no more of it follows.
export const IDENTIFIER: RegExp = /[A-Za-z_](?:-*[A-Za-z0-9_])*/g;

/** Every word of `text` that is spelled as a name. */
export const namesIn = (text: string): readonly string[] => text.match(IDENTIFIER) ?? [];

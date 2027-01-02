import { DESCRIPTION, ICON, OG_IMAGE, writeTag } from "./head-tags.ts";
import type { AppShape } from "./types.ts";

export function applyAppMeta({ meta }: AppShape): void {
  if (!meta || typeof document === "undefined") return;
  if (meta.title !== undefined) document.title = meta.title;
  for (const [tag, text] of [
    [DESCRIPTION, meta.description],
    [OG_IMAGE, meta.ogImage],
    [ICON, meta.favicon],
  ] as const) {
    if (text !== undefined) writeTag(tag, text);
  }
  // The language and the direction of a page that has them are its host's to say.
  const page = document.documentElement;
  if (meta.lang) page.lang ||= meta.lang;
  if (meta.dir) page.dir ||= meta.dir;
}

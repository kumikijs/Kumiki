import type { Program } from "@kumikijs/compiler";
import { headTags, type PageMeta } from "@kumikijs/runtime/head-html";

/** What `program` says of its page in `app.meta`. */
export const metaOf = ({ defs }: Program): PageMeta =>
  defs.find((def) => def.kind === "AppDef")?.meta ?? {};

/** The `<html>` tag of a page that says `meta` of itself, which is in English until it says. */
export const htmlTag = ({ lang = "en", dir }: PageMeta): string =>
  `<html lang="${lang}"${dir === undefined ? "" : ` dir="${dir}"`}>`;

/** The tags of its `<head>`, a line for each. One that has no title is called `untitled`. */
export function headLines(meta: PageMeta, untitled: string): string {
  const title = meta.title === undefined ? [`<title>${untitled}</title>`] : [];
  return [...title, ...headTags(meta)].join("\n  ");
}

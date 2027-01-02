import {
  CANONICAL,
  DESCRIPTION,
  type HeadTag,
  ICON,
  OG_IMAGE,
  type PageMeta,
} from "./core/head-tags.ts";
import { escapeAttr, escapeText } from "./ssr-render/html.ts";

export type { PageMeta } from "./core/head-tags.ts";

/** Read where a page is shared, and by nothing in the page, so no mount keeps it up to date. */
const OG_TITLE: HeadTag = { tag: "meta", known: ["property", "og:title"], holds: "content" };

/**
 * The tags for the `<head>` of a page that says `meta` of itself, each as HTML. What reads them for
 * a preview of the page runs no script, so they are to be in the page as it is served.
 */
export function headTags(meta: PageMeta): string[] {
  const { title, description, ogImage, canonical, favicon } = meta;
  const said: ReadonlyArray<readonly [HeadTag, string | undefined]> = [
    [DESCRIPTION, description],
    [OG_TITLE, title],
    [OG_IMAGE, ogImage],
    [CANONICAL, canonical],
    [ICON, favicon],
  ];
  return [
    ...(title === undefined ? [] : [`<title>${escapeText(title)}</title>`]),
    ...said.flatMap(
      ([
        {
          tag,
          known: [attr, value],
          holds,
        },
        text,
      ]) =>
        text === undefined ? [] : [`<${tag} ${attr}="${value}" ${holds}="${escapeAttr(text)}">`],
    ),
  ];
}

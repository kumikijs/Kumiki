import type { AppMeta } from "./types.ts";

/** What a page says of itself: what its app says, and what the `page` it shows says over that. */
export type PageMeta = { [Field in keyof AppMeta]: AppMeta[Field] | undefined } & {
  canonical?: string | undefined;
};

/** A tag of the `<head>` that says one thing of the page, in its attribute `holds`. */
export type HeadTag = {
  readonly tag: "meta" | "link";
  /** The attribute it is known by, and its value. */
  readonly known: readonly [attr: string, value: string];
  readonly holds: "content" | "href";
};

export const DESCRIPTION: HeadTag = {
  tag: "meta",
  known: ["name", "description"],
  holds: "content",
};
export const OG_IMAGE: HeadTag = {
  tag: "meta",
  known: ["property", "og:image"],
  holds: "content",
};
export const CANONICAL: HeadTag = { tag: "link", known: ["rel", "canonical"], holds: "href" };
export const ICON: HeadTag = { tag: "link", known: ["rel", "icon"], holds: "href" };

const inPage = ({ tag, known: [attr, value] }: HeadTag): Element | null =>
  document.head.querySelector(`${tag}[${attr}="${value}"]`);

export const readTag = (tag: HeadTag): string | undefined =>
  inPage(tag)?.getAttribute(tag.holds) ?? undefined;

/** Has the page's tag say `text`, making one where there is none. `undefined` takes the tag away. */
export function writeTag(tag: HeadTag, text: string | undefined): void {
  let el = inPage(tag);
  if (text === undefined) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement(tag.tag);
    el.setAttribute(...tag.known);
    document.head.append(el);
  }
  el.setAttribute(tag.holds, text);
}

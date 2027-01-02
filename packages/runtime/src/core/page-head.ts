import {
  CANONICAL,
  DESCRIPTION,
  type HeadTag,
  OG_IMAGE,
  type PageMeta,
  readTag,
  writeTag,
} from "./head-tags.ts";
import { attrValue } from "./style.ts";
import type { AppShape, TileNode, TileProps } from "./types.ts";

type Tree = {
  kind: TileNode["kind"];
  props?: TileProps;
  children?: ReadonlyArray<TileNode | null>;
};

/** What a `page` may say of itself, by the prop it says it in. */
type PageProp = "title" | "description" | "og_image" | "canonical";

/** What the innermost `page` in `tree` that has `prop` says: a sub-route's page speaks for the document over the layout around it. */
function saidIn(tree: Tree, prop: PageProp): string | undefined {
  for (const child of tree.children ?? []) {
    const said = child && saidIn(child, prop);
    if (said) return said;
  }
  const said = tree.kind === "page" ? attrValue(tree.props?.[prop]) : undefined;
  return said === undefined ? undefined : String(said);
}

/** What the page says of itself while `app` shows `tree`. */
export function pageMeta({ meta }: AppShape, tree: TileNode): PageMeta {
  return {
    ...meta,
    title: saidIn(tree, "title") ?? meta?.title,
    description: saidIn(tree, "description") ?? meta?.description,
    ogImage: saidIn(tree, "og_image") ?? meta?.ogImage,
    canonical: saidIn(tree, "canonical"),
  };
}

/** One writing of a place: what it reads since, and what it read before. */
type Writing = { written: string | undefined; before: string | undefined };

/** Where the document says one thing of itself. */
type Place = {
  /** Those in force of every app on the page, the latest last. */
  readonly writings: Writing[];
  read(): string | undefined;
  write(text: string | undefined): void;
};

/** Takes `writing` back, and answers what `place` says without it. */
function without(place: Place, writing: Writing): string | undefined {
  const { writings } = place;
  const at = writings.indexOf(writing);
  writings.splice(at, 1);
  const now = place.read();
  const next = writings[at];
  if (!next) return now === writing.written ? writing.before : now;
  // An app that wrote the place over this one, and outlives it.
  if (next.before === writing.written) next.before = writing.before;
  return now;
}

type FollowPages = (app: AppShape, served: boolean) => (tree: TileNode | null) => void;

/**
 * Has `place` say what `said` finds for each tree it is told of, and what it said before for none,
 * whichever of the apps on a page goes first.
 * `served` is whether the server wrote the page, and so may have written the place after it.
 */
function follow(
  place: Place,
  said: (tree: TileNode) => string | undefined,
  served: boolean,
): (tree: TileNode | null) => void {
  let own: string | undefined;
  let writing: Writing | undefined;
  let handedOver = served;
  return (tree) => {
    const text = tree ? said(tree) : undefined;
    const servers = handedOver;
    handedOver = false;
    // Written only on a change, so what the host writes meanwhile stays until the page's own does.
    if (text === own) return;
    own = text;
    const before = writing ? without(place, writing) : place.read();
    writing = undefined;
    place.write(text ?? before);
    if (text === undefined) return;
    const written = place.read();
    writing = { written, before: servers && before === written ? undefined : before };
    place.writings.push(writing);
  };
}

const TITLE: Place = {
  writings: [],
  read: () => document.title,
  write: (title) => {
    document.title = title ?? "";
  },
};

/** Names the document after the page that is shown. */
export const titlePages: FollowPages = (app, served) =>
  follow(TITLE, (tree) => saidIn(tree, "title") ?? app.meta?.title, served);

const DESCRIBED: ReadonlyArray<{
  field: "description" | "ogImage" | "canonical";
  tag: HeadTag;
  writings: Writing[];
}> = [
  { field: "description", tag: DESCRIPTION, writings: [] },
  { field: "ogImage", tag: OG_IMAGE, writings: [] },
  { field: "canonical", tag: CANONICAL, writings: [] },
];

/** Names the document after the page that is shown, and has its `<head>` describe that one. */
export const describePages: FollowPages = (app, served) => {
  const each = [
    titlePages(app, served),
    ...DESCRIBED.map(({ field, tag, writings }) =>
      follow(
        { writings, read: () => readTag(tag), write: (text) => writeTag(tag, text) },
        (tree) => pageMeta(app, tree)[field],
        served,
      ),
    ),
  ];
  return (tree) => {
    for (const tell of each) tell(tree);
  };
};

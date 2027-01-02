import {
  CANONICAL,
  DESCRIPTION,
  type HeadTag,
  ICON,
  OG_IMAGE,
  type PageMeta,
  readTag,
  writeTag,
} from "./head-tags.ts";
import { attrValue } from "./style.ts";
import type { AppMeta, AppShape, MountedApp, PageHead, TileNode, TileProps } from "./types.ts";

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

/**
 * Has `place` say what it is told, and what it said before when told nothing, whichever of the apps
 * on a page goes first.
 * `served` is whether the server wrote the page, and so may have written the place after it.
 */
function follow(place: Place, served: boolean): (text: string | undefined) => void {
  let own: string | undefined;
  let writing: Writing | undefined;
  let handedOver = served;
  return (text) => {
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

const tagPlace = (tag: HeadTag): Place => ({
  writings: [],
  read: () => readTag(tag),
  write: (text) => writeTag(tag, text),
});

const headPlaces = () =>
  ({
    title: {
      writings: [],
      read: () => document.title,
      write: (title = "") => {
        document.title = title;
      },
    },
    description: tagPlace(DESCRIPTION),
    ogImage: tagPlace(OG_IMAGE),
    canonical: tagPlace(CANONICAL),
    favicon: tagPlace(ICON),
  }) satisfies { [Field in keyof PageMeta]: Place };

let places: ReturnType<typeof headPlaces> | undefined;

const attrPlace = (el: HTMLElement, name: string): Place => ({
  writings: [],
  read: () => el.getAttribute(name) ?? undefined,
  write: (text) => (text === undefined ? el.removeAttribute(name) : el.setAttribute(name, text)),
});

const spokenIn = new WeakMap<HTMLElement, { readonly lang: Place; readonly dir: Place }>();

/** Has `el` say the language and the direction of `meta`, unless its host says others. Answers what takes them back. */
function speakIn(el: HTMLElement, meta: AppMeta): () => void {
  const said = spokenIn.get(el) ?? { lang: attrPlace(el, "lang"), dir: attrPlace(el, "dir") };
  spokenIn.set(el, said);
  const tell = (["lang", "dir"] as const).flatMap((name) => {
    const place = said[name];
    const now = place.read();
    const isHosts = now && !place.writings.some(({ written }) => written === now);
    if (!meta[name] || isHosts) return [];
    const say = follow(place, false);
    say(meta[name]);
    return say;
  });
  return () => {
    for (const say of tell) say(undefined);
  };
}

const showing =
  (says: (app: AppShape, tree: TileNode) => PageMeta): PageHead =>
  (app, hasPage, served) => {
    places ??= headPlaces();
    const head = hasPage
      ? Object.entries(places).map(
          ([field, place]) => [field as keyof PageMeta, follow(place, served)] as const,
        )
      : [];
    const speaking = new Map<HTMLElement, () => void>();
    return (tree) => {
      const said: PageMeta | undefined = tree ? says(app, tree) : tree === null ? app.meta : tree;
      for (const [field, tell] of head) tell(said?.[field]);
      const views = (app as Partial<MountedApp>)._views ?? [];
      const spoken =
        said && (hasPage ? [document.documentElement] : views.map(({ target }) => target));
      for (const [el, stop] of speaking) {
        if (spoken?.includes(el)) continue;
        speaking.delete(el);
        stop();
      }
      for (const el of spoken ?? []) {
        if (!speaking.has(el)) speaking.set(el, speakIn(el, app.meta ?? {}));
      }
    };
  };

/** Says what the app's `meta` does. */
export const showMeta: PageHead = (...host) => showing(({ meta = {} }) => meta)(...host);

/** Says what the app's `meta` does, and names the document after the page that is shown. */
export const titlePages: PageHead = (...host) =>
  showing((app, tree) => ({ ...app.meta, title: saidIn(tree, "title") ?? app.meta?.title }))(
    ...host,
  );

/** Says what the page that is shown does of itself, over the app's `meta`. */
export const describePages: PageHead = (...host) => showing(pageMeta)(...host);

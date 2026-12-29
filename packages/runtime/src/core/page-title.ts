import { attrValue } from "./style.ts";
import type { AppShape, TileNode, TileProps } from "./types.ts";

type Tree = {
  kind: TileNode["kind"];
  props?: TileProps;
  children?: ReadonlyArray<TileNode | null>;
};

/** The title of the innermost `page` in `tree` that has one: a sub-route's page names the document over the layout around it. */
function titleIn(tree: Tree): string | undefined {
  for (const child of tree.children ?? []) {
    const title = child && titleIn(child);
    if (title) return title;
  }
  const title = tree.kind === "page" ? attrValue(tree.props?.title) : undefined;
  return title === undefined ? undefined : String(title);
}

/** What the document is called while `app` shows `tree`: `undefined` where neither a page nor the app says. */
export function pageTitle(app: AppShape, tree: TileNode): string | undefined {
  return titleIn(tree) ?? app.meta?.title;
}

/** One naming of the document: what it reads since, and what it read before. */
type Naming = { written: string; before: string };

/** The namings in force of every app on the page, the latest last. */
const namings: Naming[] = [];

/** Takes `naming` back, and answers what the document is called without it. */
function without(naming: Naming): string {
  const at = namings.indexOf(naming);
  namings.splice(at, 1);
  const now = document.title;
  const next = namings[at];
  if (!next) return now === naming.written ? naming.before : now;
  // An app that named the document over this one, and outlives it.
  if (next.before === naming.written) next.before = naming.before;
  return now;
}

/**
 * Names the document after the page of each tree it is told of, and as it was before for none,
 * whichever of the apps on a page goes first.
 * `served` is whether the server wrote the page, and so may have named the document after it.
 */
export function titlePages(app: AppShape, served: boolean): (tree: TileNode | null) => void {
  let own: string | undefined;
  let naming: Naming | undefined;
  let handedOver = served;
  return (tree) => {
    const title = tree ? pageTitle(app, tree) : undefined;
    const servers = handedOver;
    handedOver = false;
    // Written only on a change, so a title the host set meanwhile stays until the page's own does.
    if (title === own) return;
    own = title;
    const before = naming ? without(naming) : document.title;
    naming = undefined;
    document.title = title ?? before;
    if (title === undefined) return;
    const written = document.title;
    naming = { written, before: servers && before === written ? "" : before };
    namings.push(naming);
  };
}

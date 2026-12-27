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

/**
 * Names the document after the page of each tree it is told of, and as it was before for none.
 * `served` is whether the server wrote the page, and so may have named the document after it.
 */
export function titlePages(app: AppShape, served: boolean): (tree: TileNode | null) => void {
  /** The title in force, and the text the document has read since it was written. */
  let own: string | undefined;
  let written = "";
  let untitled = "";
  let handedOver = served;
  return (tree) => {
    const title = tree ? pageTitle(app, tree) : undefined;
    const servers = handedOver;
    handedOver = false;
    // Written only on a change, so a title the host set meanwhile stays until the page's own does.
    if (title === own) return;
    const before = document.title;
    if (title === undefined) {
      if (before === written) document.title = untitled;
    } else {
      document.title = title;
      written = document.title;
      if (own === undefined) untitled = servers && before === written ? "" : before;
    }
    own = title;
  };
}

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

/** Names the document after the page of each tree it is told of, and as it was for none. */
export function titlePages(app: AppShape): (tree: TileNode | null) => void {
  const untitled = document.title;
  let shown = untitled;
  return (tree) => {
    const title = (tree && pageTitle(app, tree)) ?? untitled;
    // Written only on a change, so a title the host set meanwhile stays until the page's own does.
    if (title !== shown) document.title = title;
    shown = title;
  };
}

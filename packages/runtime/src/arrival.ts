// What a browser does with the user for a page that it loads, and for a fragment of one. For a move
// inside an app it does nothing.

import {
  type AppShape,
  type AppView,
  activeIn,
  LEAVING,
  type MountedApp,
  type ParsedRoute,
} from "./core.ts";
import { elementsAround, nodesOf } from "./tile-lookup.ts";

/**
 * Has the next Tab go on from the start of `el`, and a screen reader read on from there. `el` has
 * the focus from then on only if it takes any: a browser keeps the place of an element that had it.
 */
export function goOnFrom(el: HTMLElement): void {
  el.focus({ preventScroll: true });
  if (activeIn(el) === el) return;
  const written = el.getAttribute("tabindex");
  el.tabIndex = -1;
  const unseen: FocusOptions & { focusVisible: boolean } = {
    preventScroll: true,
    focusVisible: false,
  };
  el.focus(unseen);
  if (written === null) el.removeAttribute("tabindex");
  else el.setAttribute("tabindex", written);
}

type Seams = AppShape & Partial<Pick<MountedApp, "_announce" | "_views">>;

type Focused = { readonly view: AppView; readonly el: Element };

/** What in `app` has the focus. `null` is nothing in the whole page, `undefined` something else. */
function focusedIn({ _views: views = [] }: Seams): Focused | null | undefined {
  for (const view of views) {
    const el = activeIn(view.target);
    if (el && el !== document.body && view.target.contains(el)) return { view, el };
  }
  const { activeElement } = document;
  return activeElement === null || activeElement === document.body ? null : undefined;
}

/** What tells a control from another that is drawn in its element, where its tile does not. */
const nameOf = (el: Element): string =>
  JSON.stringify([
    ...["id", "aria-label", "data-kumiki-bind"].map((name) => el.getAttribute(name)),
    el.textContent,
  ]);

/** Which of the controls of the program `el` is. A row without a `key` may be of any of its list. */
function tileOf({ view, el }: Focused): string | undefined {
  const nodes = nodesOf(view, new Set(elementsAround(el, view.target)));
  const tile = nodes.at(-1);
  if (tile?.written === undefined || view.map.get(tile) !== el) return undefined;
  if (nodes.some(({ row }) => row !== undefined)) return undefined;
  return JSON.stringify([tile.written, ...nodes.flatMap(({ key }) => key ?? [])]);
}

/** The part of the path that is the parent's, where one of `pattern` has the page in its outlet. */
const parentPath = ({ path, pattern }: ParsedRoute): string =>
  path
    .split("/")
    .slice(0, pattern.split("/").length - 1)
    .join("/");

const isSeen = (el: Element): boolean =>
  !el.closest(`[${LEAVING}]`) && (el.checkVisibility?.({ visibilityProperty: true }) ?? true);

/**
 * Notes the page shown, which the move `how` from `from` to `to` leaves. What this returns is for
 * once the next one is drawn, and a `modal` it opens or closes has taken or given back the focus. It
 * has the page read aloud by its title, or else by its first heading, and has the next Tab start at
 * the top of it, unless the user is in a control that is on both.
 */
export function arriveAt(
  app: Seams,
  from: ParsedRoute,
  to: ParsedRoute,
  how: "push" | "replace" | "pop",
): () => void {
  const { title } = document;
  const user = focusedIn(app);
  const was = user && { link: user.el.matches("a"), name: nameOf(user.el), tile: tileOf(user) };
  return () => {
    const view = (user?.view ?? app._views?.[0])?.target;
    if (!view) return;
    const outlet =
      from.pattern === to.pattern && parentPath(from) === parentPath(to)
        ? view.querySelector<HTMLElement>('[data-kumiki-tile="route-outlet"]')
        : null;
    const page = outlet ?? view;

    const now = focusedIn(app);
    const isSame =
      !!now && !!was && (nameOf(now.el) === was.name || (!!was.tile && tileOf(now) === was.tile));
    // By `auto-focus`, or by a modal that has opened or closed.
    const isGiven = !!now && !isSame && now.el !== user?.el;
    const isKept = isSame && !was?.link;

    const isRetitled = document.title !== title;
    const isInModal = isGiven && !!now.el.closest("dialog");
    // The one replaces the page as the user types, and a modal is read as it takes the focus.
    if (!(isKept && how === "replace") && (isRetitled || !isInModal)) {
      const heading = [...page.querySelectorAll("h1, h2, h3, h4, h5, h6, [role=heading]")].find(
        isSeen,
      );
      app._announce?.({ text: (!isRetitled && heading?.textContent) || document.title });
    }

    if (isGiven || isKept || now === undefined) return;
    // In a page of someone else's, the user may be anywhere until they have done something.
    if (!user && navigator.userActivation?.hasBeenActive === false) return;
    goOnFrom(page);
  };
}

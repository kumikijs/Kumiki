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

/** What tells a control from another that is drawn in its element. */
const nameOf = (el: Element): string =>
  JSON.stringify([
    ...["id", "aria-label", "data-kumiki-bind"].map((name) => el.getAttribute(name)),
    el.textContent,
  ]);

/**
 * Notes the page shown, which a move from `from` to `to` leaves. What this returns is for once the
 * next one is drawn. It has that read aloud by its title, or else by its first heading, and has the
 * next Tab start at the top of it, unless the user is in a control that is on both.
 */
export function arriveAt(app: Seams, from: ParsedRoute, to: ParsedRoute): () => void {
  const { title } = document;
  const user = focusedIn(app);
  const name = user && !user.el.matches("a") ? nameOf(user.el) : undefined;
  return () => {
    const view = (user?.view ?? app._views?.[0])?.target;
    if (!view) return;
    const outlet =
      from.pattern === to.pattern
        ? view.querySelector<HTMLElement>('[data-kumiki-tile="route-outlet"]')
        : null;
    const page = outlet ?? view;
    const heading = [...page.querySelectorAll("h1, h2, h3, h4, h5, h6, [role=heading]")].find(
      (el) => !el.closest(`[${LEAVING}]`),
    );
    const own = document.title === title ? heading?.textContent : undefined;
    app._announce?.({ text: own || document.title });

    // In a page of someone else's, the user may be anywhere until they have done something.
    if (!user && navigator.userActivation?.hasBeenActive === false) return;
    const now = focusedIn(app);
    if (now === undefined) return;
    const given = now?.el !== user?.el && now?.el.matches("[autofocus]");
    if (!given && (!now || nameOf(now.el) !== name)) goOnFrom(page);
  };
}

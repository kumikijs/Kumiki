import type { AppShape, MountedApp, MountOptions } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { type MockInstance, onTestFinished, vi } from "vitest";

/**
 * Mount `app` into `root` under the memory router at `/a`, or under the router `options` names,
 * torn down once the test has finished.
 */
export function mountRouted(
  app: AppShape,
  root: HTMLElement,
  options: MountOptions = {},
): MountedApp {
  const handle = mount(app, root, { router: "memory", initialPath: "/a", ...options });
  onTestFinished(handle.dispose);
  return app as MountedApp;
}

export type RouterMode = "history" | "memory";

/**
 * Mount `app` into `root` under `router`, at `path`. The history router starts from the document's
 * URL, so that is moved to `path`, and put back once the test has finished.
 */
export function mountAt(
  app: AppShape,
  root: HTMLElement,
  router: RouterMode,
  path = "/a",
): MountedApp {
  if (router === "history") {
    window.history.replaceState(null, "", path);
    onTestFinished(() => window.history.replaceState(null, "", "/"));
  }
  return mountRouted(app, root, { router, initialPath: path });
}

export type Navigations = {
  assign: MockInstance<Location["assign"]>;
  replace: MockInstance<Location["replace"]>;
  pushState: MockInstance<History["pushState"]>;
  replaceState: MockInstance<History["replaceState"]>;
};

/**
 * The document's own navigations, mocked so the document stays where it is, and the history
 * router's writes, spied through so they still move history.
 */
export function watchNavigations(): Navigations {
  const assign = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
  const replace = vi.spyOn(window.location, "replace").mockImplementation(() => undefined);
  const pushState = vi.spyOn(window.history, "pushState");
  const replaceState = vi.spyOn(window.history, "replaceState");
  return { assign, replace, pushState, replaceState };
}

/** Read the page as at `href`, on `origin`, with `baseURI` as its document's base URL. */
export function pageAt(href: string, origin: string, baseURI: string): void {
  vi.spyOn(location, "href", "get").mockReturnValue(href);
  vi.spyOn(location, "origin", "get").mockReturnValue(origin);
  vi.spyOn(location, "protocol", "get").mockReturnValue(new URL(href).protocol);
  vi.spyOn(document, "baseURI", "get").mockReturnValue(baseURI);
}

/** A Back or Forward to `url`, as the history router hears it. */
export const popTo = (url: string) => (): unknown => {
  window.history.pushState(null, "", url);
  // Vitest turns off happy-dom's error capture, so a listener's throw comes back out of
  // `dispatchEvent`; a browser reports it to `window`'s `error` event instead.
  return window.dispatchEvent(new PopStateEvent("popstate"));
};

export type Scrolls = {
  /**
   * Each scroll made since the last `clear`, in order: `to x,y` for `window.scrollTo`, `#id` for
   * `scrollIntoView`.
   */
  readonly made: string[];
  clear(): void;
  /** Read the window as scrolled down to `y` from now on, so a page left next is left there. */
  at(y: number): void;
  /** The host's `scrollIntoView`, for a row that makes it throw. */
  readonly intoView: MockInstance<(this: Element, arg?: boolean | ScrollIntoViewOptions) => void>;
};

/**
 * Record each scroll the runtime makes, scrolling nothing. The window reads as scrolled down to
 * 120 until `at` moves it, so a return to a page has a position to restore, and the history router
 * starts at `/a`. Undone once the test has finished.
 */
export function recordScrolls(): Scrolls {
  const made: string[] = [];
  let y = 120;
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(((x: unknown, top: unknown) => {
    made.push(`to ${x},${top}`);
  }) as typeof window.scrollTo);
  const intoView = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (
    this: Element,
  ) {
    made.push(`#${this.id}`);
  });
  const scrollY = vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
  window.history.replaceState(null, "", "/a");
  onTestFinished(() => {
    window.history.replaceState(null, "", "/");
    scrollTo.mockRestore();
    intoView.mockRestore();
    scrollY.mockRestore();
  });
  return {
    made,
    clear: () => {
      made.length = 0;
    },
    at: (next) => {
      y = next;
    },
    intoView,
  };
}

import type { AppShape, MountedApp, MountOptions } from "@kumikijs/runtime";
import { mount } from "@kumikijs/runtime";
import { onTestFinished } from "vitest";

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

/** A Back or Forward to `url`, as the history router hears it. */
export const popTo = (url: string) => (): unknown => {
  window.history.pushState(null, "", url);
  // Vitest turns off happy-dom's error capture, so a listener's throw comes back out of
  // `dispatchEvent`; a browser reports it to `window`'s `error` event instead.
  return window.dispatchEvent(new PopStateEvent("popstate"));
};

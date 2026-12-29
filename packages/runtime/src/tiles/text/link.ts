import type { TileNode, TilePatcher, TileProps, TileRenderer } from "../../core.ts";
import { getRenderingApp, pageState, resolveApp, warnUnresolvedEvent } from "../../core.ts";
import { type LinkTarget, linkHref, linkRefusal, targetDisposition } from "../../router.ts";

type LinkState = { target: LinkTarget; external: boolean; base: string | undefined };

const LINK_STATE = /* @__PURE__ */ pageState(
  "linkState",
  () => new WeakMap<HTMLElement, LinkState>(),
);

function isExternal(props?: TileProps): boolean {
  return props?.external === true;
}

const warnedLink = new WeakMap<Element, string>();

function warnLink(a: HTMLAnchorElement, to: string, what: string): void {
  if (warnedLink.get(a) === to) return;
  warnedLink.set(a, to);
  console.warn(
    `kumiki: link ${JSON.stringify(a.textContent ?? "")} -> ${JSON.stringify(to)} ${what}`,
  );
}

function applyExternal(a: HTMLAnchorElement, props?: TileProps): void {
  if (isExternal(props)) {
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
  } else {
    a.removeAttribute("target");
    a.removeAttribute("rel");
  }
}

/** Points `a` where `node` leads, which the click reads back from its state. */
function applyTarget(a: HTMLAnchorElement, node: Extract<TileNode, { kind: "link" }>): void {
  const base = getRenderingApp()?._base;
  const was = LINK_STATE.get(a);
  if (was?.target.to !== node.to || was.target.refused !== node.refused || was.base !== base) {
    const href = linkHref(node, base);
    if (href === undefined) a.removeAttribute("href");
    else a.href = href;
  }
  LINK_STATE.set(a, { target: node, external: isExternal(node.props), base });
  applyExternal(a, node.props);
}

export const linkTile: TileRenderer<"link"> = (node) => {
  const a = document.createElement("a");
  a.dataset.kumikiTile = "link";
  a.textContent = node.text;
  applyTarget(a, node);
  a.addEventListener("click", (e) => {
    const state = LINK_STATE.get(a);
    const target = state?.target ?? node;
    const { to } = target;
    const refused = linkRefusal(target, state?.base);
    if (refused !== undefined) {
      e.preventDefault();
      warnLink(a, to, `was ignored: ${refused}`);
      return;
    }
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    // The router has no route for an external link or another origin, so the browser keeps the click.
    if (state?.external) return;
    if (targetDisposition(to, state?.base) === "browser") {
      warnLink(
        a,
        to,
        "is outside this app; the router cannot serve it, so the browser navigates it " +
          "(add `{external: true}`)",
      );
      return;
    }
    const app = resolveApp(a);
    if (!app) {
      warnUnresolvedEvent(a, "link click; falling back to native navigation");
      return;
    }
    if (app._unrouted) {
      warnLink(
        a,
        to,
        "loads a page: the runtime this app carries has no `createNavigation` and `routing` to " +
          'follow it in place. Give `mount` the ones that "@kumikijs/runtime/parts" exports.',
      );
      return;
    }
    e.preventDefault();
    app._navigate(to, false);
  });
  if (node.prefetch) {
    const reducer = node.prefetch;
    const payload = node.prefetchArgs ?? {};
    const dedupeKey = node.to;
    if (!getRenderingApp()?._prefetched?.has(dedupeKey)) {
      const fire = (): void => {
        const app = resolveApp(a);
        if (!app) {
          warnUnresolvedEvent(a, "link prefetch");
          return;
        }
        if (!app._prefetched) app._prefetched = new Set<string>();
        if (app._prefetched.has(dedupeKey)) return;
        app._prefetched.add(dedupeKey);
        app._prefetch(reducer, payload as Record<string, string>, node.to);
      };
      const IO = (globalThis as { IntersectionObserver?: typeof IntersectionObserver })
        .IntersectionObserver;
      if (typeof IO === "function") {
        const observer = new IO((entries, obs) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              obs.disconnect();
              fire();
              return;
            }
          }
        });
        observer.observe(a);
      } else {
        queueMicrotask(fire);
      }
    }
  }
  return a;
};

export const linkPatcher: TilePatcher<"link"> = (el, _oldNode, newNode) => {
  const a = el as HTMLAnchorElement;
  if (a.textContent !== newNode.text) a.textContent = newNode.text;
  applyTarget(a, newNode);
};

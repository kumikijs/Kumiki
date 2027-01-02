import { type AppShape, hydrate, mount, renderToString, routing } from "@kumikijs/runtime";
import { onTestFinished, vi } from "vitest";
import { loadApp, loadSource } from "./load.ts";

type MountOptions = NonNullable<Parameters<typeof mount>[2]>;
type MountHandle = ReturnType<typeof mount>;

/** A container attached to the document and left there for the rest of the file. */
export function freshRoot(): HTMLElement {
  const root = document.createElement("div");
  document.body.appendChild(root);
  return root;
}

export async function withRoot<T>(run: (root: HTMLElement) => Promise<T>): Promise<T> {
  const root = document.createElement("div");
  document.body.appendChild(root);
  try {
    return await run(root);
  } finally {
    root.remove();
  }
}

/** Mount `app` into a fresh root. */
export function mountApp(
  app: AppShape,
  options: MountOptions = {},
): { root: HTMLElement; handle: MountHandle } {
  const root = freshRoot();
  return { root, handle: mount(app, root, options) };
}

type Collected = { app: AppShape; root: HTMLElement; errors: string[] };

/**
 * Mount `app` into a fresh root with `options`, collecting every `console.error` until the test
 * ends, when the mount is torn down.
 */
function mountCollecting(app: AppShape, options: MountOptions): Collected {
  const root = freshRoot();
  const errors: string[] = [];
  const spy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  });
  const { dispose } = mount(app, root, options);
  onTestFinished(() => {
    dispose();
    root.remove();
    spy.mockRestore();
  });
  return { app, root, errors };
}

/** Mount the example at `file`, collecting the errors the console is told. */
export async function mountExample(file: string, options: MountOptions = {}): Promise<Collected> {
  return mountCollecting(await loadApp(file), options);
}

/** Compile and mount `src`, collecting the errors the console is told. */
export async function mountSourceWithErrors(
  src: string,
  options: MountOptions = {},
): Promise<Collected> {
  return mountCollecting(await loadSource(src), options);
}

/**
 * Compile `src`, mount it as the app of the page under a memory router at `initialPath`, and let the first render settle.
 * The mount is torn down when the test finishes.
 */
export async function mountSource(
  src: string,
  initialPath?: string,
  capabilities: string[] = [],
): Promise<{ app: AppShape; root: HTMLElement }> {
  const app = await loadSource(src, capabilities);
  const { root, handle } = mountApp(app, {
    router: "memory",
    document: true,
    ...(initialPath && { initialPath }),
  });
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  await tick(0);
  return { app, root };
}

/**
 * Server-render `src` at `route`, then hydrate that HTML at the same route with a fresh instance of
 * the app under a memory router, and let the first client render settle. The mount is torn down when the test
 * finishes.
 */
export async function hydrateSource(
  src: string,
  route = "/",
): Promise<{ app: AppShape; root: HTMLElement; html: string; leave: () => void }> {
  const rendered = await renderToString(await loadSource(src), { route, routing });
  const app = await loadSource(src);
  const root = freshRoot();
  root.innerHTML = rendered.html;
  const handle = hydrate(app, root, rendered, { router: "memory", initialPath: route });
  const leave = () => {
    handle.dispose();
    root.remove();
  };
  onTestFinished(leave);
  await tick(0);
  return { app, root, html: rendered.html, leave };
}

/** The tiles of served `html` under a detached element, without the sheet that comes before them. */
export function servedTiles(html: string): HTMLElement {
  const page = document.createElement("div");
  page.innerHTML = html;
  page.querySelector(":scope > style")?.remove();
  return page;
}

/** The page `renderToString` serves for `app`, parsed under a detached element. */
export async function served(app: AppShape): Promise<HTMLElement> {
  return servedTiles((await renderToString(app)).html);
}

/** Mount `app`, run `body` against its root, and tear both down whatever happens. */
export async function withMounted<T>(
  app: AppShape,
  body: (root: HTMLElement) => Promise<T>,
  options: MountOptions = {},
): Promise<T> {
  const { root, handle } = mountApp(app, options);
  try {
    return await body(root);
  } finally {
    handle.dispose();
    root.remove();
  }
}

/** Mount `app` at `path` under a memory router, read the page text, and unmount. */
export function textAt(app: AppShape, path: string): string {
  const root = freshRoot();
  const handle = mount(app, root, { router: "memory", initialPath: path });
  const text = root.textContent ?? "";
  handle.dispose();
  root.remove();
  return text;
}

/** The text `html` renders, as `textContent` reads it. */
export function textOf(html: string): string {
  return servedTiles(html).textContent ?? "";
}

/** The text of each element under `root` that has no child elements, in document order. */
export function texts(root: ParentNode): string[] {
  return Array.from(root.querySelectorAll("*"))
    .filter((el) => el.children.length === 0)
    .map((el) => el.textContent ?? "");
}

/** The text of the element whose id is `id` under `root`. */
export function shown(root: ParentNode, id: string): string | null | undefined {
  return root.querySelector(`#${id}`)?.textContent;
}

/** The element with no child elements whose whole text is `text`. */
export function byText(root: ParentNode, text: string): Element {
  const el = Array.from(root.querySelectorAll("*")).find(
    (e) => e.children.length === 0 && e.textContent === text,
  );
  if (!el) throw new Error(`no element reads "${text}"`);
  return el;
}

export const tick = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Wait `ms`: by default long enough for an effect a click emits, and its result, to have arrived. */
export const settled = (ms = 30): Promise<void> => tick(ms);

/** Poll `done` every `pollMs` until it holds; throw once `timeoutMs` has passed. */
export async function waitUntil(
  done: () => boolean,
  { timeoutMs = 2000, pollMs = 5 }: { timeoutMs?: number; pollMs?: number } = {},
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`condition not met within ${timeoutMs}ms`);
    await tick(pollMs);
  }
}

/** The button whose whole text is `text`. */
export function button(root: ParentNode, text: string): HTMLButtonElement {
  const found = Array.from(root.querySelectorAll("button")).find((b) => b.textContent === text);
  if (!found) throw new Error(`button "${text}" not found`);
  return found;
}

/** Click the button whose whole text is `text`, as `HTMLElement.click()` does. */
export function click(root: ParentNode, text: string): void {
  button(root, text).click();
}

/** Dispatch a bubbling click on the first button whose text contains `text`. */
export function clickContaining(root: ParentNode, text: string): void {
  const found = Array.from(root.querySelectorAll("button")).find((b) =>
    (b.textContent ?? "").includes(text),
  );
  if (!found) throw new Error(`button "${text}" not found`);
  found.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

/**
 * Mount `app` and, for each step, click the button whose text contains `button`, then wait until
 * the page shows `until`; `after` runs as each step lands, and what it returns is collected. A step
 * whose text never shows throws with what the page shows instead.
 */
export async function clickThrough<T>(
  app: AppShape,
  steps: [button: string, until: string][],
  after: (root: HTMLElement) => T,
): Promise<T[]> {
  const { root, handle } = mountApp(app);
  const seen: T[] = [];
  try {
    for (const [button, until] of steps) {
      clickContaining(root, button);
      await waitUntil(() => (root.textContent ?? "").includes(until)).catch(() => {
        throw new Error(`after "${button}": wanted "${until}", page shows "${root.textContent}"`);
      });
      seen.push(after(root));
    }
  } finally {
    handle.dispose();
    root.remove();
  }
  return seen;
}

/** Dispatch a cancelable bubbling click, as a pointer does, on the link whose whole text is `text`. */
export function followLink(root: ParentNode, text: string): void {
  const found = Array.from(root.querySelectorAll("a")).find((a) => a.textContent === text);
  if (!found) throw new Error(`link "${text}" not found`);
  found.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

/**
 * Follow the link, or click the button, whose whole text is `text`, and let the effects the click
 * emits run: a button's `navigate` is an effect, which the dispatcher runs on a microtask.
 */
export async function press(root: ParentNode, text: string): Promise<void> {
  if (Array.from(root.querySelectorAll("a")).some((a) => a.textContent === text)) {
    followLink(root, text);
  } else {
    click(root, text);
  }
  await tick(0);
}

/** The first element matching `selector`, typed as `T`. */
export function find<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  const found = root.querySelector(selector);
  if (!found) throw new Error(`${selector} not found`);
  return found as T;
}

/**
 * Record the elements `scrollIntoView` is called on, in order, scrolling nothing; undone once the
 * test has finished.
 */
export function recordIntoView(): () => Element[] {
  const intoView = vi
    .spyOn(Element.prototype, "scrollIntoView")
    .mockImplementation(() => undefined);
  onTestFinished(() => intoView.mockRestore());
  return () => intoView.mock.contexts as Element[];
}

/** Set a field's value and fire the `input` event a keystroke would. */
export function typeInto(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Pick `files` in `input` as the browser's file chooser would. */
export function pickFiles(input: HTMLInputElement, files: File[]): void {
  try {
    Object.defineProperty(input, "files", {
      configurable: true,
      value: files as unknown as FileList,
    });
  } catch {
    (input as unknown as { files: File[] }).files = files;
  }
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

/** `typeInto` the field matching `selector`. */
export function fill(root: ParentNode, selector: string, value: string): void {
  typeInto(find<HTMLInputElement>(root, selector), value);
}

/** Leave the field matching `selector`, as the focus moves on from what its user typed in it. */
export function leave(root: ParentNode, selector: string): void {
  const field = find(root, selector);
  field.dispatchEvent(new Event("change", { bubbles: true }));
  field.dispatchEvent(new Event("focusout", { bubbles: true }));
}

/** `html` with the names and ids the runtime gives as they are where the page has one view. */
export const asOnlyView = (html: string): string => html.replace(/\bkumiki\d+(?=[:-])/g, "kumiki");

/** Move the mounted app to `path` the way a link does, and let the render settle. */
export async function navigate(app: AppShape, path: string): Promise<void> {
  (app as AppShape & { _navigate: (p: string, replace?: boolean) => void })._navigate(path, false);
  await tick(0);
}

/** Make the window `width`px wide, until the test ends. */
export function resizeWindow(width: number): void {
  const was = window.innerWidth;
  setWidth(width);
  onTestFinished(() => setWidth(was));
}

function setWidth(width: number): void {
  const { happyDOM } = window as unknown as {
    happyDOM: { setViewport(viewport: { width: number }): void };
  };
  happyDOM.setViewport({ width });
  // happy-dom keeps the style it computed for an element until the document changes.
  const sheet = document.createElement("style");
  document.head.append(sheet);
  sheet.remove();
}

/** The CSS property `css` of the element `selector` finds under `root`, as the window is wide now. */
export const styled = (root: ParentNode, selector: string, css: string): string =>
  getComputedStyle(find(root, selector)).getPropertyValue(css);

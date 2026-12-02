// The effects write these markers as literals: importing them would take a runtime entry of its own
// or a re-export through `core`, and `overlays.test.ts` keeps the copies in step.

/** The banner a `toast` shows, in the stack. */
export const TOAST_SELECTOR = "[data-kumiki-toast]";

/** The one element in `<body>` that holds every toast's banner, gone with the last of them. */
export const TOAST_STACK_SELECTOR = "[data-kumiki-toast-stack]";

const CONFIRM_SELECTOR = "[data-kumiki-confirm]";

/** Selectors rather than a reader, because the browser tier asks them inside the page. */
export const RUNTIME_OVERLAY_SELECTORS: readonly [typeof TOAST_SELECTOR, typeof CONFIRM_SELECTOR] =
  [TOAST_SELECTOR, CONFIRM_SELECTOR];

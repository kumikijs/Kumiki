import { asDefaults } from "./base-sheet.ts";
import { ensureStyleNode } from "./style-root.ts";

// The ring is a background, and one of a pseudo-element, as the resets that pages have take the
// border off every element and leave these alone. It is all there is to see of a spinner.
const RING_CSS = asDefaults(`
@keyframes kumiki-spin { to { rotate: 360deg } }
[data-kumiki-tile="spinner"] {
  display: inline-block; box-sizing: border-box;
  width: 1.25em; height: 1.25em; vertical-align: -0.25em; opacity: 0.8;
  --kumiki-spin: kumiki-spin 750ms linear infinite; animation: var(--kumiki-spin);
}
[data-kumiki-tile="spinner"]::before {
  content: ""; display: block; height: 100%; border-radius: 50%;
  background: conic-gradient(from 135deg, currentColor 270deg, transparent 0);
  mask: radial-gradient(farthest-side, transparent calc(100% - 0.15em - 0.5px), #000 calc(100% - 0.15em));
}
@media (prefers-reduced-motion: reduce) { [data-kumiki-tile="spinner"] { --kumiki-spin: none } }
`);

// A motion or a way in, whose rules are in no layer, runs beside the turning, which leaves the
// `transform` to them.
const SPINNER_CSS = `${RING_CSS}
[data-kumiki-tile="spinner"].kumiki-motion { animation: var(--kumiki-motion), var(--kumiki-spin) }
[data-kumiki-tile="spinner"].kumiki-anim { animation: var(--kumiki-spin), var(--kumiki-way-in) }
[data-kumiki-tile="spinner"].kumiki-anim.kumiki-motion { animation: var(--kumiki-motion), var(--kumiki-spin), var(--kumiki-way-in) }
`;

/** The rules the `spinner` tile and a `loading` button's spinner share. */
export function ensureSpinnerStyles(): void {
  ensureStyleNode("kumiki-spinner", SPINNER_CSS);
}

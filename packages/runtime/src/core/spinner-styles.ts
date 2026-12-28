import { asDefaults } from "./base-sheet.ts";
import { ensureStyleNode } from "./style-root.ts";

const SPINNER_CSS = asDefaults(`
@keyframes kumiki-spin { to { transform: rotate(360deg) } }
[data-kumiki-tile="spinner"] {
  display: inline-block; box-sizing: border-box;
  width: 1.25em; height: 1.25em; vertical-align: -0.25em;
  border: 0.15em solid currentColor; border-right-color: transparent;
  border-radius: 50%; opacity: 0.8;
  --kumiki-motion: kumiki-spin 750ms linear infinite; animation: var(--kumiki-motion);
}
@media (prefers-reduced-motion: reduce) { [data-kumiki-tile="spinner"] { animation: none } }
`);

/** The rules the `spinner` tile and a `loading` button's spinner share. */
export function ensureSpinnerStyles(): void {
  ensureStyleNode("kumiki-spinner", SPINNER_CSS);
}

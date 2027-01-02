import { asDefaults, ensureStyleNode, type TilePatcher, type TileRenderer } from "../../core.ts";
import { patchToggle, toggleTile } from "./_shared.ts";

const TRACK = '[data-kumiki-tile="switch"] > input';

// The colors that a mode of high contrast leaves are those of the system, and no background of ours.
export const SWITCH_CSS: string = asDefaults(`
${TRACK} {
  appearance: none; box-sizing: border-box; position: relative; width: 2.25em; height: 1.25em;
  margin: 3px; border-radius: 1em; font: inherit; vertical-align: -0.3em; cursor: pointer;
  background: var(--kumiki-track, #767676); transition: background-color 150ms;
}
${TRACK}::before {
  content: ""; position: absolute; inset-block: 2px; inset-inline-start: 2px; aspect-ratio: 1;
  border-radius: 50%; background: var(--kumiki-thumb, #fff); transition: inset-inline-start 150ms;
}
${TRACK}:checked { background: var(--kumiki-track-on, #0063dc) }
${TRACK}:checked::before { inset-inline-start: calc(1em + 2px) }
${TRACK}:focus-visible { outline: 2px solid var(--kumiki-track-on, #0063dc); outline-offset: 2px }
${TRACK}:disabled { opacity: 0.5; cursor: not-allowed }
@media (prefers-reduced-motion: reduce) { ${TRACK}, ${TRACK}::before { transition: none } }
@media (forced-colors: active) {
  ${TRACK} { border: 1px solid; forced-color-adjust: none; color: ButtonText; background: ButtonFace }
  ${TRACK}::before { inset-block: 1px; background: ButtonText }
  ${TRACK}:checked { background: Highlight }
  ${TRACK}:checked::before { background: HighlightText }
  ${TRACK}:disabled { opacity: 1; color: GrayText }
}
`);

const drawToggle = toggleTile("switch", "switch");

export const switchTile: TileRenderer<"switch"> = (node, ctx) => {
  ensureStyleNode("kumiki-switch", SWITCH_CSS);
  return drawToggle(node, ctx);
};

export const switchPatcher: TilePatcher<"switch"> = patchToggle;

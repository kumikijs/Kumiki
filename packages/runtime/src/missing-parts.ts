import { activeIn, type CoreParts, domPath, elementAtPath, type TileNode } from "./core.ts";
import { STATES } from "./tile-states.ts";

/** The props of a tile that a part of the runtime gives their effect, with the part. */
const NEEDS: readonly (readonly [prop: string, part: keyof CoreParts])[] = [
  ["auto_focus", "startAutoFocus"],
  ["motion", "motion"],
  ["transition", "motion"],
  ...STATES.map((state) => [`:${state}`, "applyStateStyles"] as const),
];

const giveIt = (part: keyof CoreParts): string =>
  `the runtime this app carries has no \`${part}\`. Give \`mount\` the one that "@kumikijs/runtime/parts" exports.`;

/**
 * Says, once a part, that a tile has a prop with no effect because `parts` lacks the part. A
 * compiled app has the parts its source uses, so such a tile is one that a host's renderer draws.
 */
export function tellMissingParts(parts: Partial<CoreParts>): (node: TileNode) => void {
  const missing = new Set(NEEDS.map(([, part]) => part).filter((part) => !parts[part]));
  return ({ kind, props }) => {
    for (const [prop, part] of NEEDS) {
      if (!missing.has(part) || !props?.[prop]) continue;
      missing.delete(part);
      console.error(
        `[kumiki] "${prop.replace("_", "-")}" of a tile "${kind}" has no effect: ${giveIt(part)}`,
      );
    }
  };
}

/**
 * Stands in for the `keepFocus` an app does without, and says once that a control lost the focus
 * for want of it. A compiled app has one for the controls it draws itself.
 */
export function tellLostFocus(): CoreParts["keepFocus"] {
  let told = false;
  return (view) => {
    const had = activeIn(view);
    if (told || !had || !view.contains(had)) return undefined;
    const path = domPath(had, view);
    return (_before, { target }) => {
      const now = target.contains(had) ? had : elementAtPath(path, target);
      if (now?.tagName !== had.tagName || now.matches(":disabled") || activeIn(now) === now) {
        return undefined;
      }
      told = true;
      console.error(
        `[kumiki] a render drew a <${had.localName}> again or moved it, and it lost the focus: ${giveIt("keepFocus")}`,
      );
      return undefined;
    };
  };
}

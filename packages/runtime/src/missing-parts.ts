import type { CoreParts, TileNode } from "./core.ts";
import { STATES } from "./tile-states.ts";

/** The props of a tile that a part of the runtime gives their effect, with the part. */
const NEEDS: readonly (readonly [prop: string, part: keyof CoreParts])[] = [
  ["auto_focus", "startAutoFocus"],
  ["motion", "motion"],
  ["transition", "motion"],
  ...STATES.map((state) => [`:${state}`, "applyStateStyles"] as const),
];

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
        `[kumiki] "${prop.replace("_", "-")}" of a tile "${kind}" has no effect: the runtime this app carries has no \`${part}\`. Give \`mount\` the one that "@kumikijs/runtime/parts" exports.`,
      );
    }
  };
}

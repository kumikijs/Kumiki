import {
  type CoreParts,
  mapOf,
  pickBaseValue,
  type TileNode,
  type TileProps,
  tileStyleDecls,
} from "./core.ts";
import { STATES } from "./tile-states.ts";

/** The props of a tile that a part of the runtime gives their effect, with the part. */
const NEEDS: readonly (readonly [prop: string, part: keyof CoreParts])[] = [
  ["auto_focus", "startAutoFocus"],
  ["motion", "motion"],
  ["transition", "motion"],
  ["hidden", "breakpointStyles"],
  ...STATES.map((state) => [`:${state}`, "applyStateStyles"] as const),
];

/** The names of the props of a `kind` that have a value for each breakpoint. */
function responsiveProps(kind: string, props: TileProps): string[] {
  const maps = new Set<unknown>();
  tileStyleDecls(
    props,
    (raw) => {
      if (mapOf(raw)) maps.add(raw);
      return pickBaseValue(raw);
    },
    kind,
  );
  return maps.size > 0 ? Object.keys(props).filter((name) => maps.has(props[name])) : [];
}

/**
 * Says, once a part, that a tile has a prop with no effect because `parts` lacks the part. A
 * compiled app has the parts its source uses, so such a tile is one that a host's renderer draws.
 */
export function tellMissingParts(parts: Partial<CoreParts>): (node: TileNode) => void {
  const missing = new Set(NEEDS.map(([, part]) => part).filter((part) => !parts[part]));
  const tell = (kind: string, prop: string, part: keyof CoreParts): void => {
    if (!missing.delete(part)) return;
    console.error(
      `[kumiki] "${prop.replace("_", "-")}" of a tile "${kind}" has no effect: the runtime this app carries has no \`${part}\`. Give \`mount\` the one that "@kumikijs/runtime/parts" exports.`,
    );
  };
  return ({ kind, props = {} }) => {
    for (const [prop, part] of NEEDS) if (props[prop]) tell(kind, prop, part);
    if (!missing.has("breakpointStyles")) return;
    for (const prop of responsiveProps(kind, props)) tell(kind, prop, "breakpointStyles");
  };
}

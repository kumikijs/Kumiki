import type { TileNode } from "./types.ts";

/**
 * The user tiles a rendered node is the whole tree of, outermost first: `_named` writes one name, or
 * a list when a tile's whole body is another user tile (`tile Outer = Inner`).
 */
export function tileNames(node: TileNode): string[] {
  return [(node as { props?: Record<string, unknown> }).props?._tile]
    .flat()
    .filter((name): name is string => typeof name === "string");
}

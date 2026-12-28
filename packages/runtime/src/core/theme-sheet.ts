import { valueAt } from "../theme-tokens.ts";
import { asDefaults } from "./base-sheet.ts";
import type { Theme } from "./types.ts";

/** What a theme styles the page itself with, and where it says so. */
export const HOST_STYLES: readonly [property: string, ...path: string[]][] = [
  ["background", "colors", "bg"],
  ["color", "colors", "fg"],
  ["font-family", "typography", "family"],
  ["font-size", "typography", "size", "md"],
  ["line-height", "typography", "line-height"],
];

/** What a theme says `path` is. A number is not CSS there. */
export const themeText = (theme: Theme | null, ...path: string[]): string | undefined =>
  valueAt(theme, path, false);

/** The rules by which the tiles follow `theme`. */
export function themeSheet(theme: Theme): string {
  const text = (...path: string[]): string | undefined => themeText(theme, ...path);
  const page = text("colors", "bg") ?? "#fff";
  const surface = text("colors", "surface") ?? page;
  const fg = text("colors", "fg") ?? "#1a1a1a";
  const border = text("colors", "border") ?? `color-mix(in srgb, ${fg} 15%, transparent)`;
  const read = (name: string, ...builtIn: string[]): string | undefined =>
    text("colors", name) ??
    builtIn.find((color) => contrast(color, page) >= 4.5 && contrast(color, surface) >= 4.5);
  const link = read("primary", "#0070f3", "#0058c0", "#7ab8ff");
  return asDefaults(`
[data-kumiki-tile="card"], [data-kumiki-tile="modal-content"], [data-kumiki-tile="drawer-content"], [data-kumiki-tile="popover-content"] {
  background: ${surface};
}
[data-kumiki-tile="card"] {
  border: 1px solid ${border};
  box-shadow: ${text("shadow", "sm") ?? "0 1px 2px rgba(0,0,0,0.08)"};
}
[data-kumiki-tile="modal"], [data-kumiki-tile="drawer"], [data-kumiki-tile="popover"] { color: ${fg} }
[data-kumiki-tile="button"], [data-kumiki-tile="input"], [data-kumiki-tile="textarea"], [data-kumiki-tile="select"] {
  background: ${surface};
  color: ${fg};
  border: 1px solid ${border};
}
[data-kumiki-tile="button"] {
  padding: 6px 12px;
  cursor: pointer;
  border-radius: ${text("radius", "md") ?? "8px"};
}
[data-kumiki-tile="button"]:hover { filter: brightness(0.97) }
[data-kumiki-tile="input"], [data-kumiki-tile="textarea"], [data-kumiki-tile="select"] {
  font: inherit;
  padding: 6px 10px;
  border-radius: ${text("radius", "sm") ?? "4px"};
}
[data-kumiki-tile="input"]:focus, [data-kumiki-tile="textarea"]:focus, [data-kumiki-tile="select"]:focus {
  outline: 2px solid ${text("colors", "primary") ?? "#0070f3"};
  outline-offset: 1px;
}
[data-kumiki-tile]::placeholder { color: inherit; opacity: ${contrast(fg, surface) >= 7 ? 0.75 : 1} }
[data-kumiki-tile="link"] { color: ${link ?? fg}; text-decoration: ${link ? "none" : "underline"} }
[data-kumiki-tile="link"]:hover { text-decoration: underline }
[data-kumiki-tile="error"] { color: ${read("danger", "#c00", "#ff8a80") ?? fg} }
[data-kumiki-tile="divider"] { color: ${border} }
[data-kumiki-tile="skeleton"] { background: color-mix(in srgb, ${fg} 12%, transparent) }
[data-kumiki-tile="heading"] {
  font-size: ${text("typography", "size", "xl") ?? "28px"};
  font-weight: 700;
  margin: 0 0 8px;
}
[data-kumiki-tile="markdown"] p { margin: 0 0 12px }
`);
}

/** The contrast of two colors, as WCAG reckons it, and `NaN` where one is not hex, `rgb()`, white or black. */
function contrast(a: string, b: string): number {
  const [dark = 0, light = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

const NAMED: Record<string, string> = { white: "#fff", black: "#000" };

function luminance(color: string): number {
  const written = color.trim().toLowerCase();
  const text = NAMED[written] ?? written;
  const digits = /^#(?:[\da-f]{3}|[\da-f]{6})$/.test(text)
    ? (text.length === 4 ? text.replace(/[^#]/g, "$&$&") : text)
        .match(/[\da-f]{2}/g)
        ?.map((pair) => Number.parseInt(pair, 16))
    : /^rgb\((\d+)[ ,]+(\d+)[ ,]+(\d+)\)$/.exec(text)?.slice(1).map(Number);
  const [r = Number.NaN, g = 0, b = 0] = (digits ?? []).map((byte) => {
    const part = byte / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

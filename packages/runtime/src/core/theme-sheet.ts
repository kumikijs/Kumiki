import { valueAt } from "../theme-tokens.ts";
import { asDefaults } from "./base-sheet.ts";
import type { Theme } from "./types.ts";

const themeText = (theme: Theme | null, ...path: string[]): string | undefined =>
  valueAt(theme, path);

/** What `theme` styles the page itself with. */
export function hostStyles(theme: Theme | null): [property: string, value: string][] {
  const bg = themeText(theme, "colors", "bg");
  const styles: [property: string, value: string | undefined][] = [
    ["background", bg],
    ["color", themeText(theme, "colors", "fg")],
    ["color-scheme", bg && scheme(bg)],
    ["font-family", themeText(theme, "typography", "family")],
    ["font-size", themeText(theme, "typography", "size", "md")],
    ["line-height", themeText(theme, "typography", "line-height")],
  ];
  return styles.filter((style): style is [string, string] => style[1] !== undefined);
}

const PAPER = "#fff";
const INK = "#1a1a1a";
/** The contrast that WCAG asks of a text. */
const LEGIBLE = 4.5;
const FADED = 0.75;

const PANELS = ["modal", "drawer", "popover", "tooltip-text", "confirm"];
const CONTROLS = ["button", "input", "textarea", "select"];

/** The rules by which the tiles that `within` matches follow `theme`. */
export function themeSheet(theme: Theme, within: string): string {
  const tiles = (...kinds: string[]): string =>
    `:is(${kinds.map((kind) => `[data-kumiki-tile="${kind}"]`).join(", ")})${within}`;
  const text = (...path: string[]): string | undefined => themeText(theme, ...path);
  const own = text("colors", "fg");
  const bg = text("colors", "bg");
  const base = own && contrast(own, PAPER) < LEGIBLE ? INK : PAPER;
  const page = bg ?? base;
  // The text on a `card` is the page's, so its background is only where a theme says both.
  const surface = text("colors", "surface") ?? (own && bg && isSolid(bg) ? bg : base);
  const fg = own ?? (contrast(INK, surface) < LEGIBLE ? PAPER : INK);
  const border = text("colors", "border") ?? `color-mix(in srgb, ${fg} 15%, transparent)`;
  const read = (name: string, ...builtIn: string[]): string | undefined =>
    text("colors", name) ??
    builtIn.find((color) => [page, surface].every((on) => contrast(color, on) >= LEGIBLE));
  const link = read("primary", "#0070f3", "#0058c0", "#7ab8ff");
  const native = scheme(surface);
  const hint =
    contrast(faded(fg, surface), surface) < LEGIBLE
      ? "opacity: 1; font-style: italic"
      : `opacity: ${FADED}`;
  // A panel has a page behind it, whose text must not show through.
  const panel = isSolid(surface)
    ? ""
    : `${tiles(...PANELS)} { background-image: linear-gradient(${surface}, ${surface}); background-color: ${base} }`;
  const headings = ["xl", "lg"]
    .map((step, i) => [`h${i + 1}`, text("typography", "size", step)])
    .map(([tag, size]) => (size ? `${tag}${tiles("heading")} { font-size: ${size} }` : ""))
    .join("");
  return asDefaults(`
${tiles("card", ...PANELS, ...CONTROLS)} { background: ${surface};${native ? ` color-scheme: ${native}` : ""} }
${panel}
${tiles("card", "panel", ...CONTROLS)} { border: 1px solid ${border} }
${tiles("card")} { box-shadow: ${text("shadow", "sm") ?? "0 1px 2px rgba(0,0,0,0.08)"} }
${tiles(...PANELS, ...CONTROLS)} { color: ${fg} }
${tiles("button")} { border-radius: ${text("radius", "md") ?? "8px"} }
${tiles("button")}:enabled:hover { filter: brightness(0.97) }
${tiles(...CONTROLS)}:disabled { opacity: var(--kumiki-dimmed, 0.6) }
${tiles("input", "textarea", "select")} {
  padding: 6px 10px;
  border-radius: ${text("radius", "sm") ?? "4px"};
}
${tiles("input", "textarea", "select")}:focus {
  outline: 2px solid ${text("colors", "primary") ?? "#0070f3"};
  outline-offset: 1px;
}
[data-kumiki-tile]${within}::placeholder { color: inherit; ${hint} }
${tiles("link")} { color: ${link ?? fg}; text-decoration: ${link ? "none" : "underline"} }
${tiles("link")}:hover { text-decoration: underline }
${tiles("switch")} {
  --kumiki-track: ${border};
  --kumiki-track-on: ${text("colors", "primary") ?? "#0070f3"};
  --kumiki-thumb: ${isSolid(page) ? page : base};
}
${tiles("error")} { color: ${read("danger", "#c00", "#ff8a80") ?? fg} }
${tiles("divider")} { color: ${border} }
${tiles("skeleton")} { background: color-mix(in srgb, ${fg} 12%, transparent) }
${headings}
${tiles("markdown")} p { margin: 0 0 12px }
`);
}

/**
 * Whether nothing shows through `color`, as far as its text tells: one written with an alpha counts
 * as see-through, and a gradient or an image is no color at all.
 */
const isSolid = (color: string): boolean =>
  !/^#(?:.{4}|.{8})$|^(?:rgb|hsl)a|\/|transparent|gradient|image|url/i.test(color.trim());

/** Whether the browser is to draw its own controls on `background` for a dark page or a light one. */
function scheme(background: string): string | undefined {
  const onDark = contrast(background, PAPER) - contrast(background, "#000");
  return Number.isNaN(onDark) ? undefined : onDark > 0 ? "dark" : "light";
}

/** The contrast of two colors, as WCAG reckons it, and `NaN` where one is not hex, `rgb()`, white or black. */
function contrast(a: string, b: string): number {
  const [dark = 0, light = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

const NAMED: Record<string, string> = { white: "#fff", black: "#000" };

type Rgb = readonly [red: number, green: number, blue: number];

function rgb(color: string): Rgb {
  const written = color.trim().toLowerCase();
  const text = NAMED[written] ?? written;
  const [r = Number.NaN, g = 0, b = 0] =
    (/^#(?:[\da-f]{3}|[\da-f]{6})$/.test(text)
      ? (text.length === 4 ? text.replace(/[^#]/g, "$&$&") : text)
          .match(/[\da-f]{2}/g)
          ?.map((pair) => Number.parseInt(pair, 16))
      : /^rgb\((\d+)[ ,]+(\d+)[ ,]+(\d+)\)$/.exec(text)?.slice(1).map(Number)) ?? [];
  return [r, g, b];
}

/** What a text of `color` is seen as on `background` at the opacity {@link FADED}. */
function faded(color: string, background: string): string {
  const under = rgb(background);
  return `rgb(${rgb(color).map((byte, i) => Math.round(byte * FADED + (under[i] ?? 0) * (1 - FADED)))})`;
}

function luminance(color: string): number {
  const [r = 0, g = 0, b = 0] = rgb(color).map((byte) => {
    const part = byte / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

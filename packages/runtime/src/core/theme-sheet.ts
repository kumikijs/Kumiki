import { valueAt } from "../theme-tokens.ts";
import { asDefaults } from "./base-sheet.ts";
import { isSolid } from "./theme.ts";
import type { Theme } from "./types.ts";

const themeText = (theme: Theme | null, ...path: string[]): string | undefined =>
  valueAt(theme, path);

/** What the browser draws its own parts by, such as the box of a checkbox and the scrollbars. */
export const COLOR_SCHEME = "color-scheme";

/** What `theme` styles the page itself with. */
export function hostStyles(theme: Theme | null): [property: string, value: string][] {
  const bg = themeText(theme, "colors", "bg");
  const styles: [property: string, value: string | undefined][] = [
    ["background", bg],
    ["color", themeText(theme, "colors", "fg")],
    [COLOR_SCHEME, themeText(theme, COLOR_SCHEME) ?? (bg && scheme(bg))],
    ["font-family", themeText(theme, "typography", "family")],
    ["font-size", themeText(theme, "typography", "size", "md")],
    ["line-height", themeText(theme, "typography", "line-height")],
  ];
  return styles.filter((style): style is [string, string] => style[1] !== undefined);
}

const PAPER = "#fff";
const INK = "#1a1a1a";
/** The contrast that WCAG asks of a text, and of the edge that tells a control from what is around it. */
const LEGIBLE = 4.5;
const DISCERNIBLE = 3;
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
  const mixed = (share: number): string => `color-mix(in srgb, ${fg} ${share}%, transparent)`;
  const border = text("colors", "border");
  const read = (name: string, ...builtIn: string[]): string | undefined =>
    text("colors", name) ??
    builtIn.find((color) => [page, surface].every((on) => contrast(color, on) >= LEGIBLE));
  const accent = read("primary", "#0063dc", "#7ab8ff") ?? fg;
  const isSeen = border !== undefined && contrast(border, page) >= DISCERNIBLE;
  const native = text(COLOR_SCHEME) ?? scheme(surface);
  const hint =
    contrast(faded(fg, surface), surface) < LEGIBLE
      ? "opacity: 1; font-style: italic"
      : `opacity: ${FADED}`;
  // A panel has a page behind it, whose text must not show through.
  const panel = isSolid(surface)
    ? ""
    : `${tiles(...PANELS)} { background-image: linear-gradient(${surface}, ${surface}); background-color: ${base} }`;
  const [xl, lg] = ["xl", "lg"].map((step) => text("typography", "size", step));
  const under = lg ?? xl;
  // A level whose size the theme leaves out is not larger than one above it, nor smaller than one below.
  const headings = under
    ? [xl ?? `max(2em, ${lg})`, lg ?? `min(1.5em, ${xl})`, `min(1.17em, ${under})`]
        .map((size, i) => `h${i + 1}${tiles("heading")} { font-size: ${size} }`)
        .join("")
    : "";
  return asDefaults(`
${tiles("card", ...PANELS, ...CONTROLS)} { background: ${surface};${native ? ` color-scheme: ${native}` : ""} }
${panel}
${tiles("card", "panel")} { border-color: ${border ?? mixed(15)} }
${tiles(...CONTROLS)} { border: 1px solid ${border ?? mixed(60)} }
${tiles("card")} { box-shadow: ${text("shadow", "sm") ?? "0 1px 2px rgba(0,0,0,0.08)"} }
${tiles(...PANELS, ...CONTROLS)} { color: var(--kumiki-on-bg, ${fg}) }
${tiles("button")} { border-radius: ${text("radius", "md") ?? "8px"} }
${tiles("button")}:enabled:hover { filter: brightness(0.97) }
${tiles(...CONTROLS)}:disabled { opacity: var(--kumiki-dimmed, 0.6) }
${tiles("input", "textarea", "select")} {
  padding: 6px 10px;
  border-radius: ${text("radius", "sm") ?? "4px"};
}
${tiles("input", "textarea", "select")}:focus {
  outline: 2px solid ${accent};
  outline-offset: 1px;
}
[data-kumiki-tile]${within}::placeholder { color: inherit; ${hint} }
${tiles("link")} { color: ${accent} }
${tiles("switch")} {
  --kumiki-track: ${isSeen ? border : mixed(60)};
  --kumiki-track-on: ${accent};
  --kumiki-thumb: ${isSolid(page) ? page : base};
}
${tiles("error")} { color: ${read("danger", "#c00", "#ff8a80") ?? fg} }
${tiles("divider")} { color: ${border ?? mixed(15)} }
${tiles("skeleton")} { background: ${mixed(12)} }
${headings}
${tiles("markdown")} p { margin: 0 0 12px }
`);
}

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

import { check, lex, parse } from "@kumikijs/compiler";
import { routing } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { captureErrors, reports } from "./helpers/reports.ts";

/** A program whose app redirects `source` to `target`. */
const program = (source: string, target: string): string => `tile Home = page(heading("home"))
tile NotFound = page(heading("404"))
app M
    caps   = []
    routes = {"/" -> Home, "${source}" ->> "${target}", "/404" -> NotFound}
    init   = []`;

/** Whether `check` reports the redirect as one to another origin. */
const reported = (source: string, target: string): boolean =>
  check(parse(lex(program(source, target)))).some((e) => e.kind === "redirect-off-origin");

/** Whether the runtime, asked for `source`, stops the redirect as one to another origin. */
function stopped(source: string, target: string): boolean {
  const errors = captureErrors();
  const to = routing.findRedirect([{ pattern: source, redirectTo: target }], {
    pathname: source,
    search: "",
    hash: "",
  });
  const away = reports(errors).filter((e) => e.startsWith("[kumiki] redirect to another origin:"));
  return to === null && away.length === 1;
}

// Each target here takes nothing from the URL, so what check sees is what the runtime follows.
describe("check and the runtime agree on which redirect target leaves the app", () => {
  it.each([
    ["/old", "https://example.com/away", true],
    ["/old", "//cdn.example.com/a", true],
    ["/old", "mailto:me@example.com", true],
    ["/old", "http:b", true],
    ["/old", "HTTP:/x", true],
    ["/old", "http:x", true],
    ["/old", " http:b", true],
    ["/old", "http://[", true],
    ["/old", "//", true],
    ["/old", "//[", true],
    ["/old", "//a:99999", true],
    ["/old", "//exa mple.com", true],
    ["/old", ".//evil.com", false],
    ["/a/b", "..//evil.com", false],
    ["/old", "/.//evil.com", false],
    ["/old", "/http://example.com", false],
    ["/old", "items/1", false],
    ["/a/b", "../items/1?ref=x#top", false],
  ])("%s ->> %s leaves it: %s", (source, target, leaves) => {
    expect({ check: reported(source, target), runtime: stopped(source, target) }).toEqual({
      check: leaves,
      runtime: leaves,
    });
  });
});

import { readFileSync } from "node:fs";
import { feature } from "@kumikijs/examples";
import type { AppShape } from "@kumikijs/runtime";
import { hydrate, mount, renderToString } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { click, find, freshRoot, leave, tick, typeInto } from "./helpers/dom.ts";
import { loadSource } from "./helpers/load.ts";

const SRC = readFileSync(feature("53-theme-switch"), "utf8");

/** The example with each `[from, to]` applied; a `from` the example no longer has is an error, not a silent no-op. */
function variant(...edits: [from: string, to: string][]): string {
  return edits.reduce((src, [from, to]) => {
    if (!src.includes(from)) throw new Error(`the example has no ${from}`);
    return src.replace(from, to);
  }, SRC);
}

const SLOT = 'slot themeName : Text = "Light"';
const FOLLOW =
  'reducer follow on=app.start           do= themeName := if prefers-dark() then "Dark" else "Light"';
const APP = 'tile App    = page(text("theme: " + themeName), ToggleBtn, Swatch)';
const SWATCH =
  'tile Swatch = box(text("swatch"), Inner) {bg: "surface", color: "fg", pad: "md", gap: "sm", id: "sw"}';

const STARTS_DARK = variant([SLOT, 'slot themeName : Text = "Dark"'], [FOLLOW, ""]);

// Each variant below adds one thing to the example, so a failure points at what that thing does across a switch.
const WITH_INPUT = variant(
  [
    SLOT,
    `${SLOT}
slot name : Text = "hello"`,
  ],
  [
    APP,
    'tile App    = page(text("theme: " + themeName), ToggleBtn, input(bind=name, id="name"), Swatch)',
  ],
);
const WITH_AUTO_FOCUS = variant([
  APP,
  'tile App    = page(input(auto-focus=true) {id: "first"}, input() {id: "second"}, ToggleBtn, Swatch)',
]);
const WITH_REFUSED = variant(
  [
    SLOT,
    `${SLOT}
slot contact : Text where email = "ada@example.com"`,
  ],
  [
    APP,
    'tile App    = page(text("theme: " + themeName), ToggleBtn, input(bind=contact, id="contact"), error(field=contact) {id: "contact-err"}, Swatch)',
  ],
);
const WITH_MOTION = variant(
  [
    SLOT,
    `${SLOT}
slot shown : Bool = false
reducer reveal on=ui.click(RevealBtn) do= shown := true`,
  ],
  [
    SWATCH,
    `${SWATCH.slice(0, -1)}, transition: "fade"}
motion Rise = {keyframes: {from: {opacity: 0}, to: {opacity: 1}}, duration: "slow"}
tile Risen = box(text("risen")) {motion: "Rise", id: "risen"}
tile Late = box(text("late")) {transition: "fade", id: "late"}
tile RevealBtn = button(text="Reveal", onClick=reveal)`,
  ],
  [
    APP,
    'tile App    = page(text("theme: " + themeName), ToggleBtn, RevealBtn, Swatch, Risen, when(shown, Late()))',
  ],
);

const IDS = ["sw", "inner"] as const;

/** What each tile's style says, in no order: a later one of these does not overwrite another. */
function styles(root: HTMLElement): Record<string, string[]> {
  return Object.fromEntries(
    IDS.map((id) => [id, find(root, `#${id}`).getAttribute("style")?.split(/;\s*/).sort() ?? []]),
  );
}

async function paintedAt(src: string): Promise<Record<string, string[]>> {
  const root = freshRoot();
  const handle = mount(await loadSource(src), root);
  const out = styles(root);
  handle.dispose();
  root.remove();
  return out;
}

/** `click()` dispatches without moving focus, so a control focused before the press stays focused while the reducer runs. */
async function press(root: HTMLElement, label: string): Promise<void> {
  click(root, label);
  await tick(0);
}

const toggle = (root: HTMLElement): Promise<void> => press(root, "Toggle theme");

describe("switching app.theme through its slot", () => {
  it("repaints unchanged tiles, nested ones included, with the new theme's values", async () => {
    const light = await paintedAt(SRC);
    const dark = await paintedAt(STARTS_DARK);
    expect(dark.sw).not.toEqual(light.sw);
    expect(dark.inner).not.toEqual(light.inner);
    expect(dark.sw).toEqual(expect.arrayContaining(["padding: 32px", "background: #1c1c1c"]));

    const root = freshRoot();
    const handle = mount(await loadSource(SRC), root);
    expect(styles(root)).toEqual(light);
    await toggle(root);
    expect(styles(root)).toEqual(dark);
    await toggle(root);
    expect(styles(root)).toEqual(light);
    handle.dispose();
    root.remove();
  });

  it("repaints the same way after hydrating server HTML", async () => {
    const dark = await paintedAt(STARTS_DARK);
    const app: AppShape = await loadSource(SRC);
    const rendered = await renderToString(app);
    delete app.live;
    const root = freshRoot();
    root.innerHTML = rendered.html;
    const handle = hydrate(app, root, rendered);
    await toggle(root);
    expect(styles(root)).toEqual(dark);
    handle.dispose();
    root.remove();
  });

  it("repaints a second view of the app, added by mounting the same shape again", async () => {
    const dark = await paintedAt(STARTS_DARK);
    const light = await paintedAt(SRC);
    const app = await loadSource(SRC);
    const first = freshRoot();
    const second = freshRoot();
    const one = mount(app, first);
    const two = mount(app, second);
    expect(styles(second)).toEqual(light);
    await toggle(first);
    expect(styles(first)).toEqual(dark);
    expect(styles(second)).toEqual(dark);
    two.dispose();
    one.dispose();
    first.remove();
    second.remove();
  });

  it("keeps a focused control, its focus and its selection", async () => {
    const root = freshRoot();
    const handle = mount(await loadSource(WITH_INPUT), root);
    const control = find<HTMLInputElement>(root, "#name");
    control.focus();
    control.setSelectionRange(1, 3);
    await toggle(root);
    expect(root.querySelector("#name")).toBe(control);
    expect(document.activeElement).toBe(control);
    expect([control.selectionStart, control.selectionEnd]).toEqual([1, 3]);
    handle.dispose();
    root.remove();
  });

  it("keeps a text that a slot has refused, and the error under its field", async () => {
    const root = freshRoot();
    const handle = mount(await loadSource(WITH_REFUSED), root);
    typeInto(find<HTMLInputElement>(root, "#contact"), "ada@examplecom");
    leave(root, "#contact");
    const error = root.querySelector("#contact-err")?.textContent ?? "";
    expect(error).toContain("Invalid email");
    await toggle(root);
    expect(root.querySelector<HTMLInputElement>("#contact")?.value).toBe("ada@examplecom");
    expect(root.querySelector("#contact-err")?.textContent).toBe(error);
    handle.dispose();
    root.remove();
  });

  it("leaves the focus where the user has taken it from an auto-focus control", async () => {
    const root = freshRoot();
    const handle = mount(await loadSource(WITH_AUTO_FOCUS), root);
    expect(document.activeElement?.id).toBe("first");
    find(root, "#second").focus();
    await toggle(root);
    expect(document.activeElement?.id).toBe("second");
    handle.dispose();
    root.remove();
  });

  it("starts the animation of what comes in after it, and no other again", async () => {
    const root = freshRoot();
    const handle = mount(await loadSource(WITH_MOTION), root);
    const animated = ["sw", "risen"].map((id) => find(root, `#${id}`));
    const classes = animated.map((el) => el.className);
    expect(classes).toEqual([
      expect.stringContaining("kumiki-anim"),
      expect.stringContaining("kumiki-motion"),
    ]);

    await toggle(root);
    // An animation starts with its element and the class of it.
    expect(["sw", "risen"].map((id) => find(root, `#${id}`))).toEqual(animated);
    expect(animated.map((el) => [el.isConnected, el.className])).toEqual(
      classes.map((name) => [true, name]),
    );

    await press(root, "Reveal");
    expect(find(root, "#late").classList.contains("kumiki-anim")).toBe(true);
    handle.dispose();
    root.remove();
  });
});

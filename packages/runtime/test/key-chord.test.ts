import { afterEach, describe, expect, it, vi } from "vitest";
import { isKeyChord, type KeyPress, pressOf, readKeyChord } from "../src/key-chord.ts";
import { takesKey } from "../src/keys.ts";

describe("a text that writes a key", () => {
  it.each([
    ["Enter", "Enter", []],
    ["shift+Enter", "Enter", ["shift"]],
    ["mod+shift+s", "s", ["mod", "shift"]],
    ["ctrl+alt+Delete", "Delete", ["ctrl", "alt"]],
    ["?", "?", []],
    ["é", "é", []],
    ["+", "+", []],
    ["mod++", "+", ["mod"]],
    ["Space", "Space", []],
    ["F12", "F12", []],
  ])("reads %s", (text, key, held) => {
    expect(readKeyChord(text)).toEqual({ key, held });
  });

  it.each([
    ["Shift+Enter", "shift+Enter"],
    ["Ctrl+S", "ctrl+s"],
    ["Cmd+K", "mod+k"],
    ["option+up", "alt+ArrowUp"],
    ["esc", "Escape"],
    ["return", "Enter"],
    [" ", "Space"],
    ["A", "a"],
    ["shift+shift+a", "shift+a"],
  ])("says how %s is written", (text, write) => {
    expect(readKeyChord(text)).toEqual({
      problem: `"${text}" writes no key — did you mean "${write}"?`,
      meant: [write],
    });
    expect(isKeyChord(readKeyChord(write))).toBe(true);
  });

  it.each([
    ["shift+?", ': "?" is that character with Shift or without — did you mean "?"?', ["?"]],
    ["shfit+a", ': "shfit" is not one of mod, ctrl, shift, alt, meta', []],
    [
      "contrl+a",
      ': "contrl" is not one of mod, ctrl, shift, alt, meta — did you mean "ctrl+a"?',
      ["ctrl+a"],
    ],
    ["hyper+a", ': "hyper" is not one of mod, ctrl, shift, alt, meta', []],
    ["ctrl+", ": it names none to press", []],
    ["Shift", ": it names none to press", []],
    ["", ": it names none to press", []],
  ])("says what is wrong with %j", (text, problem, meant) => {
    expect(readKeyChord(text)).toEqual({ problem: `"${text}" writes no key${problem}`, meant });
  });

  it.each([
    ["Submit", []],
    ["ctrl+Entr", ["ctrl+Enter"]],
    ["F13", []],
  ])("names the keys there are for %s, which has the name of none", (text, meant) => {
    const key = text.slice(text.indexOf("+") + 1);
    const read = readKeyChord(text);
    expect(read).toEqual({
      problem: expect.stringContaining(`: "${key}" is neither one character nor one of Enter, `),
      meant,
    });
  });
});

describe("a press of the keys a reducer takes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const on = (platform: string) => vi.stubGlobal("navigator", { platform });
  const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({
    key,
    code: "",
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    ...more,
  });
  const takes = (text: string, pressed: KeyPress): boolean => {
    const chord = readKeyChord(text);
    if (!isKeyChord(chord)) throw new Error(chord.problem);
    return takesKey([chord], pressed);
  };

  it.each([
    "Enter",
    "shift+Enter",
    "a",
    "shift+a",
    "1",
    "?",
    "Space",
    "mod+s",
    "mod+shift+s",
    "ctrl+alt+Delete",
  ])("is the one that %s writes, on either platform", (text) => {
    for (const platform of ["Linux x86_64", "MacIntel"]) {
      on(platform);
      const chord = readKeyChord(text);
      if (!isKeyChord(chord)) throw new Error(chord.problem);
      expect(takesKey([chord], pressOf(chord, platform === "MacIntel"))).toBe(true);
    }
  });

  it.each<[string, KeyPress]>([
    ["Enter", press("Enter", { shift: true })],
    ["Enter", press("Enter", { ctrl: true })],
    ["shift+Enter", press("Enter")],
    ["a", press("A", { shift: true })],
    ["a", press("a", { ctrl: true })],
    ["mod+s", press("s")],
    ["mod+s", press("S", { ctrl: true, shift: true })],
    ["mod+s", press("s", { meta: true })],
    ["?", press("/")],
    ["/", press("/", { alt: true })],
    ["ArrowUp", press("ArrowDown")],
    ["Space", press("Enter")],
    ["alt+1", press("¡", { alt: true, code: "Digit1" })],
  ])("is not %s with another key or modifier", (text, pressed) => {
    on("Win32");
    expect(takes(text, pressed)).toBe(false);
  });

  it.each<[what: string, text: string, platform: string, pressed: KeyPress]>([
    ["a letter under Caps Lock", "mod+s", "Win32", press("S", { ctrl: true })],
    ["a character Shift makes", "?", "Win32", press("?", { shift: true })],
    ["a character Option makes", "@", "MacIntel", press("@", { alt: true })],
    ["the Command key", "mod+s", "MacIntel", press("s", { meta: true })],
    [
      "the key of the letter in another alphabet",
      "mod+s",
      "Win32",
      press("ы", { ctrl: true, code: "KeyS" }),
    ],
    [
      "the key that Option writes another with",
      "alt+s",
      "MacIntel",
      press("ß", { alt: true, code: "KeyS" }),
    ],
    [
      "the place of a digit, which Option writes another character with",
      "alt+1",
      "MacIntel",
      press("¡", { alt: true, code: "Digit1" }),
    ],
    [
      "the place of a character Option writes another in",
      "alt+/",
      "iPad",
      press("÷", { alt: true, code: "Slash" }),
    ],
    [
      "the place of a character that is written with Shift",
      "alt+?",
      "MacIntel",
      press("¿", { alt: true, shift: true, code: "Slash" }),
    ],
    [
      "the character that Option writes in another place",
      "alt+[",
      "MacIntel",
      press("[", { alt: true, code: "Digit5" }),
    ],
  ])("is told by %s", (_what, text, platform, pressed) => {
    on(platform);
    expect(takes(text, pressed)).toBe(true);
  });

  it("is that of the letter a layout has there, and not of the one another has", () => {
    on("Win32");
    const dvorak = press("o", { ctrl: true, code: "KeyS" });
    expect([takes("mod+o", dvorak), takes("mod+s", dvorak)]).toEqual([true, false]);
  });

  it("is no shortcut where nothing is held", () => {
    on("Win32");
    expect(takes("s", press("ы", { code: "KeyS" }))).toBe(false);
  });
});

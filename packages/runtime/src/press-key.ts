import { type KeyChord, pressOf } from "./key-chord.ts";

/** Presses `chord` in `el`, and answers whether a reducer of the app takes it. */
export function pressKey(el: Element, chord: KeyChord): boolean {
  const { key, code, shift: shiftKey, ctrl: ctrlKey, alt: altKey, meta: metaKey } = pressOf(chord);
  const held = { shiftKey, ctrlKey, altKey, metaKey };
  return !el.dispatchEvent(
    new KeyboardEvent("keydown", { key, code, ...held, bubbles: true, cancelable: true }),
  );
}

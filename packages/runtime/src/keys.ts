import type { KeyChord, KeyPress } from "./key-chord.ts";

export const onApple = (): boolean =>
  /Mac|iPhone|iPad|iPod/.test(globalThis.navigator?.platform ?? "");

/** Whether `press` is `chord`, with the modifiers it names held and no other. */
function isPressed({ key, held }: KeyChord, press: KeyPress, apple: boolean): boolean {
  const mod = held.includes("mod");
  if (press.ctrl !== (held.includes("ctrl") || (mod && !apple))) return false;
  if (press.meta !== (held.includes("meta") || (mod && apple))) return false;
  const isLetter = /^[a-z]$/.test(key);
  // Shift, and Option on an Apple keyboard, may be what makes a character that is no letter.
  const isMade = key.length === 1 && !isLetter;
  if (press.shift !== held.includes("shift") && !isMade) return false;
  if (press.alt !== held.includes("alt") && !(isMade && apple && press.alt)) return false;
  if (!isLetter) return press.key === (key === "Space" ? " " : key);
  const typed = press.key.toLowerCase();
  if (typed === key || /^[a-z]$/.test(typed)) return typed === key;
  // A shortcut is pressed on the same key where the layout has another alphabet on it.
  return (press.ctrl || press.alt || press.meta) && press.code === `Key${key.toUpperCase()}`;
}

/** Whether `press` is one of `chords`, the keys a reducer takes. */
export const takesKey = (
  chords: readonly KeyChord[],
  press: KeyPress,
  apple: boolean = onApple(),
): boolean => chords.some((chord) => isPressed(chord, press, apple));

import { onApple, takesKey } from "./keys.ts";
import { levenshtein, nearestNames } from "./text-distance.ts";

/** What a key can be pressed with. `mod` is the Command key on an Apple device, and Ctrl elsewhere. */
export type KeyModifier = "mod" | "ctrl" | "shift" | "alt" | "meta";

/** A key with the modifiers held as it is pressed, as `"mod+shift+s"` writes it. */
export type KeyChord = { readonly key: string; readonly held: readonly KeyModifier[] };

/** Why a text writes no key, and the ones it was likely meant to. */
export type NoKeyChord = { readonly problem: string; readonly meant: readonly string[] };

const MODIFIERS: readonly KeyModifier[] = ["mod", "ctrl", "shift", "alt", "meta"];

/** The keys that write no character, as `KeyboardEvent.key` has them, and `Space`, for its `" "`. */
const NAMED: readonly string[] = [
  "Enter",
  "Tab",
  "Space",
  "Escape",
  "Backspace",
  "Delete",
  "Insert",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "ContextMenu",
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
];

/** What other programs and keyboards call them, in lowercase. */
const ALSO_CALLED: ReadonlyMap<string, string> = new Map([
  ["cmd", "mod"],
  ["command", "mod"],
  ["cmdorctrl", "mod"],
  ["commandorcontrol", "mod"],
  ["controlormeta", "mod"],
  ["control", "ctrl"],
  ["option", "alt"],
  ["opt", "alt"],
  ["win", "meta"],
  ["super", "meta"],
  ["return", "Enter"],
  ["esc", "Escape"],
  ["spacebar", "Space"],
  [" ", "Space"],
  ["del", "Delete"],
  ["ins", "Insert"],
  ["up", "ArrowUp"],
  ["down", "ArrowDown"],
  ["left", "ArrowLeft"],
  ["right", "ArrowRight"],
  ["pgup", "PageUp"],
  ["pgdn", "PageDown"],
  ["plus", "+"],
]);

const isLetter = (key: string): boolean => /^[a-z]$/.test(key);

/** `part` as a chord writes it, where it is another spelling of one of `known`. */
function respelled(part: string, known: readonly string[]): string | undefined {
  const lower = part.toLowerCase();
  const name = ALSO_CALLED.get(lower) ?? known.find((one) => one.toLowerCase() === lower);
  return name !== undefined && known.includes(name) ? name : undefined;
}

/** Those of `known` that `part` is, or is a slip away from. */
function meantBy(part: string, known: readonly string[]): readonly string[] {
  const same = respelled(part, known);
  if (same !== undefined) return [same];
  return nearestNames(part, known).filter(
    (name) => levenshtein(part, name) * 3 <= Math.max(part.length, name.length),
  );
}

/** What one character writes, `undefined` where `key` is not one. */
function characterOf(key: string): string | undefined {
  if ([...key].length !== 1 || key === " ") return undefined;
  const lower = key.toLowerCase();
  return isLetter(lower) ? lower : key;
}

/** The key and the modifiers that `text` writes, or why it writes none. */
export function readKeyChord(text: string): KeyChord | NoKeyChord {
  // The "+" that joins them may be the key as well.
  const at = /^\+$|\+\+$/.test(text) ? text.length - 1 : text.lastIndexOf("+") + 1;
  const key = text.slice(at);
  const parts = at === 0 ? [] : text.slice(0, at - 1).split("+");
  const held = parts.map((part) => meantBy(part, MODIFIERS));
  const character = characterOf(key);
  const names = character === undefined ? meantBy(key, NAMED) : [character];
  // Which characters Shift makes is up to the keyboard.
  const isMade = character !== undefined && !isLetter(character);
  const needed = new Set(held.flat());
  if (isMade) needed.delete("shift");
  const meant =
    key !== "" && held.every((one) => one.length === 1)
      ? names.map((name) => [...needed, name].join("+"))
      : [];
  if (meant[0] === text) return { key: names[0] as string, held: [...needed] as KeyModifier[] };

  const unheld = parts.find((part) => respelled(part, MODIFIERS) === undefined);
  const reason = ((): string => {
    if (unheld !== undefined) return `: "${unheld}" is not one of ${MODIFIERS.join(", ")}`;
    if (key === "" || respelled(key, MODIFIERS) !== undefined) return ": it names none to press";
    if (character === undefined && respelled(key, NAMED) === undefined) {
      return `: "${key}" is neither one character nor one of ${NAMED.join(", ")}`;
    }
    if (isMade && parts.some((part) => respelled(part, MODIFIERS) === "shift")) {
      return `: "${character}" is that character with Shift or without`;
    }
    return "";
  })();
  const likely = meant.length > 3 ? [] : meant;
  const asked = likely.map((one) => `"${one}"`).join(" or ");
  return {
    problem: `"${text}" writes no key${reason}${asked && ` — did you mean ${asked}?`}`,
    meant: likely,
  };
}

export const isKeyChord = (read: KeyChord | NoKeyChord): read is KeyChord => "key" in read;

/** What is told of a press: the fields a `ui.key` event has. */
export type KeyPress = {
  readonly key: string;
  readonly code: string;
  readonly shift: boolean;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly meta: boolean;
};

/** The `key` a keyboard tells of for a chord's, with Shift held or not. */
const toldKey = (key: string, shift: boolean): string =>
  key === "Space" ? " " : shift && isLetter(key) ? key.toUpperCase() : key;

/** The press that `chord` is, on a keyboard of the US layout. */
export function pressOf({ key, held }: KeyChord, isApple: boolean = onApple()): KeyPress {
  const holds = (modifier: KeyModifier): boolean => held.includes(modifier);
  const code = isLetter(key)
    ? `Key${key.toUpperCase()}`
    : /^\d$/.test(key)
      ? `Digit${key}`
      : key.length > 1
        ? key
        : "";
  return {
    key: toldKey(key, holds("shift")),
    code,
    shift: holds("shift"),
    ctrl: holds("ctrl") || (holds("mod") && !isApple),
    alt: holds("alt"),
    meta: holds("meta") || (holds("mod") && isApple),
  };
}

/** Whether `press` is one of `chords` on any keyboard. */
export const mayTake = (chords: readonly KeyChord[], press: KeyPress): boolean =>
  takesKey(chords, press, true) || takesKey(chords, press, false);

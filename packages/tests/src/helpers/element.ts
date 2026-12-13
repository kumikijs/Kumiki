import { randomUUID } from "node:crypto";

/** An element of a tag `defineKumikiElement` defined, with the slot writes it adds. */
export type SlotElement = HTMLElement & {
  setSlot(name: string, value: unknown): boolean;
  setSlots(values: Record<string, unknown>): boolean;
};

/** A tag starting with `base` that no earlier run has taken, since a tag is defined once per window. */
export function freshTag(base: string): string {
  return `${base}-${randomUUID()}`;
}

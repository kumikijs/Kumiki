const page = globalThis as { __kumikiState__?: Record<string, unknown> };
const made = page.__kumikiState__ ?? {};
page.__kumikiState__ = made;

/**
 * What `make` returned for `name` to the first copy of the runtime on the page that asked. An app
 * that carries its own copy can be given the renderers or the episode logger of another, and what
 * one of them notes of an element is for the other to read. Copies of different versions meet here
 * too: what a name holds never changes its shape, and a new shape takes a new name.
 */
export function pageState<T extends object>(name: string, make: () => T): T {
  const state = made[name] ?? make();
  made[name] = state;
  return state as T;
}

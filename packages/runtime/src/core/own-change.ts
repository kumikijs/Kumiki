/** How many changes of the page the runtime is making, each inside another. */
let running = 0;

/**
 * Runs `change`, which takes elements off the page, moves them or gives one its focus back. A
 * browser fires `blur`, `focus` and `change` for that at once, inside `change`, as it does when the
 * user leaves a control, and no reducer is to hear of those.
 */
export function asOwnChange<T>(change: () => T): T {
  running++;
  try {
    return change();
  } finally {
    running--;
  }
}

/** Whether what happens now follows from the runtime's own change of the page. */
export const inOwnChange = (): boolean => running > 0;

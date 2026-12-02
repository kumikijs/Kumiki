let count = 0;

/** One more than the last call in this evaluation of the module. */
export function bump(): number {
  count += 1;
  return count;
}

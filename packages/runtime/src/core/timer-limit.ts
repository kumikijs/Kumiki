/** `setTimeout` keeps a delay in 32 bits: a longer one fires at once, as 0 does. */
export const MAX_TIMER_MS: number = 2 ** 31 - 1;

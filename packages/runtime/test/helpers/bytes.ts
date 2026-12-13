/** A `Bytes` value as the runtime holds it, from its bytes. */
export const bytes = (...b: number[]): Uint8Array => new Uint8Array(b);

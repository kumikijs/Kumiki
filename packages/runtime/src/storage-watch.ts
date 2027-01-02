import type { EffectResult, GiveItem } from "./core.ts";
import { failed, readStored, type StoredRead } from "./effects-storage.ts";

/**
 * Gives what another tab stores under the key as it does, and `None` as it takes it away. The
 * browser tells a page nothing of what it stores itself.
 */
export function storageWatch(
  input: unknown,
  signal: AbortSignal,
  item: GiveItem,
): Promise<EffectResult> {
  const request = input as StoredRead;
  const stored = globalThis.localStorage;
  return new Promise((resolve) => {
    let ended = false;
    let read = Promise.resolve();
    const onStorage = ({ key, newValue, storageArea }: StorageEvent): void => {
      // A `clear()` names no key.
      if (storageArea !== stored || (key !== null && key !== request.key)) return;
      read = read.then(async () => {
        const result = await readStored("localStorage", request, () => newValue);
        if (ended) return;
        if (result.kind === "ok") item(result.value);
        else end({ ...result, final: true });
      });
    };
    const end = (result: EffectResult): void => {
      ended = true;
      window.removeEventListener("storage", onStorage);
      resolve(result);
    };
    window.addEventListener("storage", onStorage);
    signal.addEventListener("abort", () => end(failed("aborted")), { once: true });
  });
}

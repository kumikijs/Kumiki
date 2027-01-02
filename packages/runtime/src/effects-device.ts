import type { EffectResult } from "./core.ts";

/** A failure; `final` where another attempt would meet it again. */
const failed = (message: string, final = false): EffectResult => ({
  kind: "err",
  value: { message },
  final,
});
const refused = (message: string): EffectResult => failed(message, true);

/** Puts `text` on the clipboard. */
export async function clipboardWrite(text: unknown): Promise<EffectResult> {
  // Not on a page served over plain HTTP, which the DOM's types do not say.
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (!clipboard) return refused("unavailable");
  try {
    await clipboard.writeText(text as string);
    return { kind: "ok", value: null };
  } catch (e) {
    const denied = (e as Partial<DOMException> | null)?.name === "NotAllowedError";
    return denied ? refused("permission denied") : failed(String(e));
  }
}

type FileRequest = { name: string; type?: string; text: string };

/** How long a browser may take to start on a file that it asks where to save. */
const SAVING_MS = 60_000;

/** Has the browser save a file, as it does one that a link downloads. */
export function fileSave(request: unknown): EffectResult {
  const { name, type = "text/plain", text } = request as FileRequest;
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  // Of no document, so that no listener of the page takes the press for one of its links.
  link.click();
  const revoking: unknown = setTimeout(() => URL.revokeObjectURL(url), SAVING_MS);
  // Under Node, where a page is checked, nobody saves the file, and the process need not wait.
  (revoking as { unref?(): void }).unref?.();
  return { kind: "ok", value: null };
}

type PositionRequest = { "high-accuracy"?: boolean; timeout?: number; "max-age"?: number };

/** `GeolocationPositionError.code`, which has no name for the value on the error itself. */
const DENIED = 1;
const TIMEOUT = 3;

/** Asks the device where it is. */
export function geoRead(request: unknown, signal?: AbortSignal): Promise<EffectResult> {
  const asked = (request ?? {}) as PositionRequest;
  return new Promise((resolve) => {
    // The browser has no way to give the question up, so an abort answers in its place.
    if (signal?.aborted) return resolve(refused("aborted"));
    signal?.addEventListener("abort", () => resolve(refused("aborted")), { once: true });
    const geolocation = navigator.geolocation as Geolocation | null | undefined;
    if (!geolocation) return resolve(refused("unavailable"));
    geolocation.getCurrentPosition(
      ({ coords: { latitude, longitude, accuracy } }) =>
        resolve({ kind: "ok", value: { latitude, longitude, accuracy } }),
      ({ code }) =>
        resolve(
          code === DENIED
            ? refused("permission denied")
            : failed(code === TIMEOUT ? "timeout" : "unavailable"),
        ),
      {
        enableHighAccuracy: asked["high-accuracy"] ?? false,
        timeout: asked.timeout ?? Number.POSITIVE_INFINITY,
        maximumAge: asked["max-age"] ?? 0,
      },
    );
  });
}

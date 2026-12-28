import { clipboardWrite, type EffectResult, geoRead } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";

/** Stands `value` in for `navigator[name]`, as a browser that has it, or has it not, would. */
const onNavigator = (name: "clipboard" | "geolocation", value: unknown): void => {
  vi.spyOn(navigator, name, "get").mockReturnValue(value as never);
};

afterEach(() => {
  vi.restoreAllMocks();
});

const denied = (): DOMException => new DOMException("Write permission denied.", "NotAllowedError");

const failure = (message: string, final: boolean): EffectResult => ({
  kind: "err",
  value: { message },
  final,
});

describe("clipboardWrite", () => {
  it("puts the text on the clipboard, and answers Unit", async () => {
    const writeText = vi.fn(async () => {});
    onNavigator("clipboard", { writeText });

    expect(await clipboardWrite("hello")).toEqual({ kind: "ok", value: null });
    expect(writeText.mock.calls).toEqual([["hello"]]);
  });

  it("writes before it yields, while the press that asked for it is still the browser's reason to allow it", () => {
    const writeText = vi.fn(async () => {});
    onNavigator("clipboard", { writeText });

    void clipboardWrite("hello");

    expect(writeText).toHaveBeenCalledOnce();
  });

  it.each([
    [
      "the browser refuses it",
      { writeText: () => Promise.reject(denied()) },
      failure("permission denied", true),
    ],
    ["the page has no clipboard, as over plain HTTP", undefined, failure("unavailable", true)],
    [
      "anything else goes wrong",
      { writeText: () => Promise.reject(new DOMException("Busy", "DataError")) },
      failure("DataError: Busy", false),
    ],
  ])("fails with a message where %s", async (_, clipboard, expected) => {
    onNavigator("clipboard", clipboard);

    expect(await clipboardWrite("hello")).toEqual(expected);
  });
});

type Ask = Geolocation["getCurrentPosition"];

const geolocation = (ask: Ask): void =>
  onNavigator("geolocation", { getCurrentPosition: vi.fn(ask) });

const TOKYO = { latitude: 35.68, longitude: 139.77, accuracy: 20 };

const position = {
  coords: { ...TOKYO, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
  timestamp: 0,
} as GeolocationPosition;

const positionError = (code: number) =>
  ({ code, message: "as the browser words it" }) as GeolocationPositionError;

describe("geoRead", () => {
  it("answers the position with the three fields every device gives", async () => {
    geolocation((found) => found(position));

    expect(await geoRead(undefined)).toEqual({ kind: "ok", value: TOKYO });
  });

  it.each([
    [
      "nothing",
      undefined,
      { enableHighAccuracy: false, timeout: Number.POSITIVE_INFINITY, maximumAge: 0 },
    ],
    [
      "each field",
      { "high-accuracy": true, timeout: 5000, "max-age": 60_000 },
      { enableHighAccuracy: true, timeout: 5000, maximumAge: 60_000 },
    ],
  ])("asks the browser by what the request holds: %s", async (_, request, options) => {
    geolocation((found) => found(position));

    await geoRead(request);

    expect(vi.mocked(navigator.geolocation.getCurrentPosition).mock.calls[0]?.[2]).toEqual(options);
  });

  it.each([
    [1, failure("permission denied", true)],
    [2, failure("unavailable", false)],
    [3, failure("timeout", false)],
  ])("fails with a message of its own for the browser's code %i", async (code, expected) => {
    geolocation((_, failed) => failed?.(positionError(code)));

    expect(await geoRead(undefined)).toEqual(expected);
  });

  it("fails where the page has no geolocation", async () => {
    onNavigator("geolocation", null);

    expect(await geoRead(undefined)).toEqual(failure("unavailable", true));
  });

  it("answers an abort, though the browser goes on asking", async () => {
    geolocation(() => {});
    const ctl = new AbortController();

    const answer = geoRead(undefined, ctl.signal);
    ctl.abort();

    expect(await answer).toEqual(failure("aborted", true));
  });

  it("asks nothing once aborted", async () => {
    geolocation((found) => found(position));

    expect(await geoRead(undefined, AbortSignal.abort())).toEqual(failure("aborted", true));
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });
});

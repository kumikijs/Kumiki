import { storageWatch, storageWrite } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";

afterEach(() => localStorage.clear());

/** As the browser tells this page that another tab stored `newValue` under `key`. */
function elsewhere(key: string | null, newValue: string | null, storageArea = localStorage): void {
  window.dispatchEvent(new StorageEvent("storage", { key, newValue, storageArea }));
}

function watch(decode: unknown = "json") {
  const ctl = new AbortController();
  const items: unknown[] = [];
  const result = storageWatch({ key: "cart", decode }, ctl.signal, (item) => items.push(item));
  const settled = async () => {
    await new Promise((done) => setTimeout(done, 0));
    return items;
  };
  return { result, settled, stop: () => ctl.abort() };
}

const some = (value: unknown) => ({ _tag: "Some", _0: value });
const none = { _tag: "None" };

describe("storage.watch", () => {
  it("gives what another tab stores under the key, and None as it is removed", async () => {
    const { settled } = watch();
    elsewhere("cart", "[1]");
    elsewhere("cart", "[1,2]");
    elsewhere("cart", null);
    expect(await settled()).toEqual([some([1]), some([1, 2]), none]);
  });

  it("gives None as another tab clears the whole storage", async () => {
    const { settled } = watch();
    elsewhere(null, null);
    expect(await settled()).toEqual([none]);
  });

  it("passes over another key, and the storage of the session", async () => {
    const { settled } = watch();
    elsewhere("theme", "1");
    elsewhere("cart", "1", sessionStorage);
    expect(await settled()).toEqual([]);
  });

  it("reads a value as storage.write stores it", async () => {
    await storageWrite({ key: "cart", value: [Number.NaN] });
    const { settled } = watch();
    elsewhere("cart", localStorage.getItem("cart"));
    expect(await settled()).toEqual([some([Number.NaN])]);
  });

  it("fails at a value the decoder refuses, and watches no more", async () => {
    const { result, settled } = watch();
    elsewhere("cart", "{");
    elsewhere("cart", "1");
    expect(await result).toMatchObject({
      kind: "err",
      final: true,
      value: expect.stringMatching(/^decode failed: the text under "cart"/),
    });
    elsewhere("cart", "2");
    expect(await settled()).toEqual([]);
  });

  it("watches no more once it is stopped", async () => {
    const { result, settled, stop } = watch();
    stop();
    expect(await result).toEqual({ kind: "err", value: "aborted" });
    elsewhere("cart", "1");
    expect(await settled()).toEqual([]);
  });
});

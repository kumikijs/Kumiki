import { expect, it } from "vitest";
import * as _stdlibCore from "../src/stdlib.ts";

/**
 * A `File` as a browser has one: its fields are getters on the prototype, so it has none of its
 * own. happy-dom's has them as fields, so the test builds one on the prototype alone.
 */
const browserFile = (): File => Object.create(File.prototype) as File;

it("writes a File as its three fields and the handle on the picked file", () => {
  const file = { name: "a.txt", size: 3, type: "text/plain", _file: browserFile() };
  expect(_stdlibCore.show(file)).toBe('{name: "a.txt", size: 3, type: "text/plain", _file: {}}');
});

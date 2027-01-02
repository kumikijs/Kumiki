import { describe, expect, it } from "vitest";
import { payloadOf } from "./helpers/test-runners.ts";

describe("the key a test hands a reducer", () => {
  it("has nothing held but what the test writes", () => {
    const { $el, $event } = payloadOf({ kind: "ui", ev: "key" }, { key: "Enter", shift: true });
    const pressed = { key: "Enter", shift: true, ctrl: false, alt: false, meta: false };
    expect([$el, $event]).toEqual([pressed, pressed]);
  });

  it("is nothing another event has", () => {
    expect(payloadOf({ kind: "ui", ev: "click" }, { id: "go" }).$event).toEqual({ id: "go" });
  });
});

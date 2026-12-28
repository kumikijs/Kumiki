import { _setPathHelper } from "@kumikijs/runtime";
import { describe, expect, it } from "vitest";
import { lent, owned, writable } from "../src/core/owned.ts";
import * as s from "../src/stdlib.ts";

describe("a write into what a run has copied", () => {
  it("copies a container once, and goes into the copy from then on", () => {
    const own = owned();
    const live = { a: 1 };
    const first = s.mapInsert(live, "b", 2, own);
    const second = s.mapInsert(first, "c", 3, own);
    expect(second).toBe(first);
    expect(second).toEqual({ a: 1, b: 2, c: 3 });
    expect(live).toEqual({ a: 1 });
  });

  it("copies each container along a path, and no other", () => {
    const own = owned();
    const beside = { n: 0 };
    const live = { x: { n: 0 }, beside };
    const first = _setPathHelper(live, ["x", "n"], 1, undefined, own) as typeof live;
    const second = _setPathHelper(first, ["x", "n"], 2, undefined, own) as typeof live;
    expect(second).toBe(first);
    expect(second.x).toBe(first.x);
    expect(second).toEqual({ x: { n: 2 }, beside: { n: 0 } });
    expect(second.beside).toBe(beside);
    expect(live).toEqual({ x: { n: 0 }, beside: { n: 0 } });
  });

  it("is made to a copy again once the container was lent", () => {
    const own = owned();
    const first = s.setAdd({}, "a", own);
    expect(lent(own, first)).toBe(first);
    const second = s.setAdd(first, "b", own);
    expect(first).toEqual({ a: true });
    expect(second).toEqual({ a: true, b: true });
  });

  it("is made to a copy of what a lent container holds, too", () => {
    const own = owned();
    const first = _setPathHelper({ x: { n: 0 } }, ["x", "n"], 1, undefined, own);
    const { x } = lent(own, first) as { x: { n: number } };
    _setPathHelper(first, ["x", "n"], 2, undefined, own);
    expect(x).toEqual({ n: 1 });
  });

  it("leaves what is around a lent container to be written in place", () => {
    const own = owned();
    const first = _setPathHelper({ x: { n: 0 } }, ["x", "n"], 1, undefined, own) as {
      x: { n: number };
    };
    const x = lent(own, first.x);
    const second = _setPathHelper(first, ["x", "n"], 2, undefined, own);
    expect(second).toBe(first);
    expect(x).toEqual({ n: 1 });
  });

  it("keeps a List a List, and a key named __proto__ an entry", () => {
    const own = owned();
    const xs = s.listPush(s.listPush([1], 2, own), 3, own);
    expect(xs).toEqual([1, 2, 3]);
    const m = s.mapInsert(s.mapInsert({}, "a", 1, own), "__proto__", { b: 2 }, own);
    expect(Object.getPrototypeOf(m)).toBe(Object.prototype);
    expect(Object.keys(m)).toEqual(["a", "__proto__"]);
    expect(Object.keys(s.mapRemove(m, "__proto__", own))).toEqual(["a"]);
  });

  it("copies at every write where there is no run", () => {
    const xs = [1];
    expect(writable(xs)).toEqual(xs);
    expect(writable(xs)).not.toBe(xs);
  });
});

describe("the refinements of a slot a run writes in place", () => {
  /** A gate that keeps what it is asked, and refuses a value holding `bad`. */
  const gate = () => {
    const asked: unknown[] = [];
    const refineFailure = (v: unknown, at?: unknown) => {
      asked.push(at);
      return JSON.stringify(v).includes("bad") ? { kind: "k", args: [], path: [] } : undefined;
    };
    return { asked, metas: { m: { refineFailure } } };
  };

  it("are asked of the whole value once, and then of each entry written", () => {
    const { asked, metas } = gate();
    const own = owned();
    const refused: { slot: string; value: unknown }[] = [];
    const write = (m: Record<string, unknown>, k: string) =>
      s.slotWrite(metas, refused, "m", s.mapInsert(m, k, 1, own), own, [], true) as typeof m;
    write(write({ z: 0 }, "a"), "b");
    expect(asked).toEqual([undefined, [{ at: "b", put: true }]]);
    expect(refused).toEqual([]);
  });

  it("are asked of the whole value again once it was lent", () => {
    const { asked, metas } = gate();
    const own = owned();
    const at = [{ at: "x", put: true as const }];
    const write = (m: unknown) => s.slotWrite(metas, [], "m", s.setPath(m, at, 1, own), own, at);
    write(lent(own, write({})));
    expect(asked).toEqual([undefined, undefined]);
  });

  it("report the value as it was refused", () => {
    const { metas } = gate();
    const own = owned();
    const refused: { slot: string; value: unknown }[] = [];
    const m = s.slotWrite(metas, refused, "m", s.mapInsert({}, "bad", 1, own), own);
    s.mapInsert(m as Record<string, unknown>, "later", 1, own);
    expect(refused).toEqual([{ slot: "m", value: { bad: 1 } }]);
  });
});

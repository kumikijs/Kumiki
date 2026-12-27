import { describe, expect, it } from "vitest";
import {
  COUNTER,
  call,
  callOnce,
  FIX_COUNTER_TESTS,
  FIX_FAILING_SINGLE,
  FIX_TEST_THROWS,
  flag,
  withClient,
} from "./helpers/client.ts";

type Report = {
  total: number;
  passed: number;
  failed: number;
  results: Array<{ name: string; pass: boolean }>;
};

describe("kumiki_test", { timeout: 30000 }, () => {
  it("runs in-language tests and returns a structured pass/fail report", async () => {
    const res = await callOnce("kumiki_test", { path: FIX_COUNTER_TESTS });
    expect(res.isError).toBe(false);
    const parsed = JSON.parse(res.body) as Report;
    expect(parsed).toMatchObject({ total: 2, passed: 2, failed: 0 });
    expect(parsed.results.map((r) => r.name).sort()).toEqual(["dec-works", "inc-works"]);
  });

  it("reports each file's own tests to calls made in parallel", async () => {
    const reports = await withClient((client) =>
      Promise.all(
        [FIX_COUNTER_TESTS, FIX_FAILING_SINGLE, COUNTER].map((path) =>
          call(client, "kumiki_test", { path }),
        ),
      ),
    );
    expect(
      reports.map((r) => (JSON.parse(r.body) as Report).results.map((t) => t.name).sort()),
    ).toEqual([["dec-works", "inc-works"], ["greet-should-say-planet"], []]);
    expect(reports.map((r) => r.isError)).toEqual([false, true, false]);
  });

  it("supports a prefix filter", async () => {
    const res = await callOnce("kumiki_test", { path: FIX_COUNTER_TESTS, filter: "inc-*" });
    const parsed = JSON.parse(res.body) as Report;
    expect(parsed.total).toBe(1);
    expect(parsed.results[0]?.name).toBe("inc-works");
  });

  it("returns the error of a test whose body threw, beside the file's other results", async () => {
    const res = await callOnce("kumiki_test", { path: FIX_TEST_THROWS });
    expect(res.isError).toBe(true);
    expect(JSON.parse(res.body)).toMatchObject({
      total: 2,
      passed: 1,
      failed: 1,
      results: [
        {
          name: "seed-panics",
          pass: false,
          error: "Index 3 is out of range for a List of length 1",
        },
        { name: "inc-works", pass: true },
      ],
    });
  });

  it("flags a failing test run and a filter that matches nothing", async () => {
    expect(await flag("kumiki_test", { path: FIX_FAILING_SINGLE })).toBe(true);
    expect(await flag("kumiki_test", { path: FIX_COUNTER_TESTS, filter: "nope*" })).toBe(true);
  });

  it("reports no tests for a file without any, after a file with a failing one", async () => {
    await withClient(async (client) => {
      const first = await call(client, "kumiki_test", { path: FIX_FAILING_SINGLE });
      expect(first.isError).toBe(true);
      expect(JSON.parse(first.body)).toMatchObject({ total: 1, failed: 1 });
      const res = await call(client, "kumiki_test", { path: COUNTER });
      expect(res.isError).toBe(false);
      expect(JSON.parse(res.body)).toEqual({
        total: 0,
        passed: 0,
        failed: 0,
        filter: null,
        results: [],
      });
    });
  });

  it("flags a filter on a file without tests, after a file whose tests it matches", async () => {
    await withClient(async (client) => {
      expect((await call(client, "kumiki_test", { path: FIX_COUNTER_TESTS })).isError).toBe(false);
      const res = await call(client, "kumiki_test", { path: COUNTER, filter: "inc-*" });
      expect(res.isError).toBe(true);
      expect(JSON.parse(res.body)).toEqual({
        total: 0,
        passed: 0,
        failed: 0,
        filter: "inc-*",
        results: [],
      });
    });
  });
});

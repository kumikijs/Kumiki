import { testFile } from "@kumikijs/cli";
import { regression } from "@kumikijs/examples";
import { describe, expect, it } from "vitest";

describe("an episode-test whose log recorded a key named __proto__", () => {
  it("replays the example's log and expects the key from-log", async () => {
    const results = (await testFile(regression("episode-log-proto-key"))).map(
      ({ ms: _ms, ...result }) => result,
    );
    expect(results).toEqual([{ name: "replay-put", pass: true }]);
  });
});

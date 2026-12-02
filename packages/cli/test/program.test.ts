import { describe, expect, it, vi } from "vitest";
import { main } from "../src/program.ts";

// The verb's module fails as the program takes its registrar from it, from a frame in this file.
vi.mock("../src/commands/check.ts", () => ({
  get registerCheck(): never {
    throw new SyntaxError("TypeScript parameter property is not supported in strip-only mode");
  },
}));

describe("kumiki, when the module of the verb a run names fails to load", () => {
  it("names the verb and carries the failure's stack, which is what names the file", async () => {
    const failure = await main(["node", "kumiki", "check", "app.kumiki"]).then(
      () => expect.unreachable("the run succeeded"),
      (e: unknown) => e as Error,
    );
    const cause = failure.cause as Error;
    expect(cause.message).toBe("TypeScript parameter property is not supported in strip-only mode");
    expect(failure.message).toBe(`could not load the 'check' command\n${cause.stack}`);
    expect(cause.stack).toContain("program.test.ts");
  });
});

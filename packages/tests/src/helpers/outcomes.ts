import { testFile } from "@kumikijs/cli";

/** Each test in the file at `path`: its name, whether it passed, and where it failed. */
export async function outcomesOf(path: string) {
  return (await testFile(path)).map((r) => [r.name, r.pass, r.pass ? "" : r.diffAt]);
}

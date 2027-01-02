import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type DevCmdOptions, startDevServer } from "@kumikijs/cli";

export type DevProgram = {
  url: string;
  /** Saves another text where the first one is. */
  save: (text: string) => void;
  /** Writes a file beside the program, or removes it. */
  saveBeside: (name: string, text: string | null) => void;
  close: () => Promise<void>;
};

/**
 * `kumiki dev` on a program of `text`, in a directory of its own. `file` is where the text goes, by
 * default the program itself: one below `app.kumiki` makes that a program directory. `beside` are the
 * texts of the files beside the program.
 */
export async function devProgram(
  text: string,
  {
    file = "app.kumiki",
    beside = {},
    ...options
  }: DevCmdOptions & { file?: string; beside?: Record<string, string> } = {},
): Promise<DevProgram> {
  const dir = mkdtempSync(join(tmpdir(), "kumiki-e2e-dev-"));
  const path = join(dir, file);
  const save = (next: string) => writeFileSync(path, next);
  mkdirSync(dirname(path), { recursive: true });
  const saveBeside = (name: string, next: string | null) =>
    next === null ? rmSync(join(dir, name)) : writeFileSync(join(dir, name), next);
  save(text);
  for (const [name, content] of Object.entries(beside)) saveBeside(name, content);
  const { server, url } = await startDevServer(join(dir, "app.kumiki"), { port: 0, ...options });
  return {
    url,
    save,
    saveBeside,
    close: async () => {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

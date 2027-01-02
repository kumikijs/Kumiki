import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type DevCmdOptions, startDevServer } from "@kumikijs/cli";

export type DevProgram = {
  url: string;
  /** Saves another text where the first one is. */
  save: (text: string) => void;
  close: () => Promise<void>;
};

/**
 * `kumiki dev` on a program of `text`, in a directory of its own. `file` is where the text goes, by
 * default the program itself: one below `app.kumiki` makes that a program directory.
 */
export async function devProgram(
  text: string,
  { file = "app.kumiki", ...options }: DevCmdOptions & { file?: string } = {},
): Promise<DevProgram> {
  const dir = mkdtempSync(join(tmpdir(), "kumiki-e2e-dev-"));
  const path = join(dir, file);
  const save = (next: string) => writeFileSync(path, next);
  mkdirSync(dirname(path), { recursive: true });
  save(text);
  const { server, url } = await startDevServer(join(dir, "app.kumiki"), { port: 0, ...options });
  return {
    url,
    save,
    close: async () => {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

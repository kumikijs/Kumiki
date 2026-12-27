#!/usr/bin/env node

import { enableCompileCache } from "node:module";

// Node compiles a module as it loads it, so the cache must be on before the program loads: only a
// module imported after this call is read back from the cache on the next run.
enableCompileCache();
const { main } = await import("./program.ts");
await main(process.argv).catch((e: unknown) => {
  console.error(String(e));
  process.exit(1);
});

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { clearStorage, installTestDoubles } from "@kumikijs/cli";
import { afterAll, beforeEach } from "vitest";

installTestDoubles();

beforeEach(() => {
  clearStorage();
});

// The CLI's loader registers happy-dom's global window over the file's the first time it runs an
// app. The registration outlives the module that made it, so the next file's loader, evaluated
// afresh, would register a second time and be refused; it ends with the file, as it did with the
// file's worker.
afterAll(async () => {
  if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
});

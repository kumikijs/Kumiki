import { afterAll } from "vitest";
import { builtinEnvironments } from "vitest/runtime";

// A setup file for a suite that runs many files on one worker (isolate: false) under the node
// environment. Each file sets up a happy-dom window of its own, as vitest's happy-dom environment
// does for a file of its own: no file sees the history, storage, listeners or timers another left,
// and the worker loads happy-dom once instead of once per file. List it first, so the setup files
// after it import their modules with the window already up.
const window = await builtinEnvironments["happy-dom"].setup(globalThis, {});
afterAll(() => window.teardown(globalThis));

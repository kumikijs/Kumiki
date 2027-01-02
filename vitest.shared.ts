export const sharedTestOptions: {
  globals: boolean;
  silent: "passed-only";
  include: string[];
  testTimeout: number;
} = {
  globals: true,
  silent: "passed-only",
  include: ["test/**/*.test.ts"],
  // Many tests compile and import a module; on a loaded machine the first import alone can pass vitest's 5s default.
  testTimeout: 30000,
};

/**
 * The module the CLI loads a program as. Node imports it and the copy of the runtime it asks for:
 * vitest would transform that copy for each load, and keep every one until its worker ends.
 */
export const loadedProgram: RegExp = /\/kumiki-smoke-[^/]+\/app\.mjs(?:\?|$)/;

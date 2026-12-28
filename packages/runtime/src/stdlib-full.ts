import { _stdlibCore } from "./stdlib-object.ts";
import { _stdlibTest } from "./testkit.ts";

const stdlib = { ..._stdlibCore, ..._stdlibTest };
export const _stdlib: Omit<typeof _stdlibCore, keyof typeof _stdlibTest> & typeof _stdlibTest =
  stdlib;
// Spread members get no excess-property check: a third spread in `stdlib` fails here instead of
// leaving the declared type behind the value.
_stdlib satisfies typeof stdlib;

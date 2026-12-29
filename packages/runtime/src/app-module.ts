// The types of the `app.js` that `kumiki build --module` writes, which its `app.d.ts` is made from.
// Nothing runs this file.
import type { AppShape } from "./core.ts";

export * from "./embed.ts";

/** The app as one instance, which everything that imports this module shares. */
declare const App: AppShape;
export default App;

/** Makes an instance of the app, with a state of its own. */
export declare function createApp(): AppShape;

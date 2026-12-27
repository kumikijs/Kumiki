import type { LoaderModule } from "vitepress";
import { type ServedPage, serveShowcase } from "./serve";

// VitePress runs `load` in Node as the site builds, and an importer of `data` receives its result.
declare const data: Record<string, ServedPage>;

export { data };

export default {
  watch: [
    "../../../packages/examples/apps/*/app.kumiki",
    "../../../packages/examples/apps/*/app.kumiki/**/*.kumiki",
    "../../../packages/examples/apps/*/app.http.json",
  ],
  load: serveShowcase,
} satisfies LoaderModule;

import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "kumiki",
    compatibilityDate: "2026-05-31",
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "404-page",
    },
    domains: ["kumikijs.dev"],
    // Off by default once a domain is set, which would leave branch previews without a URL.
    previewUrls: true,
  },
});

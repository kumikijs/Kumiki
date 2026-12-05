/** Empty the page and give it the two containers `kumiki dev`'s page has: `#app` and the panel's. */
export function setupHost(): void {
  document.body.replaceChildren();
  const app = document.createElement("div");
  app.id = "app";
  const panelHost = document.createElement("div");
  panelHost.id = "kumiki-dev-panel";
  document.body.append(app, panelHost);
}

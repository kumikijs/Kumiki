/** Empty the page and give it the container `kumiki dev`'s page has, with no panel in it yet. */
export function setupHost(): void {
  document.getElementById("kumiki-dev-panel")?.remove();
  document.body.replaceChildren();
  const app = document.createElement("div");
  app.id = "app";
  document.body.append(app);
}

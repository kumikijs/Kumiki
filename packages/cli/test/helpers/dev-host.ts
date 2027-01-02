/** The page `kumiki dev` serves in a new browser tab, with no panel in it yet. */
export function setupHost(): void {
  sessionStorage.clear();
  reloadHost();
}

/** The same page loaded again in that tab. */
export function reloadHost(): void {
  document.getElementById("kumiki-dev-panel")?.remove();
  document.body.replaceChildren();
  const app = document.createElement("div");
  app.id = "app";
  document.body.append(app);
}

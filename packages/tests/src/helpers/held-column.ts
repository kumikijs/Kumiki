import type { RuntimeDiagnostic } from "@kumikijs/runtime";
import { onTestFinished, vi } from "vitest";
import { click, mountApp } from "./dom.ts";
import { loadSource } from "./load.ts";

/** An app whose one page is a column of `children`, and whose `edit` button runs `edit`. */
export const program = (children: string, edit: string, defs = "") => `
slot xs   : List(Int) = [1, 2, 3]
slot open : Bool      = false
${defs}
reducer change on=ui.click(Edit) do= ${edit}
tile Edit = button(text="edit") {id: "edit"}
tile App  = column(Edit, column(${children}) {id: "held"})
app Beside
  caps   = []
  routes = {"/" -> App, "/404" -> App}
  init   = []`;

/**
 * Runs `edit` once. `from` is, for each child then in the column, the index of the child whose
 * element it is, or -1 for a new element.
 */
export async function edited(source: string) {
  const diagnostics: RuntimeDiagnostic[] = [];
  const { root, handle } = mountApp(await loadSource(source), {
    onDiagnostic: (d) => diagnostics.push(d),
  });
  onTestFinished(() => {
    handle.dispose();
    root.remove();
  });
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => errors.mockRestore());
  const held = root.querySelector("#held") as HTMLElement;
  const before = [...held.children];
  click(root, "edit");
  const after = [...(root.querySelector("#held") as HTMLElement).children];
  return {
    from: after.map((el) => before.indexOf(el)),
    texts: after.map((el) => el.textContent),
    sameColumn: root.querySelector("#held") === held,
    diagnostics,
    errors: errors.mock.calls.map(([line]) => String(line).split("\n")[0]),
  };
}

import { expect, it } from "vitest";
import { click, mountSourceWithErrors, shown, waitUntil } from "./helpers/dom.ts";

it("the input of a standard effect holds the default of a field the emit left out", async () => {
  const { root, errors } = await mountSourceWithErrors(`slot s : Text = "kept"
reducer save   on=ui.click(Save)   do= emit toast({kind: "info", text: "Saved"})
reducer landed on=toast.ok(_, $in) do= s := fmt("{0} {1}", $in.text, $in.duration.is-none)
tile Save = button(text="save")
tile Out  = text(s) {id: "out"}
tile App  = column(Save, Out)
app A caps=[notification.show] routes={"/" -> App, "/404" -> App}
`);
  click(root, "save");
  await waitUntil(() => shown(root, "out") === "Saved true");
  expect(errors).toEqual([]);
});

import { describe, expect, it } from "vitest";
import { click, mountSourceWithErrors, shown, waitUntil } from "./helpers/dom.ts";

const SOURCE = `slot s : Text = "kept"
reducer save   on=ui.click(Save)   do= emit toast({kind: "info", text: "Saved"})
reducer landed on=toast.ok(_, $in) do= s := fmt("{0} {1}", $in.text, $in.duration.is-none)
tile Save = button(text="save")
tile Call = button(text="call", onClick=landed)
tile Out  = text(s) {id: "out"}
tile App  = column(Save, Call, Out)
app A caps=[notification.show] routes={"/" -> App, "/404" -> App}
`;

describe("a standard effect's reducer that reads the effect's input", () => {
  it("reads the default of a field the emit left out", async () => {
    const { root, errors } = await mountSourceWithErrors(SOURCE);
    click(root, "save");
    await waitUntil(() => shown(root, "out") === "Saved true");
    expect(errors).toEqual([]);
  });

  it("fails where it is called by its name, which gives it no input", async () => {
    const { root, errors } = await mountSourceWithErrors(SOURCE);
    click(root, "call");
    expect(errors).toEqual([expect.stringContaining('error in reducer "landed"')]);
    expect(shown(root, "out")).toBe("kept");
  });
});

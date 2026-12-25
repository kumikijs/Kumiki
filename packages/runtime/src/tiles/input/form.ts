import type {
  BindSegment,
  TileCtx,
  TileNode,
  TilePatcher,
  TileProps,
  TileRenderer,
} from "../../core.ts";
import { bindLabel, judgeShownField, noteHeldSubmit, resolveApp } from "../../core.ts";
import type { InputHandlers } from "./_shared.ts";
import { INPUT_STATE, inputHandlers, reconcileId, setHandlers, tileId } from "./_shared.ts";

type BoundField = { slot: string; path: BindSegment[] };

/**
 * What the fields that hold `form`'s submit back bind, in the order the form binds them. A slot is
 * judged whole, so one that fails where no control of the form binds is named by itself.
 */
function failingFields(form: HTMLFormElement): string[] {
  const app = resolveApp(form);
  if (!app) return [];
  const fields = new Map<Node, BoundField>();
  for (const el of form.querySelectorAll<HTMLElement>("[data-kumiki-bind]")) {
    const state = INPUT_STATE.get(el);
    if (state?.bind) fields.set(el, { slot: state.bind, path: state.bindPath ?? [] });
  }
  const inForm = { contains: (el: Node | null) => el !== null && fields.has(el) };
  const fails = (slot: string, path?: BindSegment[]) =>
    !judgeShownField(app, slot, inForm, path).valid;

  const bound = [...fields.values()];
  const failingSlots = new Set(bound.map((f) => f.slot));
  for (const slot of failingSlots) if (!fails(slot)) failingSlots.delete(slot);
  const suspects = bound.filter((f) => failingSlots.has(f.slot));
  const failing = new Set(suspects.filter((f) => fails(f.slot, f.path)));
  const explained = new Set([...failing].map((f) => f.slot));
  const named = suspects.flatMap((f) => {
    if (failing.has(f)) return bindLabel(f.slot, f.path);
    return explained.has(f.slot) ? [] : f.slot;
  });
  return [...new Set(named)];
}

function formHandlers(node: {
  bind?: string;
  bindPath?: BindSegment[];
  props?: TileProps;
}): InputHandlers {
  const h: InputHandlers = inputHandlers(node);
  if (node.props?.onSubmit) h.onSubmit = node.props.onSubmit;
  return h;
}

export const formTile: TileRenderer<"form"> = (node, ctx: TileCtx) => {
  const form = document.createElement("form");
  form.dataset.kumikiTile = "form";
  const id = tileId(node);
  if (id) form.id = id;
  setHandlers(form, formHandlers(node));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const state = INPUT_STATE.get(form);
    if (!state?.onSubmit) return;
    const failing = failingFields(form);
    if (failing.length > 0) noteHeldSubmit(e, failing);
    else state.onSubmit(state.el ?? {});
  });
  for (const child of node.children as TileNode[]) {
    if (child != null) form.appendChild(ctx.render(child));
  }
  return form;
};

export const formPatcher: TilePatcher<"form"> = (el, _oldNode, newNode) => {
  const form = el as HTMLFormElement;
  reconcileId(form, newNode);
  setHandlers(form, formHandlers(newNode));
};

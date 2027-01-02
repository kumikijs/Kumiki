import type {
  AppShape,
  BindSegment,
  TileCtx,
  TileNode,
  TilePatcher,
  TileProps,
  TileRenderer,
} from "../../core.ts";
import {
  activeIn,
  attrValue,
  bindLabel,
  bindPathStartsWith,
  judgeShownField,
  noteHeldSubmit,
  resolveApp,
} from "../../core.ts";
import type { InputHandlers } from "./_shared.ts";
import {
  INPUT_STATE,
  inputHandlers,
  reconcileId,
  setHandlers,
  setStringAttr,
  tileId,
} from "./_shared.ts";

type BoundField = { slot: string; path: BindSegment[] };

/**
 * Whether `slot` fails somewhere none of `paths` leads: in what no path runs through, or in a Map's
 * key, which a path through its entry does not judge.
 */
function failsUnbound(app: AppShape, slot: string, paths: readonly BindSegment[][]): boolean {
  const meta = app.slots[slot];
  const failureAt = meta?.refineFailure;
  if (!failureAt) return false;
  const held = app.live?.[slot] ?? meta.value;
  const walk = (value: unknown, at: BindSegment[], through: readonly BindSegment[][]): boolean => {
    const [path] = through;
    if (!path) return failureAt(held, at) !== undefined;
    if (through.some((p) => p.length === at.length)) return false;
    const step = path[at.length];
    const within = (seg: BindSegment, part: unknown): boolean => {
      const next = [...at, seg];
      return walk(
        part,
        next,
        through.filter((p) => bindPathStartsWith(p, next)),
      );
    };
    if (typeof step === "object" && "get" in step) {
      return within(step, (value as { _0?: unknown } | undefined)?._0);
    }
    const parts = Object.entries(value ?? {});
    if (typeof step === "string") return parts.some(([name, part]) => within(name, part));
    const inKey = failureAt(held, at)?.path[at.length];
    if (typeof inKey === "object" && "key" in inKey) return true;
    return parts.some(([key, part]) => within({ at: Array.isArray(value) ? +key : key }, part));
  };
  return walk(held, [], paths);
}

/** What holds the submit of a form back. */
type Failing = {
  /**
   * What its fields that do it bind, in the order the form binds them. A slot is judged whole, so one
   * that fails where no control of the form binds is named by itself, after its fields.
   */
  names: string[];
  /** The controls that show what is refused, in that order. */
  controls: HTMLElement[];
};

function failingIn(form: HTMLFormElement): Failing {
  const app = resolveApp(form);
  if (!app) return { names: [], controls: [] };
  const fields = new Map<HTMLElement, BoundField>();
  for (const el of form.querySelectorAll<HTMLElement>("[data-kumiki-bind]")) {
    const state = INPUT_STATE.get(el);
    if (state?.bind) fields.set(el, { slot: state.bind, path: state.bindPath ?? [] });
  }
  const inForm = { contains: (el: Node | null) => fields.has(el as HTMLElement) };
  const fails = (slot: string, path?: BindSegment[]) =>
    !judgeShownField(app, slot, inForm, path).valid;

  const bySlot = new Map<string, BoundField[]>();
  for (const f of fields.values()) bySlot.set(f.slot, [...(bySlot.get(f.slot) ?? []), f]);
  const failing = new Set<BoundField>();
  const slotAfter = new Set<BoundField>();
  for (const [slot, bound] of bySlot) {
    if (!fails(slot)) continue;
    const own = bound.filter((f) => fails(slot, f.path));
    for (const f of own) failing.add(f);
    const paths = bound.map((f) => f.path);
    const last = bound.at(-1);
    if (last && (own.length === 0 || failsUnbound(app, slot, paths))) slotAfter.add(last);
  }
  const named = [...fields.values()].flatMap((f) => [
    ...(failing.has(f) ? [bindLabel(f.slot, f.path)] : []),
    ...(slotAfter.has(f) ? [f.slot] : []),
  ]);
  const controls = [...fields].flatMap(([el, field]) => (failing.has(field) ? [el] : []));
  return { names: [...new Set(named)], controls };
}

/** Puts the user in the first of `controls` that can have the focus. */
function focusFirst(controls: readonly HTMLElement[]): void {
  for (const el of controls) {
    el.focus();
    if (activeIn(el) === el) return;
  }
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

function applyFormProps(form: HTMLElement, props?: TileProps): void {
  form.toggleAttribute("novalidate", props?.novalidate === true);
  const auto = attrValue(props?.auto_complete);
  setStringAttr(form, "autocomplete", auto === undefined ? undefined : String(auto));
}

export const formTile: TileRenderer<"form"> = (node, ctx: TileCtx) => {
  const form = document.createElement("form");
  form.dataset.kumikiTile = "form";
  const id = tileId(node);
  if (id) form.id = id;
  applyFormProps(form, node.props);
  setHandlers(form, formHandlers(node));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const state = INPUT_STATE.get(form);
    if (!state?.onSubmit) return;
    const { names, controls } = failingIn(form);
    if (names.length === 0) {
      state.onSubmit(state.el ?? {});
      return;
    }
    noteHeldSubmit(e, names);
    focusFirst(controls);
  });
  for (const child of node.children as TileNode[]) {
    if (child != null) form.appendChild(ctx.render(child));
  }
  return form;
};

export const formPatcher: TilePatcher<"form"> = (el, _oldNode, newNode) => {
  const form = el as HTMLFormElement;
  reconcileId(form, newNode);
  applyFormProps(form, newNode.props);
  setHandlers(form, formHandlers(newNode));
};

import type { TilePatcher, TileProps, TileRenderer } from "../../core.ts";
import {
  applyControlState,
  bindDataset,
  clearBindDataset,
  controlPayload,
  handled,
  INPUT_STATE,
  type InputHandlers,
  inputHandlers,
  liveApp,
  reconcileId,
  setHandlers,
  tileId,
  valueKey,
  writeBind,
} from "./_shared.ts";

type Options = Array<{ label: unknown; value: unknown }>;

function reconcileSelectOptions(
  sel: HTMLSelectElement,
  placeholder: string | undefined,
  options: Options,
  currentKey: string,
): void {
  const unmatched = !options.some((o) => valueKey(o?.value) === currentKey);
  const existing: HTMLOptionElement[] = Array.from(sel.options);
  const firstOption = existing[0];
  const hasPlaceholder = firstOption?.disabled === true && firstOption.value === "";
  if (placeholder != null) {
    if (hasPlaceholder && firstOption !== undefined) {
      firstOption.textContent = String(placeholder);
      firstOption.selected = unmatched;
    } else {
      const ph = document.createElement("option");
      ph.value = "";
      ph.textContent = String(placeholder);
      ph.disabled = true;
      sel.insertBefore(ph, sel.firstChild);
      ph.selected = unmatched;
    }
  } else if (hasPlaceholder && firstOption !== undefined) {
    sel.removeChild(firstOption);
  }
  const offset = placeholder != null ? 1 : 0;
  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    if (!opt) continue;
    const k = valueKey(opt.value);
    const existingAt = sel.options[i + offset];
    if (existingAt && existingAt.value === k) {
      if (existingAt.textContent !== String(opt.label)) {
        existingAt.textContent = String(opt.label);
      }
      existingAt.selected = k === currentKey;
      continue;
    }
    let found: HTMLOptionElement | undefined;
    for (let j = i + offset + 1; j < sel.options.length; j++) {
      const cand = sel.options[j];
      if (cand && cand.value === k) {
        found = cand;
        break;
      }
    }
    if (found) {
      if (found.textContent !== String(opt.label)) found.textContent = String(opt.label);
      sel.insertBefore(found, sel.options[i + offset] ?? null);
      found.selected = k === currentKey;
    } else {
      const o = document.createElement("option");
      o.value = k;
      o.textContent = String(opt.label);
      sel.insertBefore(o, sel.options[i + offset] ?? null);
      // Selected once it is in the list: happy-dom (smoke, `kumiki run`) loses the
      // selectedness of an option inserted already selected past the second place.
      o.selected = k === currentKey;
    }
  }
  while (sel.options.length > options.length + offset) {
    const last = sel.options[sel.options.length - 1];
    if (!last) break;
    sel.removeChild(last);
  }
}

function handlersOf(
  sel: HTMLSelectElement,
  node: Parameters<TileRenderer<"select">>[0],
  options: Options,
): InputHandlers {
  const { value, placeholder } = node;
  const showAgain = () => reconcileSelectOptions(sel, placeholder, options, valueKey(value));
  return {
    ...inputHandlers(node, "value" in node ? showAgain : undefined),
    selectOptions: options,
  };
}

export const selectTile: TileRenderer<"select"> = (node) => {
  const sel = document.createElement("select");
  sel.dataset.kumikiTile = "select";
  if (node.bind) bindDataset(sel, node.bind, node.bindPath);
  const id = tileId(node);
  if (id) sel.id = id;
  const options: Options = node.options ?? [];
  reconcileSelectOptions(sel, node.placeholder, options, valueKey(node.value));
  setHandlers(sel, handlersOf(sel, node, options));
  sel.addEventListener("change", () => {
    const state = INPUT_STATE.get(sel);
    const opts = state?.selectOptions ?? [];
    const k = sel.value;
    const matched = opts.find((o) => valueKey(o.value) === k);
    if (matched === undefined) return;
    if (state?.bind) {
      const app = liveApp(sel);
      if (app) writeBind(app, sel, state.bind, state.bindPath, matched.value);
    }
    handled(sel, () => state?.onChange?.(controlPayload(sel, state, { value: matched.value })));
  });
  applyControlState(sel, node.props);
  return sel;
};

export const selectPatcher: TilePatcher<"select"> = (el, oldNode, newNode) => {
  const sel = el as HTMLSelectElement;
  reconcileId(sel, newNode);
  if (newNode.bind) bindDataset(sel, newNode.bind, newNode.bindPath);
  else clearBindDataset(sel);
  const options: Options = newNode.options ?? [];
  const key = "value" in oldNode || "value" in newNode ? valueKey(newNode.value) : sel.value;
  reconcileSelectOptions(sel, newNode.placeholder, options, key);
  setHandlers(sel, handlersOf(sel, newNode, options));
  applyControlState(el, (newNode as { props?: TileProps }).props);
};

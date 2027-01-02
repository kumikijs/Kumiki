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
  isLeftRefused,
  liveApp,
  reconcileId,
  setHandlers,
  tileId,
  valueKey,
  writeBind,
} from "./_shared.ts";

type Options = Array<{ label: unknown; value: unknown }>;

type SelectNode = Parameters<TileRenderer<"select">>[0];

/** Whether the tile says what is chosen. What it does not is the user's own. */
const hasValue = (node: SelectNode): boolean => "value" in node;

/** Gives `sel` the options of `node`, and chooses the one whose key is `currentKey`. */
function reconcileSelectOptions(
  sel: HTMLSelectElement,
  node: SelectNode,
  currentKey: string,
): void {
  const { placeholder } = node;
  const options: Options = node.options ?? [];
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
  // A browser chooses the first option where none is, and picking that one would then say nothing.
  if (unmatched && placeholder == null && hasValue(node)) sel.selectedIndex = -1;
}

function handlersOf(sel: HTMLSelectElement, node: SelectNode): InputHandlers {
  const showAgain = () => reconcileSelectOptions(sel, node, valueKey(node.value));
  return {
    ...inputHandlers(node, hasValue(node) ? showAgain : undefined),
    selectOptions: node.options ?? [],
  };
}

export const selectTile: TileRenderer<"select"> = (node) => {
  const sel = document.createElement("select");
  sel.dataset.kumikiTile = "select";
  if (node.bind) bindDataset(sel, node.bind, node.bindPath);
  const id = tileId(node);
  if (id) sel.id = id;
  reconcileSelectOptions(sel, node, valueKey(node.value));
  setHandlers(sel, handlersOf(sel, node));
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
  const isDrawn = hasValue(oldNode) || hasValue(newNode);
  const isChoice = (key: string) => newNode.options?.some(({ value }) => valueKey(value) === key);
  const [was, now] = [valueKey(oldNode.value), valueKey(newNode.value)];
  const stays = !isDrawn || (isLeftRefused(sel, was, now) && isChoice(sel.value));
  const key = stays ? sel.value : now;
  reconcileSelectOptions(sel, newNode, key);
  setHandlers(sel, handlersOf(sel, newNode));
  applyControlState(el, (newNode as { props?: TileProps }).props);
};

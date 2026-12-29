import { pageState, type TilePatcher, type TileProps, type TileRenderer } from "../../core.ts";
import {
  applyControlState,
  bindDataset,
  clearBindDataset,
  controlPayload,
  handled,
  IME_COMPOSING,
  INPUT_STATE,
  type InputHandlers,
  inputHandlers,
  installCompositionGuard,
  liveApp,
  nextText,
  reconcileId,
  setHandlers,
  setStringAttr,
  showDrawnValue,
  showText,
  tileId,
  writeBind,
} from "./_shared.ts";

function setBooleanAttr(inp: HTMLElement, name: string, on: boolean): void {
  if (on) {
    if (!inp.hasAttribute(name)) inp.setAttribute(name, "");
  } else if (inp.hasAttribute(name)) {
    inp.removeAttribute(name);
  }
}

type InputNode = Parameters<TileRenderer<"input">>[0];

/** The handler slot for an input, with the reader its bound slot's type needs. */
function handlersOf(inp: HTMLInputElement, node: InputNode): InputHandlers {
  const { value } = node;
  const h =
    value === undefined || inp.type === "file"
      ? inputHandlers(node)
      : inputHandlers(node, () => {
          if (!readsSame(node, inp.value)) showText(inp, value);
        });
  if (node.parse) h.parse = node.parse;
  return h;
}

/** Whether `text` is another way to write the value of `node`, as `1.0` is of 1 on the way to 1.05. */
function readsSame(node: InputNode, text: string): boolean {
  const { value = "" } = node;
  if (!node.parse) {
    const areNumbers = node.type === "number" && text !== "" && value !== "";
    return areNumbers && Number(text) === Number(value);
  }
  const shown = node.parse.read(text);
  const held = node.parse.read(value);
  return shown._tag === "Some" && held._tag === "Some" && shown._0 === held._0;
}

/** The types a browser takes part by part, each part making a date or time of its own on the way. */
const IN_PARTS = new Set(["date", "datetime-local", "month", "week", "time"]);

const TYPING_PARTS = /* @__PURE__ */ pageState("typingParts", () => new WeakSet<HTMLElement>());

/** Whether `inp` holds a number, date or time still being typed, as one emptied to type another. */
const isUnfinished = (inp: HTMLInputElement): boolean =>
  inp.validity?.badInput || TYPING_PARTS.has(inp) || (inp.type === "number" && inp.value === "");

/** Hands an event of `inp` to `handle`, and leaves what is still being typed there. */
function handledIn(inp: HTMLInputElement, handle: () => void): void {
  if (isUnfinished(inp)) handle();
  else handled(inp, handle);
}

function applyLimits(inp: HTMLInputElement, node: InputNode): void {
  setStringAttr(inp, "min", node.min || undefined);
  setStringAttr(inp, "max", node.max || undefined);
  setStringAttr(inp, "step", node.step || undefined);
  setStringAttr(inp, "pattern", node.pattern || undefined);
}

export const inputTile: TileRenderer<"input"> = (node) => {
  const inp = document.createElement("input");
  inp.dataset.kumikiTile = "input";
  inp.type = node.type ?? "text";
  if (node.placeholder) inp.placeholder = node.placeholder;
  const id = tileId(node);
  if (id) inp.id = id;
  if (node.accept) inp.accept = String(node.accept);
  if (node.multiple) inp.multiple = true;
  applyLimits(inp, node);
  const isFile = inp.type === "file";
  if (!isFile) {
    if (node.bind) bindDataset(inp, node.bind, node.bindPath);
    inp.value = node.value ?? "";
    installCompositionGuard(inp);
  }
  setHandlers(inp, handlersOf(inp, node));
  inp.addEventListener("input", () => {
    const state = INPUT_STATE.get(inp);
    if (state?.bind && inp.type !== "file") {
      const app = liveApp(inp);
      if (app) writeBind(app, inp, state.bind, state.bindPath, inp.value, state.parse);
    }
    const onInput = state?.onInput;
    if (onInput) {
      handledIn(inp, () => onInput(controlPayload(inp, state, { value: inp.value })));
    }
  });
  inp.addEventListener("change", () => {
    const state = INPUT_STATE.get(inp);
    if (inp.type === "file") {
      if (!state?.onChange) return;
      const list = inp.files;
      const files: Array<{ name: string; size: number; type: string; _file: File }> = [];
      if (list) {
        for (let i = 0; i < list.length; i++) {
          const f = list[i];
          if (f) files.push({ name: f.name, size: f.size, type: f.type, _file: f });
        }
      }
      state.onChange(controlPayload(inp, state, { files }));
    } else {
      handledIn(inp, () => state?.onChange?.(controlPayload(inp, state, { value: inp.value })));
    }
  });
  inp.addEventListener("keydown", () => {
    if (IN_PARTS.has(inp.type)) TYPING_PARTS.add(inp);
  });
  inp.addEventListener("blur", () => {
    TYPING_PARTS.delete(inp);
    showDrawnValue(inp);
  });
  applyControlState(inp, node.props);
  return inp;
};

export const inputPatcher: TilePatcher<"input"> = (el, oldNode, newNode) => {
  const inp = el as HTMLInputElement;
  const nextType = newNode.type ?? "text";
  // Another type may take none of what the field holds.
  const retyped = inp.type !== nextType;
  if (retyped) inp.type = nextType;
  setStringAttr(inp, "placeholder", newNode.placeholder);
  reconcileId(inp, newNode);
  setStringAttr(inp, "accept", newNode.accept == null ? undefined : String(newNode.accept));
  setBooleanAttr(inp, "multiple", !!newNode.multiple);
  applyLimits(inp, newNode);
  const isFile = inp.type === "file";
  if (!isFile) {
    if (newNode.bind) bindDataset(inp, newNode.bind, newNode.bindPath);
    else clearBindDataset(inp);
    const nextValue =
      nextText(oldNode.value, newNode.value) ?? (retyped ? newNode.value : undefined);
    if (
      nextValue !== undefined &&
      inp.value !== nextValue &&
      !IME_COMPOSING.has(inp) &&
      !readsSame(newNode, inp.value)
    ) {
      showText(inp, nextValue);
    }
  }
  setHandlers(inp, handlersOf(inp, newNode));
  applyControlState(el, (newNode as { props?: TileProps }).props);
};

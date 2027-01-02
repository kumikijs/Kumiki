import {
  type AppShape,
  asDefaults,
  type BuiltinEffects,
  type BuiltinInstaller,
  type CloseOnDispose,
  collectThrows,
  ensureStyleNode,
  type HoldLeave,
  type MountedApp,
  rethrowCollected,
  stylesOf,
} from "./core.ts";
import { openSurface, startSurface } from "./surfaces.ts";

type Answer = "yes" | "no";

type ConfirmInput = {
  title?: string;
  message?: string;
  /** What the two buttons say. */
  yes?: string;
  no?: string;
  /** What the reducer of the answer is handed. */
  value?: unknown;
  onYes?: string;
  onNo?: string;
};

type AppWithHooks = AppShape &
  Partial<Pick<MountedApp, "_dispatch" | "_styles" | "_views">> & {
    _holdLeave?: HoldLeave;
    _closeOnDispose?: CloseOnDispose;
  };

export const installConfirm: BuiltinInstaller = (app) => {
  const effects: BuiltinEffects = app.effects;
  effects.confirm = {
    name: "confirm",
    cap: "notification.show",
    // Not `overridableInvoke`: a provider's `EffectResult` cannot dispatch
    // `onYes` / `onNo` or settle a held move, so the dialog is always this one.
    invoke: async (input) => {
      const t = (input ?? {}) as ConfirmInput;
      await renderConfirmModal(app as AppWithHooks, t);
      return { kind: "ok", value: null };
    },
  };
};

const CONFIRM = '[data-kumiki-tile="confirm"]';

// The middle of the window is no look, which a page would take away with the margin of everything.
const CONFIRM_CSS = `
${CONFIRM} { margin: auto }
${asDefaults(`
:where(${CONFIRM}) { box-sizing: border-box; width: fit-content; min-width: min(20rem, 100% - 32px); max-width: min(32rem, 100% - 32px); max-height: calc(100% - 32px); overflow: auto; overscroll-behavior: contain; padding: 24px; border: 0; border-radius: 12px; background: #fff; color: #1a1a1a; box-shadow: 0 8px 30px rgb(0 0 0 / 0.2) }
:where(${CONFIRM})::backdrop { background: rgb(0 0 0 / 0.4) }
:where(${CONFIRM}) > :is(h2, p) { margin: 0 0 12px; overflow-wrap: anywhere }
:where(${CONFIRM}) > h2 { font-size: 1.25em }
:where([data-kumiki-tile="confirm-answers"]) { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 20px }
`)}`;

let count = 0;

/** What the dialog of `app` is put in, where the styles of the app and of its theme reach it. */
function seat({ _styles: styles, _views: views }: AppWithHooks): HTMLElement {
  const el = document.createElement("div");
  el.dataset.kumikiRoot = styles?.key ?? "";
  // It takes no place in the page of its own.
  el.style.position = "fixed";
  const target = views?.[0]?.target;
  if (target) {
    const { direction, fontFamily, fontSize } = getComputedStyle(target);
    Object.assign(el.style, { direction, fontFamily, fontSize });
  }
  const trees = [...(styles?.trees.keys() ?? [])];
  const user = trees.find((tree) => tree instanceof ShadowRoot && tree.activeElement);
  const tree = user ?? (trees.includes(document) ? undefined : trees[0]);
  (tree instanceof ShadowRoot ? tree : document.body).append(el);
  return el;
}

function element<K extends keyof HTMLElementTagNameMap>(
  name: K,
  text: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(name);
  el.textContent = text;
  return el;
}

function answerButton(answer: Answer, text: string): HTMLButtonElement {
  const button = element("button", text);
  button.type = "button";
  // A theme styles it as it does a button of the program.
  button.dataset.kumikiTile = "button";
  button.dataset.kumikiConfirmAction = answer;
  return button;
}

function renderConfirmModal(app: AppWithHooks, t: ConfirmInput): Promise<void> {
  return new Promise<void>((resolve) => {
    const dialog = document.createElement("dialog");
    const id = `kumiki-confirm-${stylesOf(app)?.key ?? ""}-${++count}`;
    dialog.dataset.kumikiConfirm = "1";
    dialog.dataset.kumikiTile = "confirm";
    dialog.setAttribute("role", "alertdialog");
    dialog.tabIndex = -1;
    // One that is not open yet would have no box, and only what is seen is brought over the page.
    dialog.style.display = "block";

    for (const [name, attribute, text] of [
      ["h2", "aria-labelledby", t.title],
      ["p", "aria-describedby", t.message],
    ] as const) {
      if (!text) continue;
      const el = element(name, text);
      el.id = `${id}-${name}`;
      dialog.setAttribute(attribute, el.id);
      dialog.append(el);
    }

    const buttons = {
      no: answerButton("no", t.no ?? "No"),
      yes: answerButton("yes", t.yes ?? "Yes"),
    };
    // The answer that changes nothing, for a key that is pressed once more.
    buttons.no.autofocus = true;
    const actions = document.createElement("div");
    actions.dataset.kumikiTile = "confirm-answers";
    actions.append(buttons.no, buttons.yes);
    dialog.append(actions);

    const home = seat(app);
    home.append(dialog);
    ensureStyleNode("kumiki-confirms", CONFIRM_CSS, stylesOf(app));
    startSurface(dialog, () => () => finish("no"));
    openSurface(dialog, true);

    let open = true;
    // Answering, the move it held being dropped, and the app being disposed can each close it.
    const close = (): void => {
      if (!open) return;
      open = false;
      release?.();
      openSurface(dialog, false);
      home.remove();
      resolve();
    };
    const release = app._closeOnDispose?.(close);
    const settle = app._holdLeave?.(close);

    const finish = (answer: Answer): void => {
      if (!open) return;
      close();
      // The answer's reducer runs first, so its cleanup lands before route.enter. One that throws
      // past its body still leaves the move to be made or put back, as the guard asked.
      const reducer = answer === "yes" ? t.onYes : t.onNo;
      const failed: unknown[] = [];
      if (reducer) {
        collectThrows(failed, () =>
          app._dispatch?.(reducer, {}, undefined, "value" in t ? { $1: t.value } : undefined),
        );
      }
      collectThrows(failed, () => settle?.(answer));
      rethrowCollected(`throws answering ${answer === "yes" ? "Yes" : "No"}`, failed);
    };

    for (const answer of ["no", "yes"] as const) {
      buttons[answer].addEventListener("click", () => finish(answer));
    }
  });
}

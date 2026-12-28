import {
  type AppShape,
  activeIn,
  asOwnChange,
  type BuiltinEffects,
  type BuiltinInstaller,
  type CloseOnDispose,
  collectThrows,
  type HoldLeave,
  rethrowCollected,
} from "./core.ts";

type ConfirmInput = {
  title?: string;
  message?: string;
  onYes?: string;
  onNo?: string;
};

type AppWithHooks = AppShape & {
  _dispatch?: (name: string, el: Record<string, unknown>) => void;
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

const BACKDROP_ID = "kumiki-confirm";

/** The backdrop, in place of the box a browser draws a `<dialog>` as. */
const OVERLAY_STYLE =
  "position:fixed;inset:0;width:auto;height:auto;max-width:none;max-height:none;margin:0;border:0;padding:0;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;";

// The dialog stands beside the app, whose defaults are for its tiles.
const BUTTON_STYLE = "font:inherit;padding:6px 12px;cursor:pointer;";

function renderConfirmModal(app: AppWithHooks, t: ConfirmInput): Promise<void> {
  return new Promise<void>((resolve) => {
    const overlay = document.createElement("dialog");
    overlay.dataset.kumikiConfirm = "1";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.style.cssText = OVERLAY_STYLE;

    const dialog = document.createElement("div");
    dialog.style.cssText =
      "background:#fff;color:#111;padding:16px;border-radius:8px;min-width:280px;max-width:480px;box-shadow:0 10px 30px rgba(0,0,0,.2);";

    if (t.title) {
      const h = document.createElement("h3");
      h.textContent = t.title;
      h.style.cssText = "margin:0 0 8px 0;font-size:16px;";
      dialog.appendChild(h);
    }
    if (t.message) {
      const p = document.createElement("p");
      p.textContent = t.message;
      p.style.cssText = "margin:0 0 12px 0;";
      dialog.appendChild(p);
    }

    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;gap:8px;justify-content:flex-end;";

    const noBtn = document.createElement("button");
    noBtn.type = "button";
    noBtn.style.cssText = BUTTON_STYLE;
    noBtn.textContent = "No";
    noBtn.dataset.kumikiConfirmAction = "no";

    const yesBtn = document.createElement("button");
    yesBtn.type = "button";
    yesBtn.style.cssText = BUTTON_STYLE;
    yesBtn.textContent = "Yes";
    yesBtn.dataset.kumikiConfirmAction = "yes";

    actions.appendChild(noBtn);
    actions.appendChild(yesBtn);
    dialog.appendChild(actions);
    overlay.appendChild(dialog);
    const from = activeIn(document);
    document.body.appendChild(overlay);
    if (!document.getElementById(BACKDROP_ID)) {
      const style = document.createElement("style");
      style.id = BACKDROP_ID;
      style.textContent = "[data-kumiki-confirm]::backdrop { background: none }";
      document.head.appendChild(style);
    }
    overlay.showModal?.();

    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      finish("no");
    };
    document.addEventListener("keydown", onKey);
    // Asked by the browser otherwise than by a key, as for the back gesture of a phone.
    overlay.addEventListener("cancel", (e) => {
      e.preventDefault();
      finish("no");
    });

    let open = true;
    // Answering, the move it held being dropped, and the app being disposed can each close it.
    const close = (): void => {
      if (!open) return;
      open = false;
      release?.();
      document.removeEventListener("keydown", onKey);
      const answered = overlay.contains(activeIn(document));
      asOwnChange(() => {
        overlay.close?.();
        overlay.remove();
        if (answered && from instanceof HTMLElement) from.focus({ preventScroll: true });
      });
      resolve();
    };
    const release = app._closeOnDispose?.(close);
    const settle = app._holdLeave?.(close);

    const finish = (outcome: "yes" | "no"): void => {
      if (!open) return;
      close();
      // The answer's reducer runs first, so its cleanup lands before route.enter. One that throws
      // past its body still leaves the move to be made or put back, as the guard asked.
      const cb = outcome === "yes" ? t.onYes : t.onNo;
      const failed: unknown[] = [];
      if (cb) collectThrows(failed, () => app._dispatch?.(cb, {}));
      collectThrows(failed, () => settle?.(outcome));
      rethrowCollected(`throws answering ${outcome === "yes" ? "Yes" : "No"}`, failed);
    };

    yesBtn.addEventListener("click", () => finish("yes"));
    noBtn.addEventListener("click", () => finish("no"));
    yesBtn.focus();
  });
}

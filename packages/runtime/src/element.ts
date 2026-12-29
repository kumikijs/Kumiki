import { collectThrows, rethrowCollected } from "./core/collect-throws.ts";
import { slotWriteAccepted } from "./core/slot-write.ts";
import type { AppShape, CapabilityProvider, MountOptions } from "./index.ts";
import { mount } from "./index.ts";

/** Maps one observed attribute to a slot, with an optional parser (default: raw string). */
export type AttributeSlotBinding = {
  slot: string;
  parse?: (raw: string | null) => unknown;
};

export type KumikiElementOptions = {
  /** Host implementations for custom capabilities (the inbound seam), forwarded to mount. */
  providers?: Record<string, CapabilityProvider>;
  events?: string[];
  /** Observed attributes mapped to slots; updates flow in on connect and on change. */
  attributeSlots?: Record<string, AttributeSlotBinding>;
  shadow?: boolean;
  router?: "history" | "memory";
  /** Initial path for the memory router (default `"/"`). */
  initialPath?: string;
  /** The path the app is served under, forwarded to mount. */
  base?: string;
  /** The nonce of the page's Content-Security-Policy, forwarded to mount. */
  nonce?: string;
};

type AppWithSetSlot = AppShape & {
  _setSlot?: (name: string, value: unknown) => boolean;
};

/** A slot whose initial value threw keeps the app from starting, so its mount takes no write. */
const cannotStart = (app: AppShape): boolean =>
  Object.values(app.slots).some((meta) => "thrown" in meta);

export function defineKumikiElement(
  tagName: string,
  app: AppShape | (() => AppShape),
  options: KumikiElementOptions = {},
): void {
  if (typeof customElements === "undefined") {
    throw new Error(
      "defineKumikiElement requires a DOM environment (customElements is undefined).",
    );
  }
  if (customElements.get(tagName)) return;

  const makeApp: () => AppShape = typeof app === "function" ? app : () => app;

  const attributeSlots = options.attributeSlots ?? {};
  const observed = Object.keys(attributeSlots);

  const buildProviders = (el: HTMLElement): Record<string, CapabilityProvider> => {
    const merged: Record<string, CapabilityProvider> = {};
    for (const cap of options.events ?? []) {
      merged[cap] = (input) => {
        el.dispatchEvent(new CustomEvent(cap, { detail: input, bubbles: true, composed: true }));
        return { kind: "ok", value: null };
      };
    }
    return Object.assign(merged, options.providers ?? {});
  };

  class KumikiAppElement extends HTMLElement {
    static get observedAttributes(): string[] {
      return observed;
    }

    private handle: { dispose: () => void } | null = null;
    // This element's own app instance (independent when a factory was given).
    private app: AppShape | null = null;
    // Until the first connect makes them: the app it will mount, and the writes taken for it.
    private early: { app: AppShape; writes: [string, unknown][] } | null = null;

    connectedCallback(): void {
      if (this.handle) return;
      const app = this.early?.app ?? makeApp();
      let target: HTMLElement = this;
      const mountOpts: MountOptions = { providers: buildProviders(this) };
      if (options.router) mountOpts.router = options.router;
      if (options.initialPath !== undefined) mountOpts.initialPath = options.initialPath;
      if (options.base !== undefined) mountOpts.base = options.base;
      if (options.nonce !== undefined) mountOpts.nonce = options.nonce;
      if (options.shadow) {
        const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
        root.replaceChildren();
        const container = document.createElement("div");
        root.appendChild(container);
        target = container;
        mountOpts.styleRoot = root;
        mountOpts.styleHost = container;
      }
      this.app = app;
      try {
        this.handle = mount(app, target, mountOpts);
      } catch (e) {
        // Not mounted, so a write made before the next connect is held for it.
        this.app = null;
        throw e;
      }
      const failed: unknown[] = [];
      for (const attr of observed) {
        if (!this.hasAttribute(attr)) continue;
        collectThrows(failed, () => this.applyAttr(attr, this.getAttribute(attr)));
      }
      const held = this.early?.writes ?? [];
      this.early = null;
      for (const [name, value] of held) this.write(name, value);
      rethrowCollected("throws connecting the element", failed);
    }

    disconnectedCallback(): void {
      // Let go before disposing: a dispose that throws must not leave a handle that keeps the
      // next connect from mounting. The throw leaves this callback, and the platform reports it.
      const handle = this.handle;
      this.handle = null;
      handle?.dispose();
    }

    attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
      if (this.handle) this.applyAttr(name, value);
    }

    // Not through `setSlot`: an attribute is no host write that drops the held writes to its slot.
    private applyAttr(name: string, raw: string | null): void {
      const binding = attributeSlots[name];
      if (!binding) return;
      this.write(binding.slot, binding.parse ? binding.parse(raw) : raw);
    }

    private write(name: string, value: unknown): boolean {
      return (this.app as AppWithSetSlot | null)?._setSlot?.(name, value) ?? false;
    }

    /**
     * Write a live slot and re-render, and say whether the write was taken: `false` for a name the
     * app declares no slot for, a value the slot's refinement refuses, or any write to an app that
     * cannot start. Before the element first connects, a write it takes is held and made once the
     * app has mounted.
     */
    setSlot(name: string, value: unknown): boolean {
      if (this.app) {
        const taken = this.write(name, value);
        // While connecting, this write is newer than the held ones to its slot.
        if (taken && this.early) {
          this.early.writes = this.early.writes.filter(([held]) => held !== name);
        }
        return taken;
      }
      this.early ??= { app: makeApp(), writes: [] };
      if (cannotStart(this.early.app)) return false;
      if (!slotWriteAccepted(this.early.app.slots, name, value)) return false;
      this.early.writes.push([name, value]);
      return true;
    }

    /** Write several live slots, each on its own, and say whether every write was taken. */
    setSlots(values: Record<string, unknown>): boolean {
      let taken = true;
      for (const [name, value] of Object.entries(values)) {
        if (!this.setSlot(name, value)) taken = false;
      }
      return taken;
    }

    /** Read a single live slot value. */
    getSlot(name: string): unknown {
      return this.app?.live?.[name];
    }

    /** A snapshot of the current live slot values. */
    get slots(): Record<string, unknown> {
      return { ...(this.app?.live ?? {}) };
    }
  }

  customElements.define(tagName, KumikiAppElement);
}

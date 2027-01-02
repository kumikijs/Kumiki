import {
  type AppShape,
  type CapabilityProvider,
  collectThrows,
  type MountOptions,
  rethrowCollected,
  setAway,
  slotWriteAccepted,
} from "./core.ts";
import type { Mount } from "./mount-with.ts";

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
  /** Whether the page is the app's, forwarded to mount (default `false`). */
  document?: boolean;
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

/** Registers `tagName` as an element that starts its app with `mount`. */
export function defineElement(
  mount: Mount,
  tagName: string,
  app: AppShape | (() => AppShape),
  options: KumikiElementOptions,
): void {
  if (typeof customElements === "undefined") {
    throw new Error(
      "defineKumikiElement requires a DOM environment (customElements is undefined).",
    );
  }
  if (customElements.get(tagName)) return;

  const shared = typeof app !== "function";
  const makeApp: () => AppShape = typeof app === "function" ? app : () => app;

  const attributeSlots = options.attributeSlots ?? {};
  const observed = Object.keys(attributeSlots);

  // Taken out of the page in the task under way, which may yet put them back.
  const out = new Set<KumikiAppElement>();
  // Those that show the one shared app, in the order they connected.
  const showing = new Set<KumikiAppElement>();

  const buildProviders = (el: KumikiAppElement): Record<string, CapabilityProvider> => {
    const merged: Record<string, CapabilityProvider> = {};
    for (const cap of options.events ?? []) {
      merged[cap] = (input) => {
        // A shared app outlives the element that started it, whose events would reach no page then.
        const from = [...showing].find((other) => !out.has(other)) ?? el;
        from.dispatchEvent(new CustomEvent(cap, { detail: input, bubbles: true, composed: true }));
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
    private target: HTMLElement = this;
    // This element's own app instance (independent when a factory was given).
    private app: AppShape | null = null;
    // Until the first connect makes them: the app it will mount, and the writes taken for it.
    private early: { app: AppShape; writes: [string, unknown][] } | null = null;

    connectedCallback(): void {
      out.delete(this);
      if (this.handle) {
        if (this.app) setAway(this.app, this.target);
        return;
      }
      const failed: unknown[] = [];
      const app = this.early?.app ?? makeApp();
      const mountOpts: MountOptions = {
        providers: buildProviders(this),
        document: options.document ?? false,
      };
      if (options.router) mountOpts.router = options.router;
      if (options.initialPath !== undefined) mountOpts.initialPath = options.initialPath;
      if (options.base !== undefined) mountOpts.base = options.base;
      if (options.nonce !== undefined) mountOpts.nonce = options.nonce;
      if (options.shadow) {
        const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
        root.replaceChildren();
        const container = document.createElement("div");
        root.appendChild(container);
        this.target = container;
        mountOpts.styleRoot = root;
        mountOpts.styleHost = container;
      }
      this.app = app;
      try {
        // One more element of a tag shows the app as it runs, by the options it was started with. A
        // shadow root has rules of its own, so there the app is of one element.
        const joins = showing.size > 0 && !options.shadow;
        this.handle = mount(app, this.target, joins ? {} : mountOpts);
        if (shared) showing.add(this);
      } catch (e) {
        // Not mounted, so a write made before the next connect is held for it.
        this.app = null;
        throw e;
      }
      for (const attr of observed) {
        if (!this.hasAttribute(attr)) continue;
        collectThrows(failed, () => this.applyAttr(attr, this.getAttribute(attr)));
      }
      const held = this.early?.writes ?? [];
      this.early = null;
      for (const [name, value] of held) this.write(name, value);
      rethrowCollected("throws connecting the element", failed);
    }

    // An element that is moved is taken out and put back in one task, so once that is over it is
    // known whether this one stays out.
    disconnectedCallback(): void {
      if (!this.app || !this.handle) return;
      out.add(this);
      setAway(this.app, this.target, () => this.letGo());
      setTimeout(() => {
        if (out.has(this)) this.letGo();
      });
    }

    // `moveBefore` calls this one, where there is one, in place of the two above.
    connectedMoveCallback(): void {}

    private letGo(): void {
      out.delete(this);
      showing.delete(this);
      // Before disposing: a dispose that throws must not leave a handle that keeps the next connect
      // from mounting.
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

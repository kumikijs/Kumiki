import {
  type AppShape,
  type CapabilityProvider,
  collectThrows,
  type MountHandle,
  type MountOptions,
  rethrowCollected,
  setAway,
} from "./core.ts";
import { cannotStart, fromText, hasSlot, valueFor, writeSlots } from "./host-slots.ts";
import type { Mount } from "./mount-with.ts";

/**
 * Maps one observed attribute to a slot, which holds what `parse` makes of its text, and without one
 * what the text is as the slot's type: a text, or a value in JSON. An empty one is `true` to a slot
 * that takes it. The slot is back at its declared default when the attribute is removed.
 */
export type AttributeSlotBinding = {
  slot: string;
  parse?: (raw: string) => unknown;
};

export type KumikiElementOptions = {
  /** Host implementations for custom capabilities (the inbound seam), forwarded to mount. */
  providers?: Record<string, CapabilityProvider>;
  /**
   * The capabilities whose effects are events of the element, by name, or each with the name of its
   * event.
   */
  events?: readonly string[] | Readonly<Record<string, string>>;
  /** Slots with the name of the event that the element has each time the app changes one. */
  slotEvents?: Readonly<Record<string, string>>;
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
  /** Whether the document adopts the styles of the app, forwarded to mount. A shadow root does. */
  adoptStyles?: boolean;
};

/** What an element of a tag is defined to have, each part of the app with the name it goes by. */
type Names = {
  /** Capabilities, with their events. */
  events: readonly (readonly [string, string])[];
  /** Slots, with their events. */
  slotEvents: readonly (readonly [string, string])[];
  /** Slots, with their attributes. */
  attributes: readonly (readonly [string, string])[];
};

/** Says on the console which of the names that `tagName` is defined with lead nowhere in `app`. */
function tellMisnamed(tagName: string, app: AppShape, names: Names): void {
  const say = (problem: string): void => console.warn(`kumiki: <${tagName}>: ${problem}.`);
  const list = (known: readonly string[]): string => known.join(", ") || "none";
  const sayNoSlot = (slot: string, so: string): void =>
    say(
      `the app declares no slot named "${slot}", so ${so} (its slots: ${list(Object.keys(app.slots))})`,
    );
  for (const [cap, event] of names.events) {
    if (app.caps.includes(cap)) continue;
    say(
      `the app has no capability "${cap}", so nothing fires "${event}" (its capabilities: ${list(app.caps)})`,
    );
  }
  for (const [slot, event] of names.slotEvents) {
    if (!hasSlot(app, slot)) sayNoSlot(slot, `nothing fires "${event}"`);
  }
  for (const [slot, attribute] of names.attributes) {
    if (!Object.hasOwn(app.slots, slot)) sayNoSlot(slot, `"${attribute}" writes nothing`);
  }
  const fired = [...names.events, ...names.slotEvents].map(([, event]) => event);
  for (const event of new Set(fired.filter((name, i) => fired.indexOf(name) !== i))) {
    say(`"${event}" is the name of more than one of its events, which nothing tells apart`);
  }
}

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
  const events = Array.isArray(options.events)
    ? options.events.map((cap): [string, string] => [cap, cap])
    : Object.entries(options.events ?? {});
  const slotEvents = Object.entries(options.slotEvents ?? {});
  if (observed.length + events.length + slotEvents.length > 0) {
    const attributes = observed.map((name) => [attributeSlots[name]?.slot ?? "", name] as const);
    tellMisnamed(tagName, makeApp(), { events, slotEvents, attributes });
  }

  const fire = (from: HTMLElement, event: string, detail: unknown): void =>
    void from.dispatchEvent(new CustomEvent(event, { detail, bubbles: true, composed: true }));

  // Taken out of the page in the task under way, which may yet put them back.
  const out = new Set<KumikiAppElement>();
  // Those that show the one shared app, in the order they connected.
  const showing = new Set<KumikiAppElement>();

  const buildProviders = (el: KumikiAppElement): Record<string, CapabilityProvider> => {
    const merged: Record<string, CapabilityProvider> = {};
    for (const [cap, event] of events) {
      merged[cap] = (input) => {
        // A shared app outlives the element that started it, whose events would reach no page then.
        const from = [...showing].find((other) => !out.has(other)) ?? el;
        fire(from, event, input);
        return { kind: "ok", value: null };
      };
    }
    return Object.assign(merged, options.providers ?? {});
  };

  class KumikiAppElement extends HTMLElement {
    static get observedAttributes(): string[] {
      return observed;
    }

    private handle: MountHandle | null = null;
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
      const given = new Map<string, unknown>();
      for (const attr of observed) {
        const raw = this.getAttribute(attr);
        if (raw === null) continue;
        collectThrows(failed, () => {
          for (const [slot, value] of this.givenBy(app, attr, raw)) given.set(slot, value);
        });
      }
      for (const [slot, value] of this.early?.writes ?? []) given.set(slot, value);
      const mountOpts: MountOptions = {
        providers: buildProviders(this),
        document: options.document ?? false,
      };
      if (options.router) mountOpts.router = options.router;
      if (options.initialPath !== undefined) mountOpts.initialPath = options.initialPath;
      if (options.base !== undefined) mountOpts.base = options.base;
      if (options.nonce !== undefined) mountOpts.nonce = options.nonce;
      if (options.adoptStyles !== undefined) mountOpts.adoptStyles = options.adoptStyles;
      if (options.shadow) {
        const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
        root.replaceChildren();
        const container = document.createElement("div");
        root.appendChild(container);
        this.target = container;
        mountOpts.styleRoot = root;
        mountOpts.adoptStyles = true;
        mountOpts.styleHost = container;
      }
      this.app = app;
      try {
        // One more element of a tag shows the app as it runs, by the options it was started with. A
        // shadow root has rules of its own, so there the app is of one element.
        const joins = showing.size > 0 && !options.shadow;
        this.handle = mount(app, this.target, {
          ...(joins ? {} : mountOpts),
          slots: Object.fromEntries(given),
          onSlots: Object.fromEntries(
            slotEvents.map(([slot, event]) => [slot, (value) => fire(this, event, value)]),
          ),
        });
        if (shared) showing.add(this);
      } catch (e) {
        // Not mounted, so a write made before the next connect is held for it.
        this.app = null;
        throw e;
      }
      this.early = null;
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
      // A write from here on is held for the next connect, as one before the first is.
      this.app = null;
      handle?.dispose();
    }

    attributeChangedCallback(name: string, _old: string | null, raw: string | null): void {
      if (this.handle && this.app) {
        this.handle.setSlots(Object.fromEntries(this.givenBy(this.app, name, raw)));
      }
    }

    /** What the slot of the attribute `name` is given by its text, or none where it takes no such value. */
    private givenBy(app: AppShape, name: string, raw: string | null): [string, unknown][] {
      const { slot, parse } = attributeSlots[name] ?? {};
      if (slot === undefined || !Object.hasOwn(app.slots, slot)) return [];
      if (raw === null) return [[slot, app.slots[slot]?.value]];
      const value = parse ? parse(raw) : fromText(app, slot, raw);
      const by = `the attribute "${name}" of <${tagName}>`;
      // A number that no text is, which an `Int` and a `Float` of the program can hold.
      if (Number.isNaN(value)) {
        console.warn(`kumiki: ${by} was not written: ${JSON.stringify(raw)} is no number.`);
        return [];
      }
      const taken = valueFor(app, slot, value, by);
      return taken ? [[slot, taken.value]] : [];
    }

    /**
     * Write a live slot and re-render, and say whether the write was taken: `false` for a name the
     * app declares no slot for, a value the slot's type or its refinement does not take, or any
     * write to an app that cannot start. While the element is out of the page, a write it takes is
     * held, and is there as the app starts.
     */
    setSlot(name: string, value: unknown): boolean {
      return this.setSlots(Object.fromEntries([[name, value]]));
    }

    /** Write several live slots in one drawing of the page, and say whether all were taken. */
    setSlots(values: Record<string, unknown>): boolean {
      if (this.handle) return this.handle.setSlots(values);
      // Connecting, from an event of the app's start.
      if (this.app) return writeSlots(this.app, values);
      this.early ??= { app: makeApp(), writes: [] };
      const { app, writes } = this.early;
      if (cannotStart(app)) return false;
      const given = Object.entries(values);
      const taken = given.flatMap(([name, value]): [string, unknown][] => {
        const read = valueFor(app, name, value);
        return read ? [[name, read.value]] : [];
      });
      writes.push(...taken);
      return taken.length === given.length;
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

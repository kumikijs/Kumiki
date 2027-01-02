import type { AppRuntime, AppShape, MountHandle, MountOptions } from "./core.ts";
import { defineElement, type KumikiElementOptions } from "./element.ts";
import { mountForHost } from "./host-slots.ts";
import { hydratedWith, type Rendered } from "./mount-with.ts";

function runtimeOf(app: AppShape): AppRuntime {
  if (app.runtime) return app.runtime;
  throw new Error(
    "mount: this app carries no `runtime`. A module of `kumiki build --module` mounts the apps it makes itself; mount another one with the `mount` of its own module, or of `@kumikijs/runtime`.",
  );
}

/** Mounts `app` in `target`, which it takes over, until the handle's `dispose` is called. */
export function mount(app: AppShape, target: HTMLElement, options: MountOptions = {}): MountHandle {
  return mountForHost(runtimeOf(app), app, target, options);
}

/** Mounts `app` over the markup that `renderToString` made of it, keeping its elements. */
export function hydrate(
  app: AppShape,
  target: HTMLElement,
  rendered: Rendered,
  options: MountOptions = {},
): MountHandle {
  return mount(app, target, hydratedWith(app, rendered, options));
}

/** Registers `tagName` as an element that mounts an app where it is, and disposes it with itself. */
export function defineKumikiElement(
  tagName: string,
  app: AppShape | (() => AppShape),
  options: KumikiElementOptions = {},
): void {
  defineElement(mount, tagName, app, options);
}

export type { AppShape, KumikiElementOptions, MountHandle, MountOptions };

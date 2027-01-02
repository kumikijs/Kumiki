import {
  type AppRuntime,
  type AppShape,
  catchUp,
  configuresApp,
  isAway,
  letGoOfAway,
  type MountHandle,
  type MountOptions,
} from "./core.ts";
import type { Episode } from "./episode.ts";
import { tellLostFocus, tellMissingParts } from "./missing-parts.ts";
import type { RenderToStringResult } from "./ssr.ts";

/** What {@link mountWith} is once it has a runtime for the app: the `mount` a host calls. */
export type Mount = (app: AppShape, target: HTMLElement, options?: MountOptions) => MountHandle;

/** What {@link hydratedWith} reads of a server's render. */
export type Rendered = Pick<RenderToStringResult, "snapshot" | "bootstrapEpisode">;

/** Mounts `app` with the parts of `runtime`, and what the host gives in `options` added to them. */
export function mountWith(
  runtime: AppRuntime,
  app: AppShape,
  target: HTMLElement,
  options: MountOptions,
): MountHandle {
  const { mountCore, tiles, tilePatchers, builtins = [], ...parts } = runtime;
  const given = { ...options, ...parts };
  // What only the mount that starts an app can say has it started, where nothing in the page shows it.
  if (isAway(app) && configuresApp(options)) letGoOfAway(app);
  const hostDraws = options.tiles !== undefined || options.tilePatchers !== undefined;
  const handle = mountCore(app, target, {
    ...(hostDraws ? { keepFocus: tellLostFocus(), onTile: tellMissingParts(given) } : {}),
    ...given,
    hostTileKinds: options.hostTileKinds ?? Object.keys(options.tiles ?? {}),
    tiles: options.tiles ? { ...tiles, ...options.tiles } : tiles,
    tilePatchers: options.tilePatchers
      ? { ...tilePatchers, ...options.tilePatchers }
      : tilePatchers,
    ...(options.routing ? { routing: options.routing } : {}),
    builtins: [...builtins, ...(options.builtins ?? [])],
  });
  catchUp(app);
  return handle;
}

/** `options` for a mount that takes over the markup `rendered` was served with. */
export function hydratedWith(
  app: AppShape,
  rendered: Rendered,
  options: MountOptions,
): MountOptions {
  if (rendered?.snapshot?.kumiki !== 2) return { ...options, served: true };
  return {
    ...options,
    ssrSnapshot: rendered.snapshot.slots,
    bootstrapEpisode: withChecks(app, rendered.bootstrapEpisode),
    enteredEpisodes: rendered.snapshot.entered?.map((ep) => withChecks(app, ep)),
    hydrate: true,
  };
}

/** `ep` with the checks of `app` back where the server took them out of what it left to the page. */
function withChecks(app: AppShape, ep: Episode): Episode {
  if (!ep.deferred?.some((emit) => emit.checks)) return ep;
  const deferred = ep.deferred.map(({ checks = [], ...emit }) => ({
    ...emit,
    args: checks.reduce<unknown[]>(
      // A name stands in for a check the app does not have, and is refused as no decoder.
      (args, { at, name }) => put(args, at, app.decoders?.[name] ?? name) as unknown[],
      emit.args,
    ),
  }));
  return { ...ep, deferred };
}

function put(held: unknown, [key, ...rest]: readonly string[], value: unknown): unknown {
  if (key === undefined) return value;
  const copy = Array.isArray(held) ? [...held] : { ...(held as object) };
  return Object.assign(copy, { [key]: put((copy as Record<string, unknown>)[key], rest, value) });
}

import type {
  AppShape,
  CapabilityProvider,
  EffectSpec,
  Episode,
  RenderToStringOptions,
  RenderToStringResult,
} from "@kumikijs/runtime";
import { renderToString } from "@kumikijs/runtime";
import type { HttpError } from "../../src/core.ts";
import { httpError as failure } from "../../src/effects-http.ts";
import { replayableApp } from "./episode-apps.ts";

/** The `HttpError` an HTTP effect fails with for `status`. */
export const httpError = (status: number): HttpError => failure(status, `HTTP ${status}`);

/**
 * An effect that asks the host's `http.get` provider, as a compiled HTTP effect declared to fail
 * with an `HttpError` does.
 */
export function httpEffect(name: string): EffectSpec {
  return {
    name,
    cap: "http.get",
    httpError: true,
    invoke: async (input, caps, signal, item) => {
      const provider = caps.provider("http.get");
      if (!provider) return { kind: "err", value: "no provider" };
      return await provider(input, caps, signal, item);
    },
  };
}

/** What the server answers for `app`, and the whole bootstrap episode it keeps. */
export async function recordedRender(
  app: AppShape,
  options: RenderToStringOptions = {},
): Promise<{ rendered: RenderToStringResult; recorded: Episode }> {
  const kept: Episode[] = [];
  const rendered = await renderToString(app, { ...options, onEpisode: (ep) => kept.push(ep) });
  const [recorded] = kept;
  if (!recorded || kept.length > 1) throw new Error(`the render handed ${kept.length} episodes`);
  return { rendered, recorded };
}

/** The bootstrap the SSR pass records for `build()`, with `provider` answering its requests. */
export async function bootstrapOf(
  build: () => Partial<AppShape>,
  provider: CapabilityProvider,
): Promise<{ episode: Episode; slots: Record<string, unknown> }> {
  const { rendered, recorded } = await recordedRender(replayableApp(build()), {
    providers: { "http.get": provider },
  });
  return { episode: recorded, slots: rendered.snapshot.slots };
}

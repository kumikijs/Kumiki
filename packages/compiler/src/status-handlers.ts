import type { AppHttpConfig, NamedRef } from "./ast.ts";

/** The statuses `app.http` handles, by what its fields and events call them. */
export type HandledStatus = "401" | "403" | "5xx";

/** A field of `app.http` that says what to do on a status, and the name written there. */
export type StatusHandler = { readonly status: HandledStatus; readonly named: NamedRef };

export function statusHandlersOf(http: AppHttpConfig | undefined): StatusHandler[] {
  const fields = [
    ["401", http?.on401],
    ["403", http?.on403],
    ["5xx", http?.on5xx],
  ] as const;
  return fields.flatMap(([status, named]) => (named ? [{ status, named }] : []));
}

/** The statuses a new sign-in can answer. A failing server is what `retry` is for. */
const RENEWABLE: ReadonlySet<HandledStatus> = new Set(["401", "403"]);

/**
 * Whether the handler names an effect to run before the request is sent again, and not a reducer.
 * A reducer of that name is the one it names.
 */
export function renews(
  { status, named }: StatusHandler,
  reducers: { has(name: string): boolean },
  effects: { has(name: string): boolean },
): boolean {
  return RENEWABLE.has(status) && !reducers.has(named.name) && effects.has(named.name);
}

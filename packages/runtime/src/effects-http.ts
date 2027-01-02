import {
  type EffectResult,
  fillNames,
  type HttpError,
  MAX_TIMER_MS,
  NONE,
  shownResult,
  someOf,
} from "./core.ts";
import { abortedHttpError, headersUnderSmallNames } from "./effects.ts";
import { type Decode, decodeOf, decodeRead, decodesJson } from "./effects-decode.ts";
import {
  filledTemplate,
  filledWithDots,
  formEncoded,
  type Keyed,
  keyedValues,
  leavesOrigin,
  pathSegments,
  plainDots,
  withQuery,
} from "./url-template.ts";

export type HttpCfg = {
  baseUrl?: string;
  headers?: () => Record<string, string>;
  on401?: string;
  on403?: string;
  on5xx?: string;
  timeout?: number;
  credentials?: RequestCredentials;
};

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_CREDENTIALS: RequestCredentials = "same-origin";

/**
 * A field of `app.http` a request takes, `fallback` when it is not set or holds what no request can
 * take. The latter is logged: passed on, it would end the request as a cancel or a network failure.
 */
function usable<T extends number | string>(
  field: keyof HttpCfg,
  value: unknown,
  fallback: T,
  takes: string,
  fits: (value: unknown) => value is T,
): T {
  if (value === undefined || value === null) return fallback;
  if (fits(value)) return value;
  const held = typeof value === "string" ? JSON.stringify(value) : String(value);
  console.error(
    `app.http.${field} is ${held}, not ${takes} — the request goes with the default, ${JSON.stringify(fallback)}`,
  );
  return fallback;
}

const timeoutOf = (value: unknown): number =>
  usable(
    "timeout",
    value,
    DEFAULT_TIMEOUT_MS,
    `a number of milliseconds from 1 to ${MAX_TIMER_MS}`,
    (v): v is number => typeof v === "number" && v >= 1 && v <= MAX_TIMER_MS,
  );

const credentialsOf = (value: unknown): RequestCredentials =>
  usable(
    "credentials",
    value,
    DEFAULT_CREDENTIALS,
    "one of omit, same-origin and include",
    (v): v is RequestCredentials => v === "omit" || v === "same-origin" || v === "include",
  );

export async function httpFetch(
  method: string,
  input: unknown,
  httpCfg?: HttpCfg,
  externalSignal?: AbortSignal,
  /** What a URL that names no server is at, where there is no page to say. */
  origin?: string,
): Promise<EffectResult> {
  const x = input as RequestTarget & {
    headers?: Record<string, string>;
    body?: unknown;
    decode?: unknown;
  };
  const base = httpCfg?.baseUrl ?? "";
  // Each failure before the request is `final`: nothing was sent, so a retry would fail the same
  // way.
  let url: string;
  try {
    url = reachable(requestUrl(x, base), origin);
  } catch (e) {
    return { kind: "err", value: httpError(0, errorText(e)), final: true };
  }
  // The program's own headers stay on the base's origin, or the page's where there is no base.
  // `credentials` without a base go everywhere: a cookie is only ever sent to its own origin.
  const own = sameOrigin(url, base, origin);
  if (!own && base === "" && httpCfg?.headers) warnWithheld(httpCfg, url);
  // A `Decoder.Response` holds the decoder of the body.
  const whole = (x.decode as { response?: unknown } | null | undefined)?.response;
  const decode = decodeOf(whole ?? x.decode);
  if (typeof decode === "object") {
    return { kind: "err", value: httpError(0, decode.refused), final: true };
  }
  let encoded: Encoded = {};
  if (x.body !== undefined && method !== "GET" && method !== "HEAD") {
    try {
      encoded = encodeBody(x.body);
    } catch (e) {
      // A body that cannot be sent as written fails the effect, before any request.
      return { kind: "err", value: httpError(0, errorText(e)), final: true };
    }
  }
  const headers: Record<string, string> = {};
  const layers = [
    defaultHeaders(decode, encoded.contentType),
    own && httpCfg?.headers ? safeCallHeaders(httpCfg.headers) : {},
    x.headers ?? {},
  ];
  // A value the types rule out but a lax decoder let through as `undefined` sets nothing, so it
  // never removes a lower layer's header.
  for (const layer of layers) {
    for (const [k, v] of Object.entries(layer)) if (v !== undefined) setHeader(headers, k, v);
  }
  // A `FormData` body's Content-Type must carry the boundary only fetch knows.
  if (encoded.body instanceof FormData) setHeader(headers, "Content-Type");
  const init: RequestInit = {
    method,
    headers,
    credentials: credentialsOf(own || base === "" ? httpCfg?.credentials : undefined),
  };
  if (encoded.body !== undefined) init.body = encoded.body;

  const timeoutMs = timeoutOf(httpCfg?.timeout);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  init.signal = controller.signal;
  const onExternalAbort = (): void => controller.abort();
  if (externalSignal?.aborted) onExternalAbort();
  externalSignal?.addEventListener("abort", onExternalAbort);
  /** What the request ended in where it was stopped, which the response it had says nothing of. */
  const stopped = (): EffectResult | undefined => {
    if (externalSignal?.aborted) return { kind: "err", value: abortedHttpError() };
    if (controller.signal.aborted) return { kind: "err", value: httpError(0, "timeout") };
    return undefined;
  };

  let res: Response | undefined;
  try {
    res = await fetch(url, init);
    // 401 / 403 / 5xx too: the dispatcher routes them to `app.http`'s handlers by status.
    if (!res.ok) {
      const body = await res.text().catch(() => undefined);
      const failed: EffectResult = {
        kind: "err",
        value: httpError(res.status, res.statusText, body, headersOf(res)),
      };
      // A status whose body a cancel or a timeout cut short would fire `app.http`'s handler for it.
      return body === undefined ? (stopped() ?? failed) : failed;
    }
    const response = res;
    const decoded = await decodeRead(decode, {
      text: () => response.text(),
      bytes: async () => new Uint8Array(await response.arrayBuffer()),
    });
    const responded = { status: res.status, headers: headersOf(res) };
    if (!decoded.ok) {
      const { message, text } = decoded;
      return { kind: "err", value: httpError(res.status, message, text, responded.headers) };
    }
    return {
      kind: "ok",
      value: whole === undefined ? decoded.value : { ...responded, body: decoded.value },
    };
  } catch (e) {
    // A response that arrived keeps its status, so a 2xx whose body read failed is not retried:
    // the server already took the request.
    const headers = res && headersOf(res);
    return (
      stopped() ?? {
        kind: "err",
        value: httpError(res?.status ?? 0, String(e), undefined, headers),
      }
    );
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

/** An omitted `body` is `None`. */
export function httpError(
  status: number,
  message: string,
  body?: string,
  headers: Record<string, string> = {},
): HttpError {
  return { status, message, body: body === undefined ? NONE : someOf(body), headers };
}

/**
 * The headers of `res`, each under its name in small letters. A browser never shows a page
 * `set-cookie`, and what a server reads here is sent on to one.
 */
function headersOf(res: Response): Record<string, string> {
  const { "set-cookie": _, ...shown } = headersUnderSmallNames(res.headers);
  return shown;
}

type Tagged = { _tag: string; _0?: unknown };
type Encoded = { body?: BodyInit; contentType?: string };

// No `User-Agent`: a browser does not reliably let a script set it.
function defaultHeaders(decode: Decode, contentType?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (decodesJson(decode)) headers.Accept = "application/json";
  if (contentType) headers["Content-Type"] = contentType;
  return headers;
}

function encodeBody(body: unknown): Encoded {
  const t = body as Tagged | null;
  switch (t !== null && typeof t === "object" ? t._tag : undefined) {
    case "Json":
      // `Json` of Unit carries no value; it is sent as JSON `null`, never as an
      // empty body under a JSON Content-Type.
      return { body: JSON.stringify(t?._0 ?? null), contentType: "application/json" };
    case "Form":
      return {
        body: formEncoded((t?._0 ?? {}) as Keyed<string>),
        contentType: "application/x-www-form-urlencoded",
      };
    case "Multipart":
      return { body: formDataOf((t?._0 ?? {}) as Keyed<unknown>) };
    case "Text":
      return { body: String(t?._0) };
    case "Bytes":
      return { body: t?._0 as BodyInit };
    case "Empty":
      return {};
    default:
      return { body: JSON.stringify(body), contentType: "application/json" };
  }
}

/** What a `Multipart` holds, as the `FormData` fetch encodes. */
function formDataOf(parts: Keyed<unknown>): FormData {
  const fd = new FormData();
  for (const [name, v] of keyedValues(parts)) {
    const tagged = v !== null && typeof v === "object" && "_tag" in v ? (v as Tagged) : undefined;
    const inner = tagged ? tagged._0 : v;
    if (tagged?._tag === "FileV") {
      const file = (inner as { _file?: unknown } | null)?._file ?? inner;
      if (!(file instanceof Blob)) throw new Error(`Multipart field "${name}" holds no file`);
      fd.append(name, file);
    } else fd.append(name, String(inner));
  }
  return fd;
}

/** The key `headers` holds `name` under, compared case-insensitively. */
function headerKey(headers: Record<string, string>, name: string): string | undefined {
  const lower = name.toLowerCase();
  return Object.keys(headers).find((k) => k.toLowerCase() === lower);
}

/** Set `name` to `value`, or remove it, replacing it under whatever case it has. */
function setHeader(headers: Record<string, string>, name: string, value?: string): void {
  const old = headerKey(headers, name);
  if (old !== undefined) delete headers[old];
  if (value !== undefined) headers[name] = value;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** The part of an HTTP effect's request that names what is asked for. */
export type RequestTarget = {
  url?: string;
  params?: Record<string, string>;
  query?: Keyed<string>;
};

/**
 * The URL the built-in handler fetches for a request under the base-url `base`, for a host provider
 * that sends the request itself. Each `{name}` of `url` is filled from `params`, encoded as the one
 * path segment or query value it is written in.
 *
 * Throws where the handler refuses the request: a `..` segment takes the one before it out of the
 * path, so it leads to a path the program did not write.
 */
export function requestUrl(request: RequestTarget, base = ""): string {
  // A request whose type the checker does not know can hold any value here.
  const template = String(request.url ?? "");
  const fill = (part: string): string => fillNames(part, request.params ?? {});
  const refused = filledWithDots(template, fill);
  if (refused !== undefined) throw new Error(refused);
  const joined = joinBase(base, filledTemplate(template, fill));
  if (climbs(joined)) throw new Error(`${shownResult(joined)} climbs out of a path with ".."`);
  return withQuery(joined, request.query ?? {});
}

/** Whether a `..` segment follows one that `url` names, its host or root included, as none does in `../a`. */
function climbs(url: string): boolean {
  const segments = pathSegments(url).map(plainDots);
  const first = segments.findIndex((s) => s !== "." && s !== "..");
  return first >= 0 && segments.includes("..", first);
}

const warnedOfWithheld = new WeakSet<HttpCfg>();

function warnWithheld(httpCfg: HttpCfg, url: string): void {
  if (warnedOfWithheld.has(httpCfg)) return;
  warnedOfWithheld.add(httpCfg);
  console.warn(
    `kumiki: app.http.headers do not go with ${shownResult(url)}: with no base-url they stay on the ` +
      "page's own origin. Set app.http.base-url to the API's address, or to \"/\" where that is the page's.",
  );
}

const ABSOLUTE_URL = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/\/)/;

// The base is a prefix, not a URL to resolve against: `new URL("/users", base)`
// would drop the base's own path.
function joinBase(base: string, url: string): string {
  if (/[?#]/.test(base) || url === "" || url.startsWith("?") || url.startsWith("#")) {
    return base + url;
  }
  if (!base || ABSOLUTE_URL.test(url)) return url;
  const trimmed = base.replace(/\/+$/, "");
  return url.startsWith("/") ? trimmed + url : `${trimmed}/${url}`;
}

const NO_PAGE = "http://page.invalid/";

/** `url` as `fetch` takes it: whole where `origin` is what it is at, and as it is in a page. */
function reachable(url: string, origin: string | undefined): string {
  if (origin !== undefined) return new URL(url, origin).href;
  if (globalThis.location !== undefined || URL.canParse(url)) return url;
  throw new Error(
    `${shownResult(url)} names no server, and there is no page to be at one — give renderToString ` +
      'an origin, such as "https://example.com", or set app.http.base-url',
  );
}

/** `href` where it is a page's a url can be relative to, which `about:srcdoc` is not. */
const webPage = (href?: string): string | undefined =>
  href !== undefined && /^https?:/i.test(href) ? href : undefined;

/**
 * Whether `url` is on the origin `base` names, or on the page's where it names none. `fetch` reads
 * a relative url against the document's base URL, which `<base href>` can put on another origin
 * than the page's. With no page, as on a server, both are read against `server`, or an origin no url
 * can name.
 */
function sameOrigin(url: string, base: string, server?: string): boolean {
  const { document, location, origin }: Partial<Pick<Window, "document" | "location" | "origin">> =
    globalThis;
  const readAgainst = server ?? webPage(document?.baseURI ?? location?.href) ?? NO_PAGE;
  // A sandboxed frame has no origin, and its `about:srcdoc` has its parent's base URL.
  const page = server ?? webPage(location?.href) ?? webPage(origin) ?? readAgainst;
  try {
    const own = new URL(leavesOrigin(base) ? base : page, readAgainst);
    return new URL(url, readAgainst).origin === own.origin;
  } catch {
    return false;
  }
}

function safeCallHeaders(thunk: () => Record<string, string>): Record<string, string> {
  try {
    return thunk() ?? {};
  } catch (e) {
    console.error(
      `app.http.headers threw — the request carries no global headers: ${errorText(e)}`,
    );
    return {};
  }
}

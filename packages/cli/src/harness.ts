import { readFileSync } from "node:fs";
import { messageOf } from "./text.ts";

/** One scripted response. `json` and `text` are alternatives; `json` wins. */
export type HttpResponseFixture = {
  /** Default 200. */
  status?: number;
  /** Serialized as the body, with `content-type: application/json`. */
  json?: unknown;
  /** Body verbatim (UTF-8), for `Decoder.Text` / `Decoder.Bytes` / `Decoder.None`. */
  text?: string;
  headers?: Record<string, string>;
};

/**
 * The response of each request a run makes, keyed `METHOD /path`: the path of the request's URL,
 * with its query when the key is for that query alone. A list is answered in order, and its last
 * response repeats.
 */
export type HttpFixture = Record<string, HttpResponseFixture | HttpResponseFixture[]>;

const RESPONSE_KEYS = ["status", "json", "text", "headers"] as const satisfies ReadonlyArray<
  keyof HttpResponseFixture
>;

/** The page the headless tiers open, which each smoke or scenario run starts on. */
export const PAGE_URL = "http://localhost/";

/**
 * Opens the page at `path`. A run before may have moved the history router's path, or sent the
 * document to another origin, which the headless DOM records without loading anything.
 */
export function openPage(path: string): void {
  if (location.href !== PAGE_URL) location.href = PAGE_URL;
  history.replaceState(null, "", path);
}

/** Put the page back at `PAGE_URL`. */
export const atPageRoot = (): void => openPage("/");

let currentFixture: HttpFixture | null = null;
let currentFile: string | undefined;
let cursors: Record<string, number> = {};
let requestLog: string[] = [];

/**
 * Answer the requests that follow from `fixture`. `file` is where it was read from, or would have
 * been: a request it does not answer is reported with that path, as the place its response goes.
 */
export function useHttpFixture(fixture: HttpFixture | null, file?: string): void {
  currentFixture = fixture;
  currentFile = file;
  cursors = {};
  requestLog = [];
}

export function httpRequests(): string[] {
  return [...requestLog];
}

/** Where a file of the program at `kumikiPath` is: beside it, under the program's name. */
function beside(kumikiPath: string, extension: string): string {
  if (!kumikiPath.endsWith(".kumiki")) {
    throw new Error(`not a Kumiki source, so nothing sits beside it: ${kumikiPath}`);
  }
  return `${kumikiPath.slice(0, -".kumiki".length)}${extension}`;
}

export const httpFixturePath = (kumikiPath: string): string => beside(kumikiPath, ".http.json");

/** Where the results are that a smoke run answers the effects of the program at `kumikiPath` with. */
export const effectScriptsPath = (kumikiPath: string): string =>
  beside(kumikiPath, ".effects.json");

/** What the JSON file at `path` holds, or `null` where there is none. */
function readJsonFile(path: string): { doc: unknown } | null {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  try {
    return { doc: JSON.parse(raw) };
  } catch (e) {
    throw new Error(`${path} is not valid JSON: ${messageOf(e)}`);
  }
}

/** What the file of scripted results holds: only a run of the program can judge it. */
export const readEffectScripts = (kumikiPath: string): { doc: unknown } | null =>
  readJsonFile(effectScriptsPath(kumikiPath));

export function readHttpFixture(kumikiPath: string): HttpFixture | null {
  const path = httpFixturePath(kumikiPath);
  const read = readJsonFile(path);
  if (read === null) return null;
  const { doc } = read;
  const problems = fixtureProblems(doc);
  if (problems.length > 0) {
    throw new Error([`${path} is not an HTTP fixture:`, ...problems].join("\n  "));
  }
  return doc as HttpFixture;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A value as a problem names it: a scalar as its JSON, anything larger by its kind. */
function shown(v: unknown): string {
  if (Array.isArray(v)) return "a list";
  return isRecord(v) ? "an object" : JSON.stringify(v);
}

const REQUEST_KEY = /^[A-Z]+ \/\S*$/;

/**
 * What keeps `doc` from being a fixture, in the order the file has it. A key no request can match
 * and a key a response does not take are both read as nothing, so a file with either would answer
 * differently from what it says: they are refused instead.
 */
function fixtureProblems(doc: unknown): string[] {
  if (!isRecord(doc)) {
    return [
      `it must be an object of requests, each "METHOD /path" with its response, not ${shown(doc)}`,
    ];
  }
  return Object.entries(doc).flatMap(([key, entry]) => {
    const where = JSON.stringify(key);
    if (!REQUEST_KEY.test(key)) {
      return [
        `${where}: not a request — a key is the method in capitals, a space, and the path from its "/" on, as "GET /quote" is; the origin is not part of it`,
      ];
    }
    if (!Array.isArray(entry)) {
      return isRecord(entry)
        ? responseProblems(entry, where)
        : [`${where}: must be a response or a list of responses, not ${shown(entry)}`];
    }
    if (entry.length === 0) return [`${where}: a list of responses needs at least one`];
    return entry.flatMap((response: unknown, i) =>
      isRecord(response)
        ? responseProblems(response, `${where}[${i}]`)
        : [`${where}[${i}]: must be a response, not ${shown(response)}`],
    );
  });
}

function responseProblems(response: Record<string, unknown>, where: string): string[] {
  const problems = Object.keys(response)
    .filter((key) => !(RESPONSE_KEYS as readonly string[]).includes(key))
    .map((key) => `${where}: unknown key "${key}" (${RESPONSE_KEYS.join(", ")})`);
  const { status, text, headers } = response;
  // The range a `Response` can be constructed with.
  if (
    status !== undefined &&
    !(typeof status === "number" && Number.isInteger(status) && status >= 200 && status <= 599)
  ) {
    problems.push(
      `${where}: "status" must be a whole number from 200 to 599, not ${shown(status)}`,
    );
  }
  if (text !== undefined && typeof text !== "string") {
    problems.push(`${where}: "text" must be a string, not ${shown(text)}`);
  }
  if (headers !== undefined) {
    if (!isRecord(headers)) {
      problems.push(`${where}: "headers" must be an object of strings, not ${shown(headers)}`);
    } else {
      for (const [name, value] of Object.entries(headers)) {
        if (typeof value === "string") continue;
        problems.push(
          `${where}: "headers" must be an object of strings; "${name}" is ${shown(value)}`,
        );
      }
    }
  }
  return problems;
}

export function installTestDoubles(): void {
  installFetchDouble();
  installWebSocketDouble();
  installIntersectionObserverDouble();
  installDownloadDouble();
}

function installFetchDouble(): void {
  const g = globalThis as unknown as { fetch: typeof fetch };
  g.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const target = new URL(url, PAGE_URL);
    requestLog.push(`${method} ${target.pathname}${target.search}`);
    const mode = init?.credentials;
    if (mode !== undefined && !["omit", "same-origin", "include"].includes(mode)) {
      throw new TypeError(`'${mode}' is not a valid value for enumeration RequestCredentials`);
    }
    const found = lookup(method, target);
    if (!found.found) {
      const key = `${method} ${target.pathname}${target.search}`;
      console.error(
        `no HTTP fixture for ${key} — ${found.why(key)} (the headless tiers never reach the network)`,
      );
      throw new Error(`no HTTP fixture for ${key}`);
    }
    await waitATick(init?.signal ?? null);
    return toResponse(found.response);
  };
}

type Lookup =
  | { found: true; response: HttpResponseFixture }
  /** `why` is appended to the miss message, so an empty queue does not read as a missing key. */
  | { found: false; why: (request: string) => string };

/** Resolve one request to the next scripted response, advancing that key's queue. */
function lookup(method: string, target: URL): Lookup {
  const from = currentFile ?? "the fixture the run was given";
  const miss = { found: false as const, why: (request: string) => `add "${request}" to ${from}` };
  if (!currentFixture) {
    if (currentFile !== undefined) return miss;
    const none = "the run has none: a program run from its file reads the .http.json beside it";
    return { found: false, why: () => none };
  }
  const withQuery = `${method} ${target.pathname}${target.search}`;
  const withoutQuery = `${method} ${target.pathname}`;
  const key = currentFixture[withQuery] !== undefined ? withQuery : withoutQuery;
  const entry = currentFixture[key];
  if (entry === undefined) return miss;
  if (!Array.isArray(entry)) return { found: true, response: entry };
  const first = entry[0];
  if (first === undefined) {
    return { found: false, why: () => `its queue in ${from} is empty` };
  }
  const idx = cursors[key] ?? 0;
  cursors[key] = idx + 1;
  return { found: true, response: entry[Math.min(idx, entry.length - 1)] ?? first };
}

function waitATick(signal: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, 0);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function abortError(): Error {
  const e = new Error("The operation was aborted.");
  e.name = "AbortError";
  return e;
}

function toResponse(fixture: HttpResponseFixture): Response {
  const headers: Record<string, string> = { ...(fixture.headers ?? {}) };
  let body: string | null = null;
  if (fixture.json !== undefined) {
    body = JSON.stringify(fixture.json);
    if (!headers["content-type"]) headers["content-type"] = "application/json";
  } else if (fixture.text !== undefined) {
    body = fixture.text;
  }
  const status = fixture.status ?? 200;
  // 204/205 carry no body per fetch, and constructing one with a body throws.
  return new Response(status === 204 || status === 205 ? null : body, { status, headers });
}

/** Puts in place a socket that opens, whatever its URL, and on which no message ever comes. */
function installWebSocketDouble(): void {
  class QuietSocket extends EventTarget {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    binaryType = "blob";
    readyState: number = QuietSocket.CONNECTING;

    constructor() {
      super();
      queueMicrotask(() => {
        if (this.readyState !== QuietSocket.CONNECTING) return;
        this.readyState = QuietSocket.OPEN;
        this.dispatchEvent(new Event("open"));
      });
    }

    send(): void {}

    close(): void {
      this.readyState = QuietSocket.CLOSED;
    }
  }
  (globalThis as { WebSocket?: unknown }).WebSocket = QuietSocket;
}

function installIntersectionObserverDouble(): void {
  class IntersectingObserver {
    private readonly cb: IntersectionObserverCallback;
    readonly root = null;
    readonly rootMargin = "0px";
    readonly thresholds: readonly number[] = [0];
    constructor(cb: IntersectionObserverCallback) {
      this.cb = cb;
    }
    observe(target: Element): void {
      queueMicrotask(() => {
        const entry = { isIntersecting: true, target } as IntersectionObserverEntry;
        this.cb([entry], this as unknown as IntersectionObserver);
      });
    }
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }
  (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver =
    IntersectingObserver as unknown as typeof IntersectionObserver;
}

/** Has a press of a link that downloads leave the page where it is, as a browser does. */
function installDownloadDouble(): void {
  const { click } = HTMLElement.prototype;
  HTMLAnchorElement.prototype.click = function (): void {
    if (!this.hasAttribute("download")) click.call(this);
  };
}

export function clearStorage(): void {
  const page = globalThis as { localStorage?: Storage; sessionStorage?: Storage };
  page.localStorage?.clear();
  page.sessionStorage?.clear();
}

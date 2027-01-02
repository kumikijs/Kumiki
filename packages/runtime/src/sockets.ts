import type { CapabilityRegistry, EffectResult, GiveItem } from "./core.ts";
import { decodeOf, decodeRead } from "./effects-decode.ts";
import { type RequestTarget, requestUrl } from "./request-url.ts";

type SocketError = { code: number; message: string };

/** Where a relative URL of a socket is at, as one of an HTTP request is. */
type SocketCfg = { baseUrl?: string } | undefined;

/** The socket each app opened last at each URL, by what gives the app its capabilities. */
const opened = new WeakMap<CapabilityRegistry, Map<string, WebSocket>>();

/** What stands for a failure, as the error a socket fails with. Its `code` is 0 where no server gave one. */
export function socketError(value: unknown): SocketError {
  const { code = 0, message = String(value) } = Object(value) as Partial<SocketError>;
  return { code, message };
}

const failed = (message: string, code = 0): EffectResult & { kind: "err" } => ({
  kind: "err",
  value: { code, message },
});

/** What would fail the same way again. */
const refused = (message: string): EffectResult => ({ ...failed(message), final: true });

function socketUrl(request: RequestTarget, cfg: SocketCfg): string {
  const url = new URL(requestUrl(request, cfg?.baseUrl), document.baseURI);
  url.protocol = url.protocol.replace(/^http/, "ws");
  return url.href;
}

/** The close codes of a server that had nothing more to say: with a code for it, or with none. */
const ENDED: ReadonlySet<number> = new Set([1000, 1005]);

/** Opens a socket, and gives each message as an item until either side closes it. */
export function socketConnect(
  input: unknown,
  cfg: SocketCfg,
  caps: CapabilityRegistry,
  signal: AbortSignal,
  item: GiveItem,
): Promise<EffectResult> {
  const request = input as RequestTarget & { decode?: unknown; protocols?: string[] };
  const decode = decodeOf(request.decode);
  if (typeof decode === "object") return Promise.resolve(refused(decode.refused));
  let url: string;
  let socket: WebSocket;
  try {
    url = socketUrl(request, cfg);
    socket = new WebSocket(url, request.protocols ?? []);
  } catch (e) {
    return Promise.resolve(refused(socketError(e).message));
  }
  socket.binaryType = "arraybuffer";
  const sockets = opened.get(caps) ?? new Map<string, WebSocket>();
  opened.set(caps, sockets.set(url, socket));
  return new Promise((resolve) => {
    let connected = false;
    let ended = false;
    const end = (result: EffectResult): void => {
      ended = true;
      if (sockets.get(url) === socket) sockets.delete(url);
      socket.close();
      resolve(result);
    };
    // Each message is read before the next, and the last before the close that follows it.
    let read = Promise.resolve();
    const inTurn = (run: () => Promise<void> | void): void => {
      read = read.then(run);
    };
    socket.addEventListener("open", () => {
      connected = true;
    });
    socket.addEventListener("message", ({ data }: MessageEvent<string | ArrayBuffer>) =>
      inTurn(async () => {
        const decoded = await decodeRead(decode, {
          text: async () => (typeof data === "string" ? data : new TextDecoder().decode(data)),
          bytes: async () =>
            typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data),
        });
        if (ended) return;
        if (decoded.ok) item(decoded.value);
        else end(refused(decoded.message));
      }),
    );
    socket.addEventListener("close", ({ code, reason }) =>
      inTurn(() => {
        const lost = connected ? "connection lost" : "could not connect";
        const why = reason || (code === 1006 ? lost : `closed with ${code}`);
        end(ENDED.has(code) ? { kind: "ok", value: null } : failed(why, code));
      }),
    );
    signal.addEventListener("abort", () => end(failed("aborted")), { once: true });
  });
}

/** Sends on the socket the app has open at the URL, or is opening there. */
export async function socketSend(
  input: unknown,
  cfg: SocketCfg,
  caps: CapabilityRegistry,
  signal: AbortSignal,
): Promise<EffectResult> {
  const request = input as RequestTarget & { body?: unknown };
  let message: string | Uint8Array<ArrayBuffer>;
  let socket: WebSocket | undefined;
  try {
    message = messageOf(request.body);
    socket = opened.get(caps)?.get(socketUrl(request, cfg));
  } catch (e) {
    return refused(socketError(e).message);
  }
  if (socket?.readyState === WebSocket.CONNECTING) await settled(socket, signal);
  if (socket?.readyState !== WebSocket.OPEN) return failed("not connected");
  if (signal.aborted) return failed("aborted");
  socket.send(message);
  return { kind: "ok", value: null };
}

/** Waits until `socket` is open, or never will be. */
function settled(socket: WebSocket, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => resolve();
    socket.addEventListener("open", done, { once: true });
    socket.addEventListener("close", done, { once: true });
    signal.addEventListener("abort", done, { once: true });
  });
}

function messageOf(body: unknown): string | Uint8Array<ArrayBuffer> {
  const { _tag: kind, _0: held } = Object(body) as { _tag?: unknown; _0?: unknown };
  switch (kind) {
    case "Json":
      return JSON.stringify(held ?? null);
    case "Text":
      return String(held);
    case "Bytes":
      return held as Uint8Array<ArrayBuffer>;
    default:
      throw new Error(`a socket sends Json, Text or Bytes, not ${String(kind ?? body)}`);
  }
}

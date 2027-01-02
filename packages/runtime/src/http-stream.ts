import type { EffectResult, GiveItem } from "./core.ts";
import { type Decode, decodeRead, decodesJson } from "./effects-decode.ts";
import {
  type HttpCfg,
  type HttpRequest,
  httpError,
  type Responded,
  sendRequest,
  undecodable,
} from "./effects-http.ts";

/** What a `Decoder.Event` reads an event of a stream as, its `data` being the text yet to decode. */
type ServerEvent = { event: string; id: string; data: string };

/** The id of the last event each run has read, for the attempt that takes up one that was lost. */
const lastIds = new WeakMap<GiveItem, string>();

/** What an API that answers in server-sent events ends its answer with. */
const END = "[DONE]";

/**
 * Sends the request and gives each part of its response as an item, while the rest is on the way:
 * the events of a `text/event-stream`, and of any other the lines that `Decoder.Json` reads, or the
 * text or the bytes as they arrive.
 */
export function httpStream(
  method: string,
  input: unknown,
  httpCfg: HttpCfg | undefined,
  signal: AbortSignal,
  item: GiveItem,
): Promise<EffectResult> {
  const request = input as HttpRequest;
  const named = (request.decode as { event?: unknown } | null | undefined)?.event;
  const lastId = lastIds.get(item);
  return sendRequest(
    method,
    lastId ? { ...request, headers: { ...request.headers, "Last-Event-ID": lastId } } : request,
    {
      decoder: named ?? request.decode,
      accept: (decode) => accepted(decode, named !== undefined),
      cache: "no-store",
      // Any other method asks the server for the work again, and any other body begins anew.
      resumes: (responded) => method === "GET" && isEventStream(responded),
      async read(decode, { body }, responded, begun) {
        begun();
        const ended: EffectResult = { kind: "ok", value: null };
        if (!body) return ended;
        const give = async (text: string, of: (value: unknown) => unknown = (v) => v) => {
          const decoded = await decodeRead(decode, {
            text: async () => text,
            bytes: async () => new TextEncoder().encode(text),
          });
          if (!decoded.ok) return { ...undecodable(decoded, responded), final: true };
          item(of(decoded.value));
          return undefined;
        };
        if (decode === "bytes" && named === undefined) {
          for await (const bytes of piecesOf(body)) item(bytes);
          return ended;
        }
        if (!isEventStream(responded)) {
          if (named !== undefined) return noEvents(responded);
          const texts = textsOf(body);
          for await (const text of decodesJson(decode) ? linesOf(texts) : texts) {
            const failed = text.trim() === "" && decodesJson(decode) ? undefined : await give(text);
            if (failed) return failed;
          }
          return ended;
        }
        for await (const { data, ...of } of eventsOf(body, (id) => lastIds.set(item, id))) {
          if (data === END) return ended;
          const failed = await give(
            data,
            named === undefined ? undefined : (v) => ({ ...of, data: v }),
          );
          if (failed) return failed;
        }
        return ended;
      },
    },
    httpCfg,
    signal,
  );
}

function accepted(decode: Decode, events: boolean): string | undefined {
  if (events) return "text/event-stream";
  if (decode === "bytes") return undefined;
  return `text/event-stream, ${decodesJson(decode) ? "application/x-ndjson" : "text/*"}`;
}

const isEventStream = ({ headers }: Responded): boolean =>
  /^text\/event-stream\b/i.test(headers["content-type"] ?? "");

function noEvents({ status, headers }: Responded): EffectResult {
  const type = JSON.stringify(headers["content-type"] ?? "");
  const message = `decode failed: the response is ${type}, and Decoder.Event reads "text/event-stream"`;
  return { kind: "err", value: httpError(status, message, undefined, headers), final: true };
}

async function* piecesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    // One that is left before its end is not read any further.
    reader.cancel().catch(() => {});
  }
}

async function* textsOf(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  for await (const piece of piecesOf(body)) {
    const text = decoder.decode(piece, { stream: true });
    if (text !== "") yield text;
  }
  const rest = decoder.decode();
  if (rest !== "") yield rest;
}

async function* linesOf(texts: AsyncIterable<string>): AsyncGenerator<string> {
  let rest = "";
  for await (const text of texts) {
    // A "\r" that ends a piece may be the first half of a "\r\n".
    const lines = (rest + text).split(/\r\n|\n|\r(?!$)/);
    rest = lines.pop() ?? "";
    yield* lines;
  }
  if (rest !== "") yield* rest.split("\r");
}

const FIELD = /^([^:]*)(?::\x20?(.*))?$/s;

/** The events of an event stream. `seen` is told of each id as the events under it are complete. */
async function* eventsOf(
  body: ReadableStream<Uint8Array>,
  seen: (id: string) => void,
): AsyncGenerator<ServerEvent> {
  let id = "";
  let event = "";
  let data: string[] = [];
  for await (const line of linesOf(textsOf(body))) {
    if (line === "") {
      seen(id);
      if (data.length > 0) yield { event: event || "message", id, data: data.join("\n") };
      event = "";
      data = [];
      continue;
    }
    const [, field, value = ""] = FIELD.exec(line) ?? [];
    if (field === "data") data.push(value);
    else if (field === "event") event = value;
    else if (field === "id" && !value.includes("\0")) id = value;
  }
}

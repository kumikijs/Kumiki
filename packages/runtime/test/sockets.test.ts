import { type CapabilityRegistry, socketConnect, socketError, socketSend } from "@kumikijs/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** A `WebSocket` whose server is the test. */
class FakeSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;
  static all: FakeSocket[] = [];
  readyState: number = FakeSocket.CONNECTING;
  binaryType = "blob";
  readonly sent: unknown[] = [];
  readonly url: string;
  readonly protocols: string[];

  constructor(url: string, protocols: string[]) {
    super();
    this.url = url;
    this.protocols = protocols;
    FakeSocket.all.push(this);
  }

  send(message: unknown): void {
    this.sent.push(message);
  }

  close(): void {
    this.readyState = FakeSocket.CLOSED;
  }

  accept(): void {
    this.readyState = FakeSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }

  say(data: unknown): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  hangUp(code: number, reason = ""): void {
    this.readyState = FakeSocket.CLOSED;
    this.dispatchEvent(Object.assign(new Event("close"), { code, reason }));
  }
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
});

const anApp = (): CapabilityRegistry => ({ has: () => true, provider: () => undefined });

type Connecting = { url?: string; decode?: unknown; protocols?: string[]; baseUrl?: string };

function connect(caps: CapabilityRegistry, { baseUrl, ...request }: Connecting = {}) {
  const ctl = new AbortController();
  const items: unknown[] = [];
  const cfg = baseUrl === undefined ? undefined : { baseUrl };
  const input = { url: "/live", decode: "json", ...request };
  const result = socketConnect(input, cfg, caps, ctl.signal, (item) => items.push(item));
  const socket = FakeSocket.all.at(-1) as FakeSocket;
  return { items, result, socket, stop: () => ctl.abort() };
}

const send = (
  caps: CapabilityRegistry,
  body: unknown,
  url = "/live",
  ctl = new AbortController(),
) => socketSend({ url, body }, undefined, caps, ctl.signal);

const ended = { kind: "ok", value: null };
const failure = (code: number, message: string) => ({ kind: "err", value: { code, message } });

describe("socket.connect", () => {
  it.each<[string, Connecting, string]>([
    ["a path of the page's own server", {}, "ws://localhost:3000/live"],
    [
      "a path below base-url",
      { baseUrl: "https://api.example.com/v1" },
      "wss://api.example.com/v1/live",
    ],
    ["an address of its own", { url: "wss://feed.example.com/x" }, "wss://feed.example.com/x"],
  ])("opens %s", (_, request, url) => {
    expect(connect(anApp(), request).socket.url).toBe(url);
  });

  it("offers the protocols it is given", () => {
    expect(connect(anApp()).socket.protocols).toEqual([]);
    expect(connect(anApp(), { protocols: ["v2", "v1"] }).socket.protocols).toEqual(["v2", "v1"]);
  });

  it("gives each message, and ends as the server has no more to say", async () => {
    const { items, result, socket } = connect(anApp());
    socket.accept();
    socket.say('{"n":1}');
    socket.say('{"n":2}');
    socket.hangUp(1000);
    expect(await result).toEqual(ended);
    expect(items).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it("ends the same way with a close that has no code", async () => {
    const { result, socket } = connect(anApp());
    socket.accept();
    socket.hangUp(1005);
    expect(await result).toEqual(ended);
  });

  it.each<[string, unknown, unknown, unknown]>([
    ["a text", "text", "hi", "hi"],
    ["bytes as text", "text", new TextEncoder().encode("hi").buffer, "hi"],
    ["bytes", "bytes", new Uint8Array([1, 2]).buffer, new Uint8Array([1, 2])],
    ["a text as bytes", "bytes", "hi", new TextEncoder().encode("hi")],
  ])("reads %s", async (_, decode, said, item) => {
    const { items, result, socket } = connect(anApp(), { decode });
    socket.accept();
    socket.say(said);
    socket.hangUp(1000);
    await result;
    expect(items).toEqual([item]);
    expect(socket.binaryType).toBe("arraybuffer");
  });

  it.each<[string, number, string, string]>([
    ["with the reason a server gives", 4401, "sign in", "sign in"],
    ["with the code where it gives none", 1011, "", "closed with 1011"],
    ["as the connection is lost", 1006, "", "connection lost"],
  ])("fails %s", async (_, code, reason, message) => {
    const { result, socket } = connect(anApp());
    socket.accept();
    socket.hangUp(code, reason);
    expect(await result).toEqual(failure(code, message));
  });

  it("says that it never was connected", async () => {
    const { result, socket } = connect(anApp());
    socket.hangUp(1006);
    expect(await result).toEqual(failure(1006, "could not connect"));
  });

  it("closes at the first message the decoder refuses", async () => {
    const { items, result, socket } = connect(anApp());
    socket.accept();
    socket.say("{");
    socket.say("1");
    expect(await result).toMatchObject({
      kind: "err",
      final: true,
      value: { code: 0, message: expect.stringMatching(/^decode failed: /) },
    });
    expect(socket.readyState).toBe(FakeSocket.CLOSED);
    await new Promise((done) => setTimeout(done, 0));
    expect(items).toEqual([]);
  });

  it("closes the socket as it is stopped", async () => {
    const { result, socket, stop } = connect(anApp());
    socket.accept();
    stop();
    expect(await result).toEqual(failure(0, "aborted"));
    expect(socket.readyState).toBe(FakeSocket.CLOSED);
  });

  it("opens nothing at an address that is none", async () => {
    const { result } = connect(anApp(), { url: "wss://" });
    expect(await result).toMatchObject({ kind: "err", final: true, value: { code: 0 } });
    expect(FakeSocket.all).toEqual([]);
  });
});

describe("socket.send", () => {
  const json = (value: unknown) => ({ _tag: "Json", _0: value });
  const notConnected = failure(0, "not connected");

  it.each<[string, unknown, unknown]>([
    ["JSON", json({ n: 1 }), '{"n":1}'],
    ["a text", { _tag: "Text", _0: "hi" }, "hi"],
    ["bytes", { _tag: "Bytes", _0: new Uint8Array([1]) }, new Uint8Array([1])],
  ])("sends %s on the socket open at the URL", async (_, body, sent) => {
    const caps = anApp();
    const { socket } = connect(caps);
    socket.accept();
    expect(await send(caps, body)).toEqual(ended);
    expect(socket.sent).toEqual([sent]);
  });

  it("waits for one that is opening, in the order of the sends", async () => {
    const caps = anApp();
    const { socket } = connect(caps);
    const sending = Promise.all([send(caps, json(1)), send(caps, json(2))]);
    expect(socket.sent).toEqual([]);
    socket.accept();
    expect(await sending).toEqual([ended, ended]);
    expect(socket.sent).toEqual(["1", "2"]);
  });

  it("fails where the one it waited for never opens, or it is stopped first", async () => {
    const caps = anApp();
    const first = connect(caps);
    const waiting = send(caps, json(1));
    first.socket.hangUp(1006);
    expect(await waiting).toEqual(notConnected);
    const second = connect(caps);
    const ctl = new AbortController();
    const stopped = send(caps, json(1), "/live", ctl);
    ctl.abort();
    expect(await stopped).toEqual(notConnected);
    expect(second.socket.sent).toEqual([]);
  });

  it("finds none at another URL, of another app, or once it is closed", async () => {
    const caps = anApp();
    const { result, socket } = connect(caps);
    socket.accept();
    expect(await send(caps, json(1), "/other")).toEqual(notConnected);
    expect(await send(anApp(), json(1))).toEqual(notConnected);
    socket.hangUp(1000);
    await result;
    expect(await send(caps, json(1))).toEqual(notConnected);
  });

  it("sends on the newest of several at one URL", async () => {
    const caps = anApp();
    const older = connect(caps);
    const newer = connect(caps);
    older.socket.accept();
    newer.socket.accept();
    older.stop();
    await send(caps, json(1));
    expect([older.socket.sent, newer.socket.sent]).toEqual([[], ["1"]]);
  });

  it("refuses a body that is no message", async () => {
    const caps = anApp();
    connect(caps).socket.accept();
    expect(await send(caps, { _tag: "Form", _0: {} })).toEqual({
      ...failure(0, "a socket sends Json, Text or Bytes, not Form"),
      final: true,
    });
  });
});

it.each<[unknown, unknown]>([
  [
    { code: 4401, message: "sign in" },
    { code: 4401, message: "sign in" },
  ],
  [{ message: "aborted" }, { code: 0, message: "aborted" }],
  [new Error("down"), { code: 0, message: "down" }],
  ["down", { code: 0, message: "down" }],
  [null, { code: 0, message: "null" }],
])("reads %j as the error of a socket", (value, error) => {
  expect(socketError(value)).toEqual(error);
});

import { describe, expect, it, vi } from "vitest";
import { fixtureFetch } from "./fixture";

describe("the fixture fetch", () => {
  it("answers a request by method and path, as JSON, from any host", async () => {
    const fetch = fixtureFetch({ "GET /api/quote": { json: { text: "hi" } } }, 0);
    const res = await fetch("https://api.example.com/api/quote");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.json()).toEqual({ text: "hi" });
  });

  it("walks a queue and repeats its last answer", async () => {
    const fetch = fixtureFetch({ "GET /q": [{ status: 503 }, { status: 503 }, { text: "ok" }] }, 0);
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await fetch("/q")).status);
    expect(statuses).toEqual([503, 503, 200, 200]);
  });

  it("carries on a queue from the cursors it is handed, and leaves them where it stopped", async () => {
    const cursors = { "GET /q": 1 };
    const fetch = fixtureFetch(
      { "GET /q": [{ text: "a" }, { text: "b" }, { text: "c" }] },
      0,
      cursors,
    );
    expect(await (await fetch("/q")).text()).toBe("b");
    expect(cursors).toEqual({ "GET /q": 2 });
  });

  it("prefers the entry that names the query, and answers 404 to anything else", async () => {
    const fetch = fixtureFetch(
      { "GET /s?q=a": { text: "a" }, "GET /s": { text: "any" }, "POST /s": { text: "post" } },
      0,
    );
    expect(await (await fetch("/s?q=a")).text()).toBe("a");
    expect(await (await fetch("/s?q=b")).text()).toBe("any");
    expect(await (await fetch("/s", { method: "post" })).text()).toBe("post");
    expect((await fetch("/missing")).status).toBe(404);
  });

  it("answers a 204 or 205 with no body", async () => {
    const fetch = fixtureFetch({ "POST /out": { status: 204 }, "POST /reset": { status: 205 } }, 0);
    const out = await fetch("/out", { method: "POST" });
    expect(out.status).toBe(204);
    expect(out.body).toBeNull();
    expect((await fetch("/reset", { method: "POST" })).status).toBe(205);
  });

  it("names a request it has no answer for in the status text and the console", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await fixtureFetch({}, 0)("/api/posts/x?draft=1", { method: "put" });
    expect(res.status).toBe(404);
    expect(res.statusText).toBe("no demo response for PUT /api/posts/x?draft=1");
    expect(logged).toHaveBeenCalledWith("no demo response for PUT /api/posts/x?draft=1");
    logged.mockRestore();
  });
});

import { app, regression } from "@kumikijs/examples";
import type { AppShape } from "@kumikijs/runtime";
import { afterEach, describe, expect, it } from "vitest";
import { defined } from "./helpers/defined.ts";
import { clickContaining, mountApp, tick, waitUntil } from "./helpers/dom.ts";
import { type FetchDouble, stubFetch } from "./helpers/http-double.ts";
import { loadApp, loadSource } from "./helpers/load.ts";

const EXAMPLE = regression("decode-refused-value");
const TUPLE = regression("decoder-json-tuple-type");
const TODOMVC = app("02-todomvc");

type Mounted = { root: HTMLElement; live: Record<string, unknown>; dispose: () => void };

async function mountUntil(
  app: AppShape,
  done: (m: Omit<Mounted, "dispose">) => boolean,
): Promise<Mounted> {
  const { root, handle } = mountApp(app);
  const live = defined(app.live, "the app's live map") as Record<string, unknown>;
  const dispose = (): void => {
    handle.dispose();
    root.remove();
  };
  try {
    await waitUntil(() => done({ root, live }), { timeoutMs: 3000 });
  } catch (e) {
    dispose();
    throw e;
  }
  return { root, live, dispose };
}

const loadIs =
  (tag: string) =>
  ({ live }: { live: Record<string, unknown> }): boolean =>
    (live.load as { _tag?: string } | undefined)?._tag === tag;

const UUID = "0b8f2c1e-3d4a-4f5b-8c6d-7e8f9a0b1c2d";
const todo = (id: string, text: string) => ({ id, text, done: false, createdAt: 1 });

describe("a Decoder.Json(T) whose T refuses the stored value", () => {
  it("answers .err, so `decode-refused-value` starts empty and usable", async () => {
    const m = await mountUntil(await loadApp(EXAMPLE), ({ live }) => live.status !== "loading");
    try {
      expect(m.live.status).toBe("started empty");
      clickContaining(m.root, "Add note");
      await tick(20);
      expect(m.root.textContent).toContain("notes: 1");
    } finally {
      m.dispose();
    }
  });

  it("keeps what 02-todomvc stored until the user starts over", async () => {
    // A base-36 id, as an older `fresh()` wrote them, beside one the type takes.
    const stored = JSON.stringify({ k3j9x: todo("k3j9x", "old"), [UUID]: todo(UUID, "kept") });
    localStorage.setItem("todos", stored);
    const m = await mountUntil(await loadApp(TODOMVC), loadIs("Unreadable"));
    try {
      expect(m.root.textContent).toContain("could not be read");
      expect(m.root.querySelector("input")).toBeNull();
      expect(localStorage.getItem("todos")).toBe(stored);
      clickContaining(m.root, "Start with an empty list");
      await waitUntil(() => loadIs("Ready")(m));
      expect(m.root.textContent).toContain("0 items left");
    } finally {
      m.dispose();
    }
  });

  it.each([
    { name: "04-issue-tracker", key: "comments", after: "No issues" },
    { name: "05-project-management", key: "pm.tasks", after: "Create new project" },
  ])("keeps the $key $name stored until the user starts without them", async ({
    name,
    key,
    after,
  }) => {
    const stored = JSON.stringify({ c1: { id: 1 } });
    localStorage.setItem(key, stored);
    const m = await mountUntil(await loadApp(app(name)), ({ root }) =>
      (root.textContent ?? "").includes("could not be read"),
    );
    try {
      expect(m.root.textContent).not.toContain(after);
      expect(localStorage.getItem(key)).toBe(stored);
      clickContaining(m.root, "Start without them");
      await waitUntil(() => (m.root.textContent ?? "").includes(after));
    } finally {
      m.dispose();
    }
  });

  it("still restores 02-todomvc from a value the type accepts", async () => {
    localStorage.setItem("todos", JSON.stringify({ [UUID]: todo(UUID, "kept") }));
    const m = await mountUntil(await loadApp(TODOMVC), loadIs("Ready"));
    try {
      expect(Object.keys(m.live.todos as object)).toEqual([UUID]);
      expect(m.root.textContent).toContain("kept");
    } finally {
      m.dispose();
    }
  });

  it("names the predicate and where it failed in the error's Text", async () => {
    const app = await loadSource(`type NoteId = nominal Text where uuid
type Note = {id: NoteId, text: Text where nonempty}
slot why : Text = ""

effect load cap=storage.read
            in=Unit
            out=Result(Option(List(Note)), Text)
            map-request={key: "notes", decode: Decoder.Json(List(Note))}

reducer boot on=app.start do= emit load()
reducer bad on=load.err($e, _) do= why := $e

tile App = column(text("x"))

app D
    caps = [storage.read]
    routes = {"/" -> App, "/404" -> App}
    init = []
`);
    localStorage.setItem(
      "notes",
      JSON.stringify([
        { id: UUID, text: "a" },
        { id: UUID, text: "" },
      ]),
    );
    const m = await mountUntil(app, ({ live }) => live.why !== "");
    try {
      expect(m.live.why).toBe("decode failed: nonempty at [1].text");
    } finally {
      m.dispose();
    }
  });
});

describe("a Decoder.Json(Tuple(A, B)), which holds each member to its own type", () => {
  const settled = ({ live }: Omit<Mounted, "dispose">): boolean => live.status !== "loading";

  it("refuses the pair `decoder-json-tuple-type` stores, whose note's id is no uuid", async () => {
    const m = await mountUntil(await loadApp(TUPLE), settled);
    try {
      expect(m.live.status).toBe("refused");
      expect(m.live.pinned).toEqual({ _tag: "None" });
    } finally {
      m.dispose();
    }
  });

  it("restores the pair `decoder-json-tuple-type` stores on a pin, whose note's id is a uuid", async () => {
    const m = await mountUntil(await loadApp(TUPLE), settled);
    try {
      clickContaining(m.root, "Pin a note");
      await waitUntil(() => m.live.status === "restored", { timeoutMs: 3000 });
      expect(m.live.pinned).toEqual({ _tag: "Some", _0: [{ id: UUID, text: "new note" }, 1] });
    } finally {
      m.dispose();
    }
  });
});

describe("an HTTP Decoder.Json(T) whose T refuses the body", () => {
  let double: FetchDouble | undefined;

  afterEach(() => {
    double?.restore();
    double = undefined;
  });

  const PROGRAM = `type UserId = nominal Text where uuid
type User = {id: UserId, name: Text}
slot got : Option(User) = None
slot err : Option(HttpError) = None

effect loadUser cap=http.get
                in=Unit
                out=Result(User, HttpError)
                retry=exponential(3, 20ms, 2.0)
                map-request={url: "/me", decode: Decoder.Json(User)}

reducer go on=ui.click(Go) do= emit loadUser()
reducer ok on=loadUser.ok($u, _) do= got := Some($u)
reducer bad on=loadUser.err($e, _) do= err := Some($e)

tile Go = button(text="Go")
tile App = column(Go)

app H
    caps = [http.get]
    routes = {"/" -> App, "/404" -> App}
    init = []
`;

  async function clickGo(body: string): Promise<Record<string, unknown>> {
    double = stubFetch(() => new Response(body, { status: 200 }));
    const app = await loadSource(PROGRAM);
    const { root, handle } = mountApp(app);
    try {
      clickContaining(root, "Go");
      const live = defined(app.live, "the app's live map") as Record<string, { _tag?: string }>;
      await waitUntil(() => live.got?._tag === "Some" || live.err?._tag === "Some", {
        timeoutMs: 3000,
      });
      // Longer than any backoff, so a retry would be seen.
      await tick(200);
      return live;
    } finally {
      handle.dispose();
      root.remove();
    }
  }

  it("is an HttpError with the response's status and text, sent once", async () => {
    const body = JSON.stringify({ id: "nope", name: "Ann" });
    const live = await clickGo(body);
    expect(double?.calls).toHaveLength(1);
    expect(live.got).toEqual({ _tag: "None" });
    expect(live.err).toEqual({
      _tag: "Some",
      _0: {
        status: 200,
        message: "decode failed: uuid at .id",
        body: { _tag: "Some", _0: body },
        headers: { "content-type": "text/plain;charset=UTF-8" },
      },
    });
  });

  it("is still .ok for a body the type accepts", async () => {
    const live = await clickGo(JSON.stringify({ id: UUID, name: "Ann" }));
    expect(live.got).toEqual({ _tag: "Some", _0: { id: UUID, name: "Ann" } });
  });
});

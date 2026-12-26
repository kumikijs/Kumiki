import { createEpisodeLogger, type Episode } from "@kumikijs/runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { afterQuiet, postInOrder } from "../src/dev/episode-post.ts";

const episode = (id: string): Episode => ({
  id,
  trigger: { kind: "ui.click", ts: 1 },
  steps: [],
  status: "completed",
});

/** Lets every promise callback that is ready run. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A send that records the id of each episode it starts on and holds its answer for the test. */
function heldSend(): {
  send: (body: string) => Promise<void>;
  started: string[];
  answers: { ok: () => void; fail: () => void }[];
} {
  const started: string[] = [];
  const answers: { ok: () => void; fail: () => void }[] = [];
  const send = (body: string) =>
    new Promise<void>((resolve, reject) => {
      started.push((JSON.parse(body) as Episode).id);
      answers.push({ ok: resolve, fail: () => reject(new Error("offline")) });
    });
  return { send, started, answers };
}

describe("postInOrder", () => {
  it("starts each send once the one before it has settled, in the order it was handed them", async () => {
    const { send, started, answers } = heldSend();
    const { post } = postInOrder(send);
    post(episode("ep_a"));
    post(episode("ep_b"));
    await settled();
    expect(started).toEqual(["ep_a"]);

    answers[0]?.ok();
    await settled();
    expect(started).toEqual(["ep_a", "ep_b"]);
  });

  it("still sends the episodes after one whose send failed", async () => {
    const { send, started, answers } = heldSend();
    const { post } = postInOrder(send);
    post(episode("ep_a"));
    post(episode("ep_b"));
    await settled();
    answers[0]?.fail();
    await settled();
    expect(started).toEqual(["ep_a", "ep_b"]);
  });

  it("sends what is still waiting at once when the page goes away, and nothing twice", async () => {
    const { send, started, answers } = heldSend();
    const { post, sendAll } = postInOrder(send);
    post(episode("ep_a"));
    post(episode("ep_b"));
    post(episode("ep_c"));
    sendAll();
    expect(started).toEqual(["ep_a", "ep_b", "ep_c"]);

    for (const answer of answers) answer.ok();
    await settled();
    post(episode("ep_d"));
    expect(started).toEqual(["ep_a", "ep_b", "ep_c", "ep_d"]);
  });
});

describe("afterQuiet", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("hands over a run of typing once the typing rests, and the next write starts another", () => {
    vi.useFakeTimers();
    const handedOver: unknown[] = [];
    const typed = afterQuiet(() => logger.endBindRun(), 500);
    const logger = createEpisodeLogger({
      onCommit: typed,
      onEpisode: (ep) => handedOver.push(ep.steps[0]?.kind === "bind" && ep.steps[0].value),
    });
    const control = document.createElement("input");
    const type = (before: string, after: string) =>
      logger.recordBind({ control, slot: "draft", written: after, before, after });
    type("", "m");
    vi.advanceTimersByTime(400);
    type("m", "mi");
    vi.advanceTimersByTime(400);
    expect(handedOver).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(handedOver).toEqual(["mi"]);

    type("mi", "mil");
    vi.advanceTimersByTime(500);
    expect(handedOver).toEqual(["mi", "mil"]);
  });
});

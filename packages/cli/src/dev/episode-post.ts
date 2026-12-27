import type { Episode } from "@kumikijs/runtime";

export type EpisodePost = {
  /** Send `ep` once every episode handed over before it has been sent. */
  post(ep: Episode): void;
  /** Send every episode still waiting at once: a page that is going away sends nothing later. */
  sendAll(): void;
};

/**
 * Sends each episode it is handed with `send`, one at a time: a send starts once the one before it
 * has settled, so the dev server appends the episodes in the order they were handed over rather
 * than the order their requests happen to arrive in. A failed send is dropped, and the episodes
 * after it are still sent: the log is best-effort in dev, and a failure must not break the page.
 */
export function postInOrder(send: (body: string) => Promise<unknown>): EpisodePost {
  const waiting: string[] = [];
  let sending = false;
  const attempt = (body: string): Promise<unknown> => send(body).catch(() => {});
  async function drain(): Promise<void> {
    if (sending) return;
    sending = true;
    for (let body = waiting.shift(); body !== undefined; body = waiting.shift()) {
      await attempt(body);
    }
    sending = false;
  }
  return {
    post(ep) {
      waiting.push(JSON.stringify(ep));
      void drain();
    },
    sendAll() {
      for (const body of waiting.splice(0)) void attempt(body);
    },
  };
}

/** Runs `run` once `ms` have passed since the last call of the function it answers. */
export function afterQuiet(run: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };
}

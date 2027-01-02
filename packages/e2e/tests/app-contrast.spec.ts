// That each app of the examples can be read, wherever its scenario goes.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { readProgram } from "@kumikijs/compiler/node";
import { type Action, performAction, runOnPage, type Scenario } from "@kumikijs/e2e";
import { appFiles, exampleLabel } from "@kumikijs/examples";
import { expect, type Page, test } from "@playwright/test";

type Reply = { status?: number; json?: unknown; text?: string };

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;

/** Answers the requests of a page with the replies in `file`, those of a list one after the other. */
async function answerFrom(page: Page, file: string): Promise<void> {
  const replies = readJson<Record<string, Reply | Reply[]>>(file);
  const asked = new Map<string, number>();
  for (const [request, reply] of Object.entries(replies)) {
    const [method, path] = request.split(" ");
    await page.route(`**${path}`, (route) => {
      if (route.request().method() !== method) return route.fallback();
      const at = asked.get(request) ?? 0;
      asked.set(request, at + 1);
      const list = [reply].flat();
      const { status = 200, json, text } = list[Math.min(at, list.length - 1)]!;
      return route.fulfill({
        status,
        body: json === undefined ? (text ?? "") : JSON.stringify(json),
      });
    });
  }
}

const unreadable = async (page: Page): Promise<string[]> => {
  const { violations } = await new AxeBuilder({ page }).withRules(["color-contrast"]).analyze();
  return violations.flatMap(({ nodes }) =>
    nodes.map(({ html, any }) => `${html}: ${any.map(({ message }) => message).join()}`),
  );
};

/** Where an app goes whose scenario needs results that no server and no storage gives it here. */
const WAYS: Record<string, Action[]> = {
  "apps/03-blog/app.kumiki": [
    { clickText: "Seven layers, one file" },
    { navigate: "/login" },
    { fill: "#loginEmail", value: "ada@example.com" },
  ],
};

const actsOf = (file: string): Action[] =>
  WAYS[exampleLabel(file)] ??
  readJson<Scenario>(join(dirname(file), "scenario.json")).steps.flatMap(
    ({ do: act, expect: outcome }) => (act && !outcome?.actionErrorIncludes ? [act] : []),
  );

for (const file of appFiles()) {
  test(`every text of ${exampleLabel(file)} reads on what is behind it`, async ({ page }) => {
    const http = join(dirname(file), "app.http.json");
    if (existsSync(http)) await answerFrom(page, http);
    const report = await runOnPage(page, readProgram(file), {
      steps: [{ expect: { noErrors: true } }],
    });
    expect(report.ok, JSON.stringify(report.steps)).toBe(true);
    expect(await unreadable(page), "at first").toEqual([]);
    for (const act of actsOf(file)) {
      await performAction(page, act);
      expect.soft(await unreadable(page), JSON.stringify(act)).toEqual([]);
    }
  });
}

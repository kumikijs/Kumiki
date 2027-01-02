# @kumikijs/e2e

English · [日本語](./README.ja.md)

An **opt-in tier** that verifies Kumiki apps in a real browser (Chromium / Playwright). It catches layers invisible to a headless DOM (happy-dom) — CSS layout, **real focus**, real rendering, and real events.

## Scenarios

A fixture is a `.browser.json`, a [scenario](../../docs/spec/testing/scenarios.md) with these differences:

| What | In a `.browser.json` |
|---|---|
| `effects`, `defaultEffect` | Refused. Requests leave the page as they do in production |
| `expect.errorIncludes`, `expect.boundaryFired` | Refused. Anything thrown or logged as an error fails the step |
| `expect.emits` | Refused. Assert what the page shows, or `state` |
| `submit` | Runs the browser's validation first. A submit it stops fails the step |
| `key`, `hover` | A real key press and a real pointer move. The key goes to the element with the focus |
| The address of the app | `http://kumiki.local/` |

It also has one action and five assertions of its own:

| Key | Meaning |
|---|---|
| `do.setProperty` | Sets a property of the element a selector matches: `{"setProperty": "video", "property": "currentTime", "value": 3}` |
| `expect.focused` | A selector that the element with the focus matches |
| `expect.visible` / `expect.hidden` | A text, or a list of them, that can or cannot be seen |
| `expect.animating` | A selector, or a list of them, of elements with a CSS animation |
| `expect.elementState` | Properties of the elements that selectors match: `{"video": {"paused": true}}` |

`pnpm test:e2e` runs every fixture of `packages/examples`: `features/<name>.browser.json` and `regressions/<name>.browser.json` with the program of the same name, and `apps/<app>/<any>.browser.json` with the app.

## Usage

A one-time browser install is required:

```sh
pnpm --filter @kumikijs/e2e exec playwright install chromium
```

Run, from the repository root:

```sh
node packages/e2e/src/cli.ts <app.kumiki> <scenario.browser.json> [--headed]
```

Example:

```sh
node packages/e2e/src/cli.ts \
  packages/examples/apps/06-expenses/app.kumiki \
  packages/examples/apps/06-expenses/scenario.browser.json
```

## When to use it

This is the heaviest and most faithful way to test an app. Day to day, run `kumiki check`, `kumiki smoke` and `kumiki run` (happy-dom, fast, CI standard), and use this tier for bugs involving focus, layout, or real rendering, or for final confirmation.

Because it's heavy (browser binaries), it's not included in the default `turbo run test`. To use it routinely in CI, add `playwright install chromium` to the workflow.

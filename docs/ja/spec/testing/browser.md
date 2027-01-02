# 8.9 ブラウザでのテスト {#browser}

レイアウトやフォーカスの移動など、ブラウザでしか分からないことは、[Playwright](https://playwright.dev/) などのツールで確かめます。アプリは、そのために次のものを用意します。

| 用意するもの | 使い道 |
|---|---|
| 属性 `data-kumiki-test` | 要素を探す。値は、prop の `test-id` に書いたもの |
| 属性 `data-kumiki-tile` | `button` など、要素の種類で探す |
| `window.__kumikiApp.live` | `slot` と [`route`](../routing/routes.md#route) の値を読む。書き込みには使えない |

```kumiki fragment
slot count : Int = 0

tile AddBtn = button(text="+1", test-id="add")

reducer add on=ui.click(AddBtn) do= count := count + 1
```

Playwright のテストでは、このアプリを次のように操作し、状態を読みます。

```js
await page.locator("[data-kumiki-test=add]").click();
const count = await page.evaluate(() => window.__kumikiApp.live.count);
expect(count).toBe(1);
```

`live` の値の形は、[シナリオの `state`](./scenarios.md#state) と同じです。

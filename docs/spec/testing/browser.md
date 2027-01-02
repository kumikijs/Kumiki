# 8.9 Tests in a Browser {#browser}

Use a tool such as [Playwright](https://playwright.dev/) to check what only a browser can show, such as the layout and the movement of the focus. An app gives these to such a tool.

| Given | Use |
|---|---|
| the attribute `data-kumiki-test` | Finds an element. Its value is that of the prop `test-id` |
| the attribute `data-kumiki-tile` | Finds elements by their kind, such as `button` |
| `window.__kumikiApp.live` | Reads the values of `slot` definitions, and of [`route`](../routing/routes.md#route). Do not write to it |

```kumiki fragment
slot count : Int = 0

tile AddBtn = button(text="+1", test-id="add")

reducer add on=ui.click(AddBtn) do= count := count + 1
```

A Playwright test operates this app and reads its state like this.

```js
await page.locator("[data-kumiki-test=add]").click();
const count = await page.evaluate(() => window.__kumikiApp.live.count);
expect(count).toBe(1);
```

The values of `live` have the form of [`state` in a scenario](./scenarios.md#state).

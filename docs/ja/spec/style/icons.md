# 4.4 アイコン {#icons}

`icon` は、名前で指定したアイコンを表示する[要素](../stdlib/elements.md)です。

```kumiki fragment
tile Saved = row(icon(name="check-circle") {size: "md", color: "primary"}, text("保存しました"))
```

| props | 値 | 意味 |
|---|---|---|
| `name` | `Text` | アイコンの名前。位置引数でなく `name=` で書く |
| `size` | `"sm"` `"md"` `"lg"` `"xl"`、数値、CSS の長さ | 大きさ。順に 16、24、32、48 px。数値は px。省略すると、周りの文字と同じ大きさ |
| `color` | `colors` のトークンか CSS の色 | 色。省略すると、周りの文字と同じ色 |

アイコンは読み上げられません。アイコンだけの `button` には、[`aria-label`](../lifecycle/accessibility.md) を付けます。

## 4.4.1 組み込みのアイコン {#built-in}

| 分類 | 名前 |
|---|---|
| 状態 | `check` `check-circle` `x` `x-circle` `info` `alert-triangle` `alert-circle` `help-circle` `shield-check` `shield-exclamation` |
| 方向 | `chevron-up` `chevron-down` `chevron-left` `chevron-right` `chevrons-left` `chevrons-right` `arrow-up` `arrow-down` `arrow-left` `arrow-right` `arrow-up-right` `arrow-down-left` `caret-up` `caret-down` |
| 操作 | `plus` `minus` `edit` `pencil` `trash` `save` `copy` `clipboard` `search` `filter` `refresh` `settings` `more-horizontal` `more-vertical` `share` `print` |
| 一般 | `home` `user` `users` `bell` `calendar` `clock` `star` `heart` `bookmark` `eye` `eye-off` `menu` `sun` `moon` |
| ファイル | `file` `file-text` `folder` `folder-open` `download` `upload` `external-link` `link` `paperclip` `image` |
| 認証と機器 | `lock` `unlock` `key` `mail` `phone` `camera` `microphone` `wifi` |

組み込みのアイコンは、`name` を文字列リテラルで書いたときだけ使えます。`slot` の値などで名前を決めるときは、使うアイコンをすべて[自分のアイコン](#custom)として書きます。

## 4.4.2 自分のアイコン {#custom}

`theme` の `icons` に、名前と形を書きます。組み込みと同じ名前を書くと、そちらを置き換えます。

```kumiki
theme Brand = {
    icons: {
        logo: "M3 3h18v18H3z",
        up:   "M12 4l8 16H4z",
        down: "M12 20L4 4h16z"
    }
}

slot rising : Bool = true

tile Home = page(icon(name="logo"), icon(name=if rising then "up" else "down"))

app Logo
    caps   = []
    routes = {"/" -> Home}
    init   = []
    theme  = Brand
```

値は、幅と高さが 24 の SVG の `<path>` に書く `d` 属性です。

## 4.4.3 無い名前 {#unknown}

組み込みにも `theme` にも無い名前は、`[名前]` という文字で表示されます。`kumiki check --strict-icons` は、リテラルで書いた無い名前を [E0704](../errors/e07.md#e0704) として報告します。

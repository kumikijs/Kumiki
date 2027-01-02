# 10.5 `kumiki dev` {#dev}

`kumiki dev` は、プログラムを書きながら、ブラウザでアプリを表示するコマンドです。プログラムを保存すると、画面が更新されます。

```sh
kumiki dev app.kumiki
```

アプリのアドレスを出力します。

```
kumiki dev — http://localhost:5173/
```

| オプション | 意味 |
|---|---|
| `--port <n>` | ポート番号。省略すると `5173`。`0` にすると空いている番号を使う |
| `--base <path>` | [ベースパス](./build.md#base) |
| `--episode-log <path>` | [エピソード](./episodes.md)をファイルの末尾に追加する |
| `--strict-a11y` | [アクセシビリティ](../lifecycle/accessibility.md)の問題をエラーにする |

- プログラムのエラーは、行番号と一緒に画面に重ねて表示します。
- プログラムの隣に `vite.config.ts` があれば使います。ただし、`root`、`base`、`server.port` は使いません。

## 10.5.1 ホットリロード {#hot-reload}

プログラムを保存すると、実行中のアプリを[終了](./embedding.md#dispose)し、新しいアプリを始めます。`slot` の値は、次のように引き継ぎます。

| `slot` | 新しいアプリでの値 |
|---|---|
| 修飾子なし | それまでの値 |
| 修飾子なしで、型を変更した | 初期値 |
| 修飾子なしで、値が型の新しい[条件](../language/types.md#refinement)を満たさない | 初期値 |
| [`transient`、`volatile`](../language/slots.md#modifiers) | 初期値 |
| 追加した | 初期値 |

`init` と `app.start` は、もう一度実行します。そこで書いた値は、引き継いだ値より優先します。

プログラムにエラーがある間に開いたページは、そのエラーを表示します。保存してエラーがなくなると、アプリを読み込みます。

## 10.5.2 パネル {#panel}

ページには、2 つのタブを持つパネルが付きます。

| タブ | 内容 |
|---|---|
| Timeline | [エピソード](./episodes.md)とそのステップ |
| Inspector | `slot` の現在の値と、ページに表示している `tile` |

どの `error-boundary` も受け取らなかった[パニック](../lifecycle/errors.md#panic)は、画面に重ねて表示します。ランタイムの[診断](./embedding.md#diagnostics)は、コンソールに出力します。

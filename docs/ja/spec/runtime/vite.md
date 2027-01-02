# 10.6 Vite プラグイン {#vite}

`@kumikijs/vite` を使うと、[Vite](https://vite.dev) でビルドするプロジェクトから `.kumiki` ファイルをインポートできます。

```ts
// vite.config.ts
import { kumiki } from "@kumikijs/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [kumiki()] });
```

プロジェクトのファイルで、アプリを表示します。

```ts
import { mount } from "@kumikijs/runtime";
import App from "./app.kumiki";

mount(App, document.getElementById("root")!);
```

| `.kumiki` ファイルがエクスポートするもの | 値 |
|---|---|
| `default` | 1 つのアプリ。ファイルを読み込むすべての場所で共有する |
| `createApp` | 独立した状態を持つアプリを作る関数 |

- インポートしただけでは何も表示しません。`@kumikijs/runtime` の [`mount`](./embedding.md#mount) か [`defineKumikiElement`](./embedding.md#element) で表示します。
- [フォルダ](../language/program.md#files)に分けたプログラムは、`.kumiki` で終わるフォルダの名前でインポートします。
- プログラムのエラーは、ファイルと行番号と一緒に Vite が表示します。
- `"./app.kumiki?raw"` は、ほかのファイルと同じように、ファイルの中身の文字列になります。
- ビルドしたページには、ランタイムのうちアプリが使う部分だけが入ります。

## 10.6.1 オプション {#options}

`kumiki()` には、次のオプションを渡せます。

| オプション | 型 | 省略時 | 意味 |
|---|---|---|---|
| `types` | `boolean` | `false` | プログラムの隣に[型](#types)のファイルを書き出す |
| `strictA11y` | `boolean` | `false` | [`kumiki check --strict-a11y`](../tools/cli.md#check) と同じ |
| `strictIcons` | `boolean` | `false` | `kumiki check --strict-icons` と同じ |
| `strictSelectorId` | `boolean` | `false` | `kumiki check --strict-selector-id` と同じ |
| `base` | `string` | Vite の `base` | [ベースパス](./build.md#base)。ページのパスがアセットのパスと違うときに指定する |
| `bundle` | `boolean` | `false` | ランタイム全体を各モジュールに入れる。`@kumikijs/runtime` なしで動かすモジュールにだけ使う |
| `slotTypeKeys` | `boolean` | `false` | [`kumiki dev`](./dev.md) が使う |

## 10.6.2 型 {#types}

次の行をプロジェクトに 1 回書くと、`.kumiki` のインポートに TypeScript の型が付きます。

```ts
/// <reference types="@kumikijs/vite/client" />
```

`types: true` にすると、`app.kumiki` の隣に `app.kumiki.gen.ts` を書き出します。

| ファイルにある型 | 内容 |
|---|---|
| `KumikiSlots` | `slot` の値 |
| `KumikiProviders` | [ケイパビリティの実装](../stdlib/capabilities.md#providers)。リクエストと結果の型も含む |

```ts
import App from "./shop.kumiki";
import type { KumikiProviders } from "./shop.kumiki.gen";

const providers: KumikiProviders = {
  "payments.charge": async ({ amount }) => {
    const answer = await fetch("/charge", { method: "POST", body: String(amount) });
    return { kind: "ok", value: { id: await answer.text() } };
  },
};
```

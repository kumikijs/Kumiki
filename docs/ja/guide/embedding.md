# アプリを組み込む

Kumiki を別のページの中に表示するには、アプリをモジュールとして import し、表示したい場所にマウントします。

| ページをビルドするもの | import するもの |
|---|---|
| Vite（Vue・Svelte・Astro・React の多くのプロジェクト） | `.kumiki` ファイル |
| [Next.js](#in-next-js) や、ほかのバンドラ | `kumiki build --module` が書き出すモジュール |
| [なし](#on-a-page-no-tool-builds) | `kumiki build --module` が書き出すモジュール |

## Vite がビルドするプロジェクトで使う {#in-a-project-vite-builds}

```sh
npm i @kumikijs/runtime
npm i -D @kumikijs/vite
```

::: code-group

```ts [vite.config.ts]
import { kumiki } from "@kumikijs/vite";
import { defineConfig } from "vite";

export default defineConfig({ plugins: [kumiki()] });
```

:::

```ts
import { mount } from "@kumikijs/runtime";
import { createApp } from "./widgets/counter.kumiki";

const { dispose } = mount(createApp(), document.querySelector<HTMLElement>("#counter")!, { router: "memory" });
```

- `createApp()` は、内部で状態を持つアプリを作ります。
- `router: "memory"` を渡すと、アプリはアドレスバーに触れずに実行します。
- `dispose()` はアプリを止めます。ページが要素を取り除くときに呼びます。

プラグインのオプションと、`.kumiki` の import に型を付ける方法は、[ランタイム §10.8.1](../spec/runtime.md#_10-8-1-vite-plugin-kumikijs-vite) にあります。

## Next.js で使う {#in-next-js}

Next.js は Vite でビルドしないので、プラグインは使えません。代わりに、CLI が書き出すモジュールを import します。

```sh
npm i -D kumiki
```

::: code-group

```json [package.json]
{
  "scripts": {
    "kumiki": "kumiki build widgets/counter.kumiki generated/counter --module",
    "dev": "npm run kumiki && next dev",
    "build": "npm run kumiki && next build"
  }
}
```

:::

アプリのマウントには DOM が要ります。そのため、ページに表示されたあとにクライアントコンポーネントがマウントします。

::: code-group

```tsx [app/counter.tsx]
"use client";

import { useEffect, useRef } from "react";
import { createApp, mount } from "../generated/counter/app.js";

export function Counter() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const { dispose } = mount(createApp(), host.current, { router: "memory" });
    return dispose;
  }, []);
  return <div ref={host} />;
}
```

:::

これで、どのページでも `<Counter />` を描画できます。複数レンダリングしても、それぞれが独立したアプリです。

`next dev` の実行中にアプリを編集したら、`npm run kumiki` でもう一度ビルドし、ページを再読み込みすると反映されます。

ほかのバンドラでも、同じモジュールとコンポーネントが使えます。

## ビルドしないページで使う {#on-a-page-no-tool-builds}

ブラウザは、モジュールをそのまま読み込みます。`--bundle` を付けると 1 つのファイルになります。

```sh
kumiki build widgets/counter.kumiki public/counter --module --bundle
```

```html
<div id="counter"></div>
<script type="module">
  import { createApp, mount } from "/counter/app.js";

  mount(createApp(), document.querySelector("#counter"), { router: "memory" });
</script>
```

## カスタム要素として使う {#as-a-custom-element}

`defineKumikiElement` は、アプリをタグとして登録します。タグの場所にアプリをマウントし、属性を slot に変え、要素とともにアプリを dispose します。詳しくは[ランタイム §10.9.1](../spec/runtime.md#_10-9-1-web-component-embedding-definekumikielement) を参照してください。

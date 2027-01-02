# 公開する

`kumiki build` が書き出すのは静的なファイルです。静的なファイルを返すホスティングサービスなら、どこでも公開できます。Node.js も、自分のサーバも要りません。

```sh
kumiki build app.kumiki dist --minify
```

`dist/` をアップロードして、サービスに次の設定をします。

| 設定 | 理由 |
|---|---|
| ファイルの無いパスには `index.html` を返す | `/todos/7` のような `routes` のパスに、ファイルはありません。ページを直接開いたり再読み込みしたりすると、ブラウザはそのパスをサーバに要求します |
| `index.html` に `Cache-Control: no-cache` | 公開した新しいバージョンが、すぐに表示されます |
| `assets/` に `Cache-Control: max-age=31536000, immutable` | 中のファイルは、内容が変わると名前も変わります。ブラウザは一度読み込んだものを使い続けられます |

パスが `/` だけのアプリには、1 つ目の設定は要りません。

`Content-Security-Policy` を送るサイトでも、ポリシーを緩める必要はありません。アプリに `'unsafe-inline'` は不要です。もとにするポリシーは[仕様書](../spec/runtime/build.md#csp)にあります。

| アプリ | ビルドのオプション |
|---|---|
| `https://name.example/my-app/` のようなパスの下で公開する | `--base /my-app/` |
| 自分で用意した `404.html` を返すサービスで公開する | `--fallback 404.html` |
| 初めて開くときの通信量をできるだけ減らしたい | `--minify` の代わりに `--bundle` |

すべてのオプションは、[`kumiki build`](../spec/runtime/build.md) にあります。

## 主なサービスの設定 {#hosts}

サービスが公開フォルダから読み取る設定ファイルは、プログラムの隣の `public/` に置きます。ビルドが[コピーします](../spec/runtime/build.md#public)。

### Cloudflare {#cloudflare}

Workers では、ファイルの無いパスに何を返すかを `wrangler.jsonc` に書き、`npx wrangler deploy` で公開します。

```json
{
  "name": "my-app",
  "compatibility_date": "2027-01-01",
  "assets": { "directory": "./dist", "not_found_handling": "single-page-application" }
}
```

Pages は、`404.html` が無ければ、何も設定しなくても `index.html` を返します。

どちらも、すべてのファイルをブラウザに毎回確かめさせます。スクリプトを使い続けさせるには、`public/_headers` を書きます。

```text
/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

### Netlify {#netlify}

`public/_redirects` を書きます。上の `public/_headers` も、そのまま使えます。

```text
/* /index.html 200
```

### Vercel {#vercel}

プロジェクトのルートに `vercel.json` を書きます。

```json
{
  "buildCommand": "npx kumiki build app.kumiki dist --minify",
  "outputDirectory": "dist",
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }],
  "headers": [
    {
      "source": "/assets/(.*)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }]
    }
  ]
}
```

### GitHub Pages {#github-pages}

プロジェクトは、リポジトリの名前のパスの下で公開されます。ファイルの無いパスには `404.html` が返ります。

```sh
kumiki build app.kumiki dist --minify --base /my-repo/ --fallback 404.html
```

- `404.html` から始まったアプリも、要求されたパスのページを表示します。ただし、ステータスは 404 のままなので、検索エンジンには載らないことがあります。
- ヘッダーは変えられません。ブラウザは `index.html` を 10 分間使い続けることがあり、その間は前のバージョンが表示されます。

### nginx {#nginx}

```nginx
server {
  root /var/www/my-app;

  location / {
    try_files $uri /index.html;
    add_header Cache-Control "no-cache";
  }

  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
  }
}
```

## 検索エンジンとリンクのプレビュー {#rendered}

`index.html` には、[`app.meta`](../spec/language/app.md#meta) に書いたタイトル・説明・画像が入ります。これらは、どのパスでも同じです。パスごとに変えたいときや、スクリプトが動く前から内容を表示したいときは、[サーバーで描画します](../spec/runtime/ssr.md)。

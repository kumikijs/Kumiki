# 検証する

CLI には、検証のコマンドが 4 つあります。それぞれ見つけるものが違います。

| コマンド | すること | 見つかるもの | 見つからないもの | 近いもの |
|---|---|---|---|---|
| [`kumiki check`](#check) | 実行せずにコードを調べる | 文法、型、参照、権限の誤り。効果のない props などの警告 | 実行したときの動作 | `tsc` + リンターの一部 |
| [`kumiki smoke`](#smoke) | アプリを起動し、操作できる要素をひととおり動かす | 起動や操作で起きる例外、何も表示されない画面 | 結果が正しいかどうか | 自動の起動確認 |
| [`kumiki test`](#test) | プログラムに書いた `test` 定義を実行する | `reducer` や `tile` の結果の誤り | 画面の操作を通した動作 | Vitest などの単体テスト |
| [`kumiki run`](#run) | シナリオのとおりに操作し、状態と表示を確かめる | 期待と違うアプリの動作 | 見た目、ブラウザ固有の動作 | Testing Library の結合テスト |

`check` と `smoke` は、何も書かなくても使えます。`test` と `run` は、期待する結果を書いて使います。`check` と `smoke` が通っても、アプリが期待どおりに動くとは限りません。

`smoke`・`test`・`run` は、ブラウザではなく、Node.js の上の仮想的な DOM で動きます。見た目やフォーカスの動きは[ブラウザで](#browser)確かめます。コードを整形するフォーマッターはありません。

以下の例では、[最初のアプリ](./your-first-app.md)の `counter.kumiki` を使います。

## `check`：コードの誤りを見つける {#check}

```sh
kumiki check counter.kumiki
# → ok
```

`error` があると失敗します。`warning` だけなら `ok (1 warning)` と表示して成功します。

| オプション | 働き |
|---|---|
| `--json` | 診断を JSON で出力する |
| `--strict-a11y` | 名前のないボタンや、`alt` のない画像もエラーにする |

## `smoke`：起動して操作できるか確かめる {#smoke}

```sh
kumiki smoke counter.kumiki
# → ok — mounted, rendered, 2 interaction(s) on 1 of 1 route(s), no runtime errors
```

すべてのルートを開いて、ボタンを押し、入力欄に入力し、フォームを送信し、そのたびに例外が起きていないか、画面が空になっていないかを調べます。パラメータのあるルートには、`--path /notes/1` のようにパスを渡します。アプリが何をするものかは知らないので、`+1` を押して 2 増えても成功します。

通信するアプリでは、応答を書いたファイルをソースの隣に置きます。`app.kumiki` なら `app.http.json` です。実際のサーバーには接続しません。

```json
{
  "GET /notes": { "json": [{ "id": "n1", "title": "First" }] },
  "POST /notes": { "status": 201, "json": { "id": "n2", "title": "Second" } }
}
```

## `test`：定義を 1 つずつ確かめる {#test}

`test` は、プログラムの中に書く定義です。ビルドしたアプリには含まれません。

```kumiki part ./your-first-app.md
test incAddsOne =
    reducer-test inc
        given  = {slots: {count: 1}, event: {type: ui.click, target: IncBtn}}
        expect = {slots: {count: 2}, effects: [save(2)]}
```

```sh
kumiki test counter.kumiki
# → PASS  incAddsOne (1ms)
#
#   1/1 passed
```

`tile` の表示を比べる `tile-test` と、多数の入力で条件を確かめる `property-test` もあります（[テスト](../spec/testing/tests.md)）。

## `run`：アプリの動作を確かめる {#run}

操作と、そのあとに期待する状態や表示を、JSON のシナリオに書きます。

```json
{
  "steps": [
    {
      "do": { "clickText": "+1" },
      "expect": { "state": { "count": 1 }, "domIncludes": "4 to go" }
    },
    {
      "do": { "clickText": "Reset" },
      "expect": { "state": { "count": 0 } }
    }
  ]
}
```

```sh
kumiki run counter.kumiki counter.scenario.json
# → [ok] step 0: clickText "+1"
#   [ok] step 1: clickText "Reset"
#
#   scenario passed
```

期待と違うと、違っていた値が表示されます。

```
[FAIL] step 0: clickText "+1"
    assert: state count: expected 2, got 1
```

`kumiki run` は `app.http.json` を読みません。通信の結果は、シナリオの `effects` に `effect` の名前ごとに書きます。

```json
{
  "steps": [{ "do": { "clickText": "Save" }, "expect": { "domIncludes": "Saved" } }],
  "effects": { "saveNote": [{ "outcome": "ok" }] }
}
```

## ブラウザで確かめる {#browser}

`kumiki dev` で開いて見るか、`kumiki build` で作ったアプリを Playwright などの E2E テストツールで操作します。アプリの状態は、ページの `window.__kumikiApp.live` から読み取れます。

## CI で実行する

4 つのコマンドは、失敗すると 0 以外の終了コードを返します。

```json
{
  "scripts": {
    "verify": "kumiki check counter.kumiki && kumiki smoke counter.kumiki && kumiki test counter.kumiki && kumiki run counter.kumiki counter.scenario.json"
  }
}
```

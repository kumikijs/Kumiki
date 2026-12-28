# AI エージェントと使う

Kumiki はエージェントが書くための言語で、エージェントが書くのに必要なものは CLI に同梱されています。このページでは、手元のエージェントにそれを使わせる方法を説明します。

## エージェントが読むもの

どれもプロジェクトにインストールされた `kumiki` から出てくるので、実際に動くコンパイラを説明します。エージェントが学習時に見たバージョンでも、検索で出てきた何かでもありません。

| コマンド | 出力するもの |
|---|---|
| `kumiki skills` | このバージョンが同梱するスキルの一覧と、それぞれをいつ読むか |
| `kumiki skills get author` | 7 層、構文を写すためのプログラム全体、どの仕様文書が何に答えるか、つまずきやすいイディオム |
| `kumiki skills get debug` | 診断の読み方、`kumiki fix` が直すもの、check は通るのに誤動作するアプリの追い方 |
| `kumiki skills get iterate` | 要件をシナリオにして通るまで回す方法と、headless の実行が HTTP にどう答えるか |
| `kumiki skills get embed` | 別のツールがビルドするページにアプリを組み込む方法：Vite プラグイン、`kumiki build --module`、`mount`、カスタム要素 |
| `kumiki explain E0201` | 1 つの診断：規則、その理由、直し方 |
| `kumiki spec` | 仕様文書の一覧と、そのサイズ、ファイルの場所 |

「これは Kumiki のプロジェクトです。`npx kumiki skills` を実行してください」と伝えるだけで、エージェントは必要なものを手にします。このページの残りは、それをエージェントが自分で見つけるようにするためのものです。

## skill を入れる

skill は短い 1 ページです。Kumiki の手順がいつ当てはまるかと、それを CLI から読むことをエージェントに伝えます。手順そのものは持たないので、`kumiki` を上げても古くなりません。

::: code-group

```sh [エージェント共通]
npx skills add kumikijs/Kumiki
```

```text [Claude Code プラグイン]
/plugin install kumiki --marketplace kumikijs/Kumiki
```

:::

`npx skills` は、プロジェクトで使っているコーディングエージェント向けに skill を入れます。Claude Code の 1 行は Claude Code 2.1.275 以降で使えます。それより前は `/plugin marketplace add kumikijs/Kumiki` に続けて `/plugin install kumiki@kumiki` を実行してください。

## AGENTS.md に書く

指示ファイルは最初のターンからエージェントのコンテキストにありますが、skill はエージェントが当てはまると判断したときに読まれます。エージェントが skill を読まずに `.kumiki` ファイルを触るようなら、見落としようのない場所 — `AGENTS.md`、`CLAUDE.md`、あるいは使っているエージェントが読むファイル — に書いてください。

```md
## Kumiki

This project has Kumiki programs (`.kumiki` files). Before writing or changing one, run
`npx kumiki skills` and read the skill that fits the task. An app is not done until
`npx kumiki smoke` passes, and its scenario with `npx kumiki run` when it has one.
```

## MCP でツールを渡す

`@kumikijs/mcp` は、check・build・smoke・シナリオ実行・定義単位の編集・スキル・診断の項目・仕様を MCP ツールとして提供します。シェルコマンドを実行しないエージェント向けです。

```json
{
  "mcpServers": {
    "kumiki": { "command": "npx", "args": ["-y", "@kumikijs/mcp"] }
  }
}
```

サーバーは自分のバージョンのスキルと仕様から答えます。それをプロジェクトのバージョンに揃えるには、`kumiki` と並べて `@kumikijs/mcp` をプロジェクトにインストールし、代わりに `npx kumiki-mcp` を実行します。ツールの一覧は [README](https://github.com/kumikijs/Kumiki/blob/main/packages/mcp/README.ja.md) にあります。

## エージェントに期待すること

- **CLI をプロジェクトにインストールする。** `npm i -D kumiki` で、プロジェクトのスクリプトと同じバージョンでコンパイルします。CLI には Node 24 以降が必要です。
- **アプリが動くことを示す。** `kumiki check` と `kumiki build` が確かめるのは構文・型・コード生成です。`kumiki smoke` はアプリを mount して操作し、`kumiki run` で実行するシナリオはアプリの挙動を検証します。`check` で止まったエージェントは終わっていません。スキルにもそう書いてありますが、自分の指示にも書いておく価値があります。
- **その証拠をリポジトリに残す。** シナリオ（`app.scenario.json`）と、リクエストを送るアプリでは `smoke` がそれに答えるためのレスポンス（`app.http.json`）を、ソースの隣に置きます。テストと同じようにレビューしてください。次の変更はこれに照らして確かめられます。

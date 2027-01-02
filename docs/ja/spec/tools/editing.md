# 9.2 定義の編集 {#editing}

ここで定義するコマンドは、プログラムを定義 1 つずつの単位で読み書きします。AI エージェントは、ファイル全体を読み書きせずに編集できます。

定義は、レイヤの名前、ピリオド、定義の名前を並べた**修飾名**で指定します。`slot.todos` や `reducer.add` のように書きます。

プログラムにエラーを増やす編集は拒否され、何も書き込まれません（[編集の検査](#validation)）。

## 9.2.1 読む {#read}

| コマンド | 表示するもの |
|---|---|
| `kumiki list app.kumiki` | すべての定義のレイヤ、名前、行 |
| `kumiki list app.kumiki slot` | 1 つのレイヤの定義 |
| `kumiki view app.kumiki reducer.add` | 定義のテキスト |
| `kumiki view app.kumiki reducer.add --with-deps` | 定義と、それが参照する定義 |
| `kumiki view app.kumiki reducer.add --history` | 定義への[編集](./log.md)の一覧 |
| `kumiki view app.kumiki reducer.add --hash` | 定義の意味が変わると変わる 16 桁の値。名前の変更、空白、コメントでは変わらない |
| `kumiki refs app.kumiki slot.todos` | 定義を参照している場所 |

```
$ kumiki list app.kumiki
type     Todo  (1-1)
slot     todos  (3-3)
reducer  add  (5-8)
```

構文エラーのある定義には、[E0000](../errors/program.md#e0000) のエラーが付きます。`view` は、その定義のテキストを表示します。レイヤや名前が読み取れないときは `?` になります。`refs` は、構文エラーのある定義のうち、その名前を含むものも表示します。参照しているかもしれないためです。`motion` と `reducer` では、名前と同じテキストも数えます。

```
$ kumiki list app.kumiki reducer
reducer  add  (5-8)  does not parse (E0000 at 7:11): A slot is assigned with `:=`: `todos := …`
```

## 9.2.2 `add` {#add}

`add` は、ファイルの末尾に定義を追加します。最後の引数には、定義の名前より後ろにあたる本体を書きます。`view` が表示するような定義の全体を書いてもかまいません。

```sh
kumiki add app.kumiki slot count 'Int = 0'
kumiki add app.kumiki slot count 'slot count : Int = 0'
kumiki add app.kumiki tile Greeting 'in=Text = heading($1)'
kumiki add app.kumiki reducer add --body-file add.txt
```

1 行目と 2 行目は、どちらも `slot count : Int = 0` を追加します。3 行目は `tile Greeting in=Text = heading($1)` を追加します。

レイヤーや名前の違う定義を書くと、拒否します。

`<file>` が無いときは、新しいプログラムを作り、そのパスを表示します。作る場所のフォルダは必要です。

```
$ kumiki add app.kumiki slot count 'Int = 0'
added slot.count  (op_01MBA1SZKGRZYZN00B57WC41G0)
  began the program /work/app.kumiki
```

| オプション | 意味 |
|---|---|
| `--body-file <path>` | 本体をファイルから読む。`-` と書くと標準入力から読む。複数行の本体で使う |
| `--file <path>` | 追加先のファイル。[複数のファイルからなるプログラム](../language/program.md#files)では必須。存在しないファイルは作る。新しいプログラムでは、そのフォルダも作る |

## 9.2.3 `replace` {#replace}

`replace` は、定義を書き直します。`add` と同じように、本体か定義の全体を渡します。`--body-file` も使えます。

```sh
kumiki replace app.kumiki slot.count 'Int = 1'
```

`tile` の `in=` などの節や、`type` のパラメータを本体の先頭に書かなければ、元の定義のものが残ります。消すときは、本体を `=` から書き始めます。定義の全体を渡すと、そこに書いたものだけになります。

定義の最後の行の後ろにあるコメントは残ります。ただし、新しいテキストがコメントで終わるときは、そのコメントに置き換わります。同じように、コメントの行から始まるテキストは、定義のすぐ上にあるコメントの行を置き換えます。テキストの先頭と末尾の空行は無視します。

構文エラーのある定義も書き直せます。節やパラメータがあるかもしれないときは、それらを本体の先頭に書きます。無ければ `=` から書き始めます。

## 9.2.4 `edit` {#edit}

`edit` は、定義のテキストの一部を変えます。変更は JSON で書くか、`--patch-file <path>` でファイルから読みます。

```sh
kumiki edit app.kumiki slot.count '{"find": "0", "replace": "10"}'
```

| 形式 | 変更 |
|---|---|
| `{"find": "a", "replace": "b"}` | 定義の最初の `a` を `b` に変える |
| `{"body:2": "replace 'a' -> 'b'"}` | 定義の 2 行目の最初の `a` を `b` に変える |

指定した文字列が見つからないときは、編集を拒否します。

## 9.2.5 `rename` {#rename}

`rename` は、定義の名前と、それを参照しているすべての場所を変えます。

```sh
kumiki rename app.kumiki slot.count total
```

プログラムにある名前の指す定義が変わってしまうときは、拒否します。

## 9.2.6 `remove` {#remove}

`remove` は、定義を削除します。ほかの定義から参照されているときは拒否します。

```
$ kumiki remove app.kumiki slot.todos
Error: Cannot remove slot.todos: 2 references (reducer.add:11, tile.Home:14). Name what refers to it in the same remove, or re-run with --cascade.
```

| コマンド | 削除するもの |
|---|---|
| `kumiki remove app.kumiki slot.count` | 指定した定義 |
| `kumiki remove app.kumiki reducer.add tile.AddBtn` | 指定した複数の定義。互いに参照していてもよい |
| `kumiki remove app.kumiki slot.count --cascade` | 指定した定義と、それを直接または間接に参照するすべての定義 |

## 9.2.7 `patch apply` {#patch}

`patch apply` は、複数の編集を 1 つの編集として行います。`slot` の型と、それに書き込む `reducer` のように、同時に変える必要があるときに使います。1 つでも拒否されると、どれも行いません。最初の編集が `add` なら、[`add` と同じように](#add)新しいプログラムを作れます。

```sh
kumiki patch apply app.kumiki ops.jsonl
```

ファイルには、1 行に 1 つずつ、[編集ログ](./log.md#format)と同じ形式で編集を書きます。

```jsonl
{"op": "replace", "layer": "slot", "name": "done", "body": "Bool = false"}
{"op": "replace", "layer": "reducer", "name": "toggle", "body": "on=ui.click(DoneBtn) do= done := not done"}
```

## 9.2.8 編集の検査 {#validation}

編集を書き込む前に、編集後のプログラムを [`kumiki check`](./cli.md#check) と同じように検査します。

| 状況 | 結果 |
|---|---|
| 編集でエラーが増えない | 書き込む。前からあったエラーは表示する |
| 編集でエラーが増える | 拒否する。終了コードは 1 |
| 編集前から、ほかの定義に構文エラーがある | 書き込む。そのエラーは表示する |
| `rename` や `remove` の対象の名前が、構文エラーのある定義に含まれている | 参照かもしれないため、拒否する。先にその定義を `replace` で直す |
| 編集で構文エラーが直り、その定義を参照するほかの定義のエラーが見つかる | 書き込む。見つかったエラーは表示する |
| プログラムに `app` が無い（[E0003](../errors/program.md#e0003)） | 書き込む。このエラーは数えない |

```
$ kumiki replace app.kumiki slot.todos 'Int = "x"'
Error: replace rejected: Validation failed: it would add 1 error; nothing was written (each at its place in the text it would have written)
  new: E0201 at 4:20 in slot.todos: Expected Int but got Text
```

`rename` を除き、編集はほかの定義のテキストを変えません。定義の外にあるコメントと改行は、元のまま残ります。

[複数のファイルからなるプログラム](../language/program.md#files)では、`<file>` にフォルダを指定します。[中の 1 ファイル](../language/program.md#one-file)を指定すると拒否します。

# 9.3 `kumiki fix` {#fix}

`kumiki fix` は、直し方がプログラムだけから決まるエラーと警告を直すコマンドです。

```
$ kumiki fix app.kumiki
error E0103 undef-ref at 3:29: Reference to undefined name "tods"
  fix: replace "tods" with "todos" at 3:29
```

| コマンド | 動作 |
|---|---|
| `kumiki fix app.kumiki` | 診断と、その直し方を表示する |
| `kumiki fix app.kumiki E0103` | 上と同じ。1 つのコードだけを対象にする |
| `kumiki fix app.kumiki --apply` | 修正を書き込む |
| `kumiki fix app.kumiki --auto-patch add-adds-one` | [失敗したテストが成功するような修正](#auto-patch)を表示する |
| `kumiki fix app.kumiki --auto-patch add-adds-one --apply` | その修正を書き込む |

終了時にプログラムのエラーが無いか、指定したテストが成功していれば、終了コードは 0 です。そうでなければ 1 です。`--apply` を付けなければ、何も書き込みません。

エラーを増やす修正は書き込みません。警告を直すのは、`kumiki fix app.kumiki W0232 --apply` のようにコードを指定したときだけです。

## 9.3.1 直せるコード {#codes}

| コード | 修正 |
|---|---|
| E0102 E0103 E0104 E0105 E0106 E0107 E0116 E0117 E0118 E0209 E0211 E0216 | 定義にある[最も近い名前](#close-name)に変える |
| E0119 | `$route` を `route` に変える |
| E0129 | `button` などの要素の `text=` を、表示される位置に移す。または、表示されないものを取り除く |
| E0218 | `Map` には `.keys`、`Set` には `.to-list` を付ける |
| E0301 | `app` の `caps` にケイパビリティを追加する |
| E0714 | 項目の名前を、最も近いものに変える |
| W0232 | 足りない値ごとに、分岐 `-> ()` を追加する。9 つ以上あるときは直さない |
| W0236 | リクエストに `decode: Decoder.Json(T)` を追加する。応答の型が `Bytes` なら `decode: Decoder.Bytes` を追加する |

コードの意味は、[エラーコード](../errors/diagnostics.md#codes)で定義しています。

### 最も近い名前 {#close-name}

追加、削除、変更した文字が 2 文字以内か、名前の長さの 4 分の 1 以内のとき、近い名前とみなします。同じ近さの名前が 2 つあるときは直さず、両方を表示します。

## 9.3.2 失敗したテストからの修正 {#auto-patch}

`--auto-patch` は、[`test`](../testing/tests.md) を 1 つ実行し、変えるとテストが成功する値をプログラムから探します。

| 失敗のしかた | 修正 |
|---|---|
| 文字列、数、`Bool` の値が違い、実際の値がプログラムの 1 か所にだけ書いてある | その場所を、期待する値に変える |
| `reducer` が書き込む数が違い、その `reducer` が `count := count + 1`、`- 1`、`* 1` の形である | 足す数、引く数、掛ける数を変える |

- テストは書き換えません。書き換えるのは、テストが使う定義だけです。
- 指定したテストが成功し、ほかに成功していたテストもすべて成功するときだけ、修正を書き込みます。
- 修正が見つからないときは、期待した値と実際の値の違いを表示します。

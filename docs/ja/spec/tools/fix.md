# 9.3 `kumiki fix` {#fix}

`kumiki fix` は、直し方がプログラムだけから決まるエラーと警告を直すコマンドです。

```
$ kumiki fix app.kumiki
error E0103 undef-ref at 3:29: Reference to undefined name "tods"
  fix: replace "tods" with "todos" at 3:29 in reducer.add
```

| コマンド | 動作 |
|---|---|
| `kumiki fix app.kumiki` | 診断と、その直し方を表示する |
| `kumiki fix app.kumiki E0103` | 上と同じ。1 つのコードだけを対象にする |
| `kumiki fix app.kumiki --apply` | 修正を書き込む |
| `kumiki fix app.kumiki --auto-patch add-adds-one` | [失敗したテストが成功するような修正](#auto-patch)を表示する |
| `kumiki fix app.kumiki --auto-patch add-adds-one --apply` | その修正を書き込む |

終了時にプログラムのエラーが無いか、指定したテストが成功していれば、終了コードは 0 です。そうでなければ 1 です。`--apply` を付けなければ、何も書き込みません。

エラーを増やす修正は書き込みません。`--apply` を付けないときは、`refused` としてそのエラーと一緒に表示します。

```
error E0103 undef-ref at 3:39: Reference to undefined name "cont"
  refused: replace "cont" with "count" at 3:39 in reducer.reset (it would add 1 error)
    new: error E0201 type-mismatch at 3:39: Expected Int but got Text
```

ほかのエージェントが[予約](./log.md#lock)した定義の修正も `refused` になります。

警告を直すのは、`kumiki fix app.kumiki W0232 --apply` のようにコードを指定したときだけです。

## 9.3.1 直せるコード {#codes}

| コード | 修正 |
|---|---|
| E0102 E0103 E0104 E0105 E0106 E0107 E0108 E0116 E0117 E0118 E0209 E0211 E0216 E0251 E0801 | 定義にある[最も近い名前](#close-name)に変える |
| E0103 E0105 E0108 E0117 E0801 | [ほかの言語での名前](#other-names)を、Kumiki での名前に変える |
| E0302 | ケイパビリティの名前を、最も近いものに変える |
| E0104 | `app` の `init` に書いた `effect` の名前に `()` を付ける |
| E0211 | 要素の `id` を [`Tile#id`](../language/reducers.md#selectors) に変える |
| E0119 | `$route` を `route` に変える |
| E0129 | `button` などの要素の `text=` を、表示される位置に移す。または、表示されないものを取り除く |
| E0218 | `Map` には `.keys`、`Set` には `.to-list` を付ける |
| E0301 | `app` の `caps` にケイパビリティを追加する |
| E0714 | 項目の名前を、最も近いものに変える |
| E0208 E0209 W0219 | 内側の `match` を `( )` か `{ }` で囲み、分岐を外側の `match` のものにする |
| W0232 | 足りない値ごとに、分岐 `-> ()` を追加する。9 つ以上あるときは直さない |
| W0236 | リクエストに `decode: Decoder.Json(T)` を追加する。応答の型が `Bytes` なら `decode: Decoder.Bytes` を追加する |
| W0239 | 本体を `{ }` で囲み、その後に置いた文が本体に入らないようにする |
| W0241 | ヘッダーの名前を小文字にする |

コードの意味は、[エラーコード](../errors/diagnostics.md#codes)で定義しています。

### 最も近い名前 {#close-name}

追加、削除、変更した文字が 2 文字以内か、名前の長さの 4 分の 1 以内のとき、近い名前とみなします。同じ近さの名前が 2 つあるときは直さず、両方を表示します。ただし、文字の順番だけが違う名前があれば、それに直します。

`tile`、型、フィールド、メソッドの名前では、違う文字が 3 分の 1 以内のときか、文字の順番だけが違うときに、近い名前とみなします。大文字と小文字、`-`、`_` だけの違いは数えません。たとえば、`startsWith` は `starts-with` とみなします。

### ほかの言語での名前 {#other-names}

次の名前を書くと、Kumiki での名前がメッセージに示され、修正もその名前に変えます。ここでも、大文字と小文字、`-`、`_` の違いは数えません。

<!-- names:start -->

| 書いた名前 | Kumiki での名前 |
|---|---|
| `.toLowerCase` `.toLower` `.lowercase` `.downcase` | `.lower` |
| `.toUpperCase` `.toUpper` `.uppercase` `.upcase` | `.upper` |
| `.hasPrefix` | `.starts-with` |
| `.hasSuffix` | `.ends-with` |
| `.strip` | `.trim` |
| `.substring` `.substr` | `.slice` |
| `.toString` `.toText` `.str` | `.show` |
| `.toNumber` | `.parse-int` `.parse-float` |
| `.toInt` | `.to-int` `.parse-int` |
| `.toFloat` | `.to-float` `.parse-float` |
| `.encodeURIComponent` | `.url-encode` |
| `.append` `.pushBack` | `.push` |
| `.unshift` `.pushFront` | `.prepend` |
| `.extend` `.concatenate` | `.concat` |
| `.reduce` `.foldl` `.foldLeft` `.inject` | `.fold` |
| `.includes` `.include` `.contains` `.has` `.member` | `.contains` `.has` |
| `.first` | `.head` |
| `.rest` | `.tail` |
| `.distinct` `.uniq` `.dedupe` | `.unique` |
| `.count` `.len` `.length` `.size` | `.length` `.size` |
| `.toArray` `.collect` | `.to-list` |
| `.andThen` `.chain` `.bind` | `.flat-map` |
| `.set` `.put` | `.insert` |
| `.delete` `.del` | `.remove` |
| `.intersection` | `.intersect` |
| `.difference` | `.diff` |
| `.unwrap` `.unwrapOr` `.getOrElse` `.orElse` `.valueOr` `.withDefault` | `.get-or` |
| `.unwrapErr` | `.get-err` |
| `.isPresent` `.isJust` | `.is-some` |
| `.isAbsent` `.isNothing` | `.is-none` |
| `.any` `.some` `.exists` | `.find(…).is-some` |
| `.every` `.all` | `.find(!(…)).is-none` |
| `.take` | `.slice(0, n)` |
| `.drop` `.skip` | `.slice(n)` |
| `String` `Str` | `Text` |
| `Boolean` | `Bool` |
| `Integer` `Long` | `Int` |
| `Double` `Decimal` | `Float` |
| `Number` | `Int` `Float` |
| `Void` | `Unit` |
| `Array` `Vec` `Vector` `Seq` | `List` |
| `Dict` `Dictionary` `HashMap` | `Map` |
| `HashSet` | `Set` |
| `Maybe` `Optional` | `Option` |
| `Either` | `Result` |
| `Date` `DateTime` `Timestamp` `Instant` | `Time` |
| `checkbox` | `check` |
| `div` `container` `view` `wrapper` | `box` |
| `col` `vstack` | `column` |
| `hstack` | `row` |
| `section` `header` `footer` `main` `nav` `aside` `sidebar` `article` | `region` |
| `hr` `separator` | `divider` |
| `p` `span` `paragraph` | `text` |
| `h1` `h2` `h3` `h4` `h5` `h6` `title` | `heading` |
| `a` `anchor` | `link` |
| `img` `picture` | `image` |
| `btn` | `button` |
| `textfield` `textinput` `textbox` | `input` |
| `dropdown` `combobox` | `select` |
| `toggle` | `switch` |
| `range` | `slider` |
| `ul` `ol` | `list` |
| `li` | `list-item` |
| `thead` | `table-head` |
| `tbody` | `table-body` |
| `tr` | `table-row` |
| `td` `th` | `table-cell` |
| `dialog` | `modal` |
| `sheet` | `drawer` |
| `snackbar` | `toast` |
| `accordion` `disclosure` | `details` |
| `loader` `loading` | `spinner` |
| `outlet` `routerOutlet` | `route-outlet` |
| `none` `nothing` `nil` `undefined` | `None` |
| `minLength` `minLen` `lenMin` `lenGe` | `len-gt(N - 1)` |
| `maxLength` `maxLen` `lenMax` `lenLe` | `len-lt(N + 1)` |
| `length` `len` | `len-eq` |
| `notEmpty` `required` | `nonempty` |
| `min` `max` `range` | `between` |
| `pattern` `matches` `match` `regexp` | `regex` |
| `enum` `in` | `one-of` |
| `http.fetch` `http.request` | `http.get` |
| `http.update` | `http.put` `http.patch` |
| `storage.get` `localStorage.get` `localStorage.read` | `storage.read` |
| `storage.set` `storage.save` `localStorage.set` `localStorage.write` | `storage.write` |
| `sessionStorage.get` `sessionStorage.read` | `session.read` |
| `sessionStorage.set` `sessionStorage.write` | `session.write` |
| `indexedDb.read` `idb.read` | `indexed.read` |
| `indexedDb.write` `idb.write` | `indexed.write` |
| `indexedDb.delete` `idb.delete` | `indexed.delete` |
| `nav.navigate` `nav.go` `router.push` | `nav.push` |
| `clipboard.copy` | `clipboard.write` |
| `file.download` `file.write` `fs.write` `download.file` | `file.save` |
| `toast.show` `notification.send` `notification.push` | `notification.show` |
| `console.log` `log.info` | `log.write` |
| `geolocation.read` `geo.get` | `geo.read` |

<!-- names:end -->

右の列に名前が 2 つあるときは、値の型が持つものを使います。式は示すだけで、書き換えません。`.unwrap()` に対する `.get-or` のように、書いたものと違う引数を取るメソッドも同じです。

## 9.3.2 失敗したテストからの修正 {#auto-patch}

`--auto-patch` は、[`test`](../testing/tests.md) を 1 つ実行し、変えるとテストが成功する値をプログラムから探します。

| 失敗のしかた | 修正 |
|---|---|
| 文字列、数、`Bool` の値が違い、実際の値が、テストが使う定義の 1 か所にだけ書いてある | その場所を、期待する値に変える |
| `reducer` が書き込む数が違い、その `reducer` が `count := count + 1`、`- 1`、`* 1` の形である | 足す数、引く数、掛ける数を変える |

- テストは書き換えません。書き換えるのは、テストが使う定義だけです。テストの対象の定義、その定義が参照する定義、の順に探します。
- 修正を採用するのは、指定したテストが成功し、ほかに成功していたテストもすべて成功するときだけです。そうでなければ、次の修正を試します。
- `--apply` を付けないときも同じように修正を試して、書き込むことになる修正を表示します。
- どの修正も採用しなかったときは、試した修正を理由と一緒に表示します。試す修正が無いときは、期待した値と実際の値の違いを表示します。

```
$ kumiki fix app.kumiki --auto-patch adds-two
proposed fix for "adds-two", with which it passes (dry-run):
  replace n := n + 1 with n := n + 2 at 3:39 in reducer.inc
```

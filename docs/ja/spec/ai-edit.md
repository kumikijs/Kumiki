# AI 編集 API・CRDT op・参照整合性

Kumiki のコードは物理ファイルではなく **content-addressable CRDT graph** に格納される。AI エージェントはテキストファイルを編集するのではなく、**構造化された編集オペレーション（op）** を発行する。

これにより：

- ファイル単位のマージ衝突が原理的に発生しない
- 編集の影響範囲が静的に計算できる
- リネームで参照が壊れない（hash 不変）
- 編集失敗時に**自動修復ループ**が回せる

---

## 9.1 全体像

編集は 3 つの地点を巡る:

1. **store** — CRDT graph。定義の集合を保持し、各定義は自身の本体のハッシュで参照される。
2. **projection** — `kumiki view` が store から描き出すテキスト。エージェントが求めた定義だけを含む。
3. **op** — エージェントが書き戻すもの。`kumiki op apply` が store に畳み込む。

つまり AI が読むのは graph のテキスト断面であり、返すのは op であって、テキスト diff ではない。

---

## 9.2 kumiki CLI

### 9.2.1 読み取り系

```bash
kumiki view <selector>              # 定義をテキスト化して出力
kumiki view slot.todos              # 単一定義
kumiki view 'slot.*'                # ワイルドカード
kumiki view --with-deps reducer.add # 関連定義もまとめて出力
kumiki view --hash slot.todos       # content-hash を表示
kumiki view --history slot.todos    # この定義の編集履歴
kumiki view --refs slot.todos       # この定義への参照元一覧
kumiki list <layer>                 # レイヤ内の全定義名
kumiki list                         # 全定義名（layer prefix 付き）
```

定義のテキストは、周りの行がどう並んでいても、その最初のトークンから最後のトークンまでである。2 つの定義が 1 行を共有することもでき、文字列リテラルの中の行は `#` で始まっていてもその文字列の一部である。`kumiki view` はそのテキストを `\n` の改行で出力し、`kumiki list` はそれが始まる行と終わる行を示す。`fn helper(x: Int) -> Int = x + 1   slot c : Int = 2` という行について、`kumiki view fn.helper` は `fn helper(x: Int) -> Int = x + 1` を出力し、`kumiki list` は両方の定義にその 1 行を示す。最後のトークンの後、同じ行にあるコメントは、最初のトークンより前や最後のトークンより後のコメント行と同じく、テキストの外にある。トークンの間にあるコメント行はテキストの一部である。

参照元とは、checker または lowering がその名前をこの定義として読む位置でこの定義を指す定義であり、型メンバ呼び出しの qualifier もそこに含まれる：`ItemId.fresh()`・`ItemId.parse(t)`・`ItemId.show(v)` は型 `ItemId` を指す（[標準ライブラリ §2.4.1](./stdlib.md#_2-4-1-id-生成)・[§2.4.3](./stdlib.md#_2-4-3-型変換)）。lowering がデコードの型として読む `Decoder.Json(T)` の引数も同じで、`Decoder.Json(Map(ItemId, Item))` の `ItemId` と `Item` は参照である。`ItemId.fresh()` で id を生成する reducer は `type.ItemId` の参照元であり、`rename` は他の参照とともに qualifier も書き換える。`Decoder`・`EffectId`・`Duration`・`Bytes` では、引数を与えた `parse` / `show` だけが型メンバ呼び出しであり、それが指すのはプログラムの型ではなく組み込みの型である — `Decoder` と `Duration` は予約され（[E0231](./errors.md#e0231-reserved-type-name)）、`EffectId` と `Bytes` はプリミティブである。名前空間の組み込み呼び出し（`Decoder.Text`・`Duration.ms(5)`・`EffectId.none`）は型を指さず、`Decoder.fresh()` は E0116 である（[E0117](./errors.md#e0117-undef-type)）。

### 9.2.2 書き込み系 {#_9-2-2-write-commands}

```bash
kumiki add <layer> <name> <body>            # 新規定義追加
kumiki add ... --body-file <path>           # body をファイルから読む（'-' で stdin）— 空白を保持
kumiki add ... --file <path>                # 複数ファイルのプログラムで、定義を書くファイル（§9.10）
kumiki replace <layer>.<name> <body>        # 定義差し替え
kumiki replace ... --body-file <path>       # body をファイルから読む（'-' で stdin）— 空白を保持
kumiki edit <layer>.<name> <patch>          # 部分編集（reducer の do= 内など）
kumiki edit ... --patch-file <path>         # patch JSON をファイルから読む（'-' で stdin）
kumiki rename <layer>.<old> <new>           # リネーム（hash 不変）
kumiki remove <layer>.<name>...             # 削除。複数なら 1 つの op（ほかの定義からの参照があれば失敗）
kumiki patch apply <ops-file>               # 複数の op を 1 つの書き込みとして適用（1 行に JSON の op 1 つ）
kumiki patch revert <op-id>                 # 特定 op を取り消し
```

複数行の body（reducer の `do=` ブロック、fn の複数行 RHS 等）は `--body-file` を使うこと — 位置引数の形は空白1つで join されるため、改行やタブ幅は失われる。`--body-file` と位置引数 body を同時指定すると相互排他エラーとして拒否される。

`add` の `<layer>` は `kumiki list` が受け付けるラベルのいずれか（`type`・`slot`・`effect`・`reducer`・`tile`・`fn`・`app`・`theme`・`motion`・`test`）で、それ以外の語に対して `kumiki add` はファイルを読む前に `2` で終了する。`<name>` は識別子 1 つであり、`add` はそれ以外を拒否する。body は定義から `<layer> <name>` とその後の区切りを除いたもので、`slot count : Int = 0` なら `Int = 0`、`tile Greeting = heading("Hi")` なら `heading("Hi")` である。tile の節（`in=`・`error-boundary=`・`scroll-restoration=`・`sub-routes=`）と type のパラメータは名前と `=` の間に置かれるので、それらを持つ body はそれらで始まり `=` も含む。`in=Text = heading($1)` は `tile Greet in=Text = heading($1)` を書き、`(T) = {v: T}` は `type Box(T) = {v: T}` を書く。節やパラメータで始まらない `replace` の body は、定義が持つものを残す。`tile Greeting error-boundary=Oops = …` に対して body `heading("Hello")` は `tile Greeting error-boundary=Oops = heading("Hello")` を書く。変えるには残すものを body に書き、すべて外すには body を `=` から始める。`replace` は `replaced` の行の後に、定義から無くなった節やパラメータごとに 1 行（`  dropped error-boundary`、`  dropped parameter T`）を出力する。検証を通る書き込みで、それらが気づかれずに失われることはない。

`rename` は定義自身の名前と、それへの参照をすべて書き換える。文字列リテラルで定義を指す prop は 2 つあり、その名前も参照である：tile の `motion: "Spin"`（[§4.9.1](./style.md#_4-9-1-the-motion-definition)）と link の `prefetch: "loadTodo"`（[§3.8](./routing.md#_3-8-prefetch)）。そこでは引用符の間の文字列が書き換わり、引用符はそのまま残るので、`kumiki rename motion.Spin Whirl` は `{motion: "Spin"}` を `{motion: "Whirl"}` にする。たまたま同じ綴りの、コメント中の語や他の文字列リテラルには触れない。

名前が読むものを変えてしまう `rename` は拒否され、何も書き込まれない。書き換える参照の位置で新しい名前がすでに別のものを読む場合（tile の位置ではプログラムが定義する tile か builtin tile の呼び出し、どこでもスコープ内の束縛）と、すでに新しい名前で書かれた名前が、名前を変える定義を読むようになる場合である。次のファイルで、

```kumiki
slot total : Int = 2
slot c : Bool = true
tile leaf = text("t")
tile App = column(when(c, total))
```

`kumiki rename slot.total leaf` は `Cannot rename slot.total to leaf: tile.App reads it at 4:27, where leaf would read tile.leaf instead` を出して `1` で終了し、`kumiki rename tile.leaf total` は `Cannot rename tile.leaf to total: tile.App names total at 4:27, where it reads slot.total and would read tile.total instead` を出して `1` で終了する。位置は、名前を変える前の今のファイルでの、その名前の行と列である。

ほかの書き込み op も、テキストを変えない定義については同じ規則に従う：そのどれかの中の名前が別のものを読むようになる `add`・`replace`・`edit`・`patch apply`・`patch revert` は拒否され、何も書き込まれない。呼び出しが読むものには組み込み関数も数え、型の名前が読むものには、プログラムが同じ名前で宣言できる標準の型（[E0231](./errors.md#e0231-reserved-type-name)）も数える。プログラムは `fn random` を宣言でき、`random` の呼び出しは以後その `fn` に届く（[言語 §1.8.5](./language.md#_1-8-5-calling-from-tile-reducer)）。そこで、`reducer.go` が組み込みを呼んでいるファイルでは、`kumiki add fn random '() -> Float = 0.5'` は `add rejected: reducer.go names random at 2:40, where it reads the builtin random and would read fn.random instead` を出して `1` で終了する。どの定義も `random` を呼んでいなければ、同じ `add` は書き込まれる。逆の向きにも同じ規則が働く：`fn random` を宣言しているファイルで、それを `fn dice` と綴り直す `edit` は、`random` の呼び出しを組み込みに委ねることになるので拒否される。書き込みの前か後に何も読まない名前は縛られない。その書き込みがエラーを無くす定義の中の名前も同じである：そのような定義に必要なものを加えることが、その修正だからである。

`replace`・`edit`・`remove`・`rename` は、`kumiki view` が出力するとおりの定義のテキスト（§9.2.1）、すなわち最初のトークンから最後のトークンまでに対して働く。`replace` と `edit` はそのテキストを書き換えるので、同じ行にある別の定義も、最後のトークンの後のコメントもそのまま残る。`edit` は `find` のテキストをそのテキストの中だけで探し、`body:<n>` のキーが指す行もその中で数える。新しいテキストが他の定義を 1 つでも変えてしまう `replace` や `edit` は拒否され、何も書き込まれない：`slot c : Int = 2   fn helper(x: Int) -> Int = x + 1` という行で、本体 `Int = 3 # was 2` は `fn helper` をそのコメントの中に入れてしまうので、`kumiki replace slot.c 'Int = 3 # was 2'` は `replace rejected: writing slot.c would change fn.helper too` を出して `1` で終了する。新しいテキストが持ち込む定義は変更ではなく追加なので、本体が続けて新しい定義を書くことは引き続きできる（§9.8.3）。`remove` は、定義が占める行を他の定義が共有していなければ、その行をコメントも含めて取り除く。共有していれば、定義のテキストと、行を共有する定義との間の空白を取り除く。両側の定義と共有しているときは、前の定義との間の空白である：`fn helper(x: Int) -> Int = x + 1   slot c : Int = 2` という行で、`remove slot.c` は `fn helper(x: Int) -> Int = x + 1` を、`remove fn.helper` は `slot c : Int = 2` を残し、`slot a : Int = 0   slot b : Int = 1   slot c : Int = 2` という行で、`remove slot.b` は `slot a : Int = 0   slot c : Int = 2` を残す。`rename` は定義自身の名前を、キーワードの次のトークンとして、それがどの行にあっても見つける。

書き込み op は、それが残すプログラムを再パース・再型検査して検証され、**その op が増やす `severity: "error"` の診断があれば拒否される**。そのときは何も書き込まれない。前からプログラムにあったエラーは、どの定義の中にあっても op を拒否する理由にはならないので、エラーが 2 つあるプログラムは定義を 1 つずつ直せる。残ったエラーは op の答えに並ぶ。前後のエラーは、コードとそれがある定義が同じで、op がそのまま残した行の同じ場所にあるか、そうでなければメッセージが同じなら、テキストがどこへ動いていても同じエラーである。`rename` の後では、古い名前を新しい名前に置き換えて比べる。そのため、候補として挙げる名前のように、メッセージが別の定義から引くものは変わってもよい。定義全体について、その最初の語で報告されるエラーは、メッセージだけで見分ける。したがって、ある定義のエラーを無くして同じようなエラーを別の定義に起こす op は拒否される。未定義の名前があるためだけに `check` が報告するものは、その名前のエラーの続きなので、並べては表示しない。

拒否のメッセージには、その op が増やすはずだったエラー、続けて前からあったエラーが、それぞれコード、op が書くはずだったテキストでの行と列、それがある定義とともに並ぶ。`slot b : Int = "y"` が前からプログラムにあるとき：

```text
replace rejected: Validation failed: it would add 1 error; nothing was written (each at its place in the text it would have written)
  new: E0103 at 3:38 in tile.App: Reference to undefined name "nope"
  already there: E0201 at 2:16 in slot.b: Expected Int but got Text
```

プログラムは定義を 1 つずつ積み上げて構築されるため、`app` が入るまでは app 不在の状態が続く。したがって **`E0003 missing-app` は書き込み op を拒否させず、op の答えにも並ばない**。完成したアプリケーションかどうかは `kumiki check` が報告するものであり、編集途中のグラフが既に満たしているべき条件ではない。

`patch apply` は複数の op を 1 つにまとめた書き込みで、1 つの op ではできない変更のためにある。slot の型と、それに書き込む reducer は一緒に変えなければならない。ops ファイルは 1 行に op を 1 つ持ち、形は op ログが記録するもの（[§9.3](#_9-3-crdt-op-の形式)）と同じで、`op`・`layer`・`name` とその op に必要なものがあれば足りる。それぞれの op は、前の op が残したプログラムに対して働く。op と op の間のプログラムは構文解析できなければならないが、ほかのエラーはあってよい：**検証は最後の op の後に一度だけ**、上の規則で、最初の op の前のプログラムと比べて行われる。すべてが書き込まれてそれぞれ自分の `op-id` でログに残るか、1 つも書き込まれないかのどちらかである。次のバンドルは、どちらの op も単独では拒否されるプログラムに適用できる：

```jsonl
{"op": "replace", "layer": "slot", "name": "n", "body": "Bool = false"}
{"op": "replace", "layer": "reducer", "name": "inc", "body": "on=ui.click(B) do= n := not n"}
```

拒否されたバンドルは、原因の op を名指しする。定義が無い、テキストが構文解析できないなどで実行できない op は、その位置で示される：`patch apply rejected: op 2 (replace slot.missing): Definition "slot.missing" not found`。名前が読むものの規則は op ごとに、前の op が残したプログラムに対して、バンドルの前からそこにあった名前について働く。バンドルの op が書いた名前は最後の op が残すものを読み、後の op が書く定義で何を読むかはその op が決める。この拒否も op を名指しし、その op の前での名前の位置を示す：`patch apply rejected: op 2 (add fn.random): reducer.go names random at 2:40, …`。op が残すエラーの後ろには、そのエラーがどの op からあるかと、それとは別の op であれば、エラーのある定義を最後に書いた op が続く：`new: E0201 at 2:37 in reducer.inc: … [op 1 (replace slot.n)]`。

op は、自分が削除する定義への参照を残してもよい。`remove slot.n` は、その slot を読む reducer の `replace` の後だけでなく前にも置ける。バンドルのどの op も書き直さなかった参照は、バンドルが増やすエラーになり、その `remove` が原因の op として示される。

id を複数渡した `patch revert` も、それらの op を 1 つの書き込みとして、同じ規則で取り消す。互いを必要とする op のバンドルはこの方法で取り消す。id を 1 つずつ渡すと、2 つの revert の間のプログラムは、バンドルにすることで書かずに済ませたプログラムそのものになるからである。最後に記録された op から取り消すので、id の順序は問わない。revert はそれぞれ 1 つの op としてログに残り、すべてが書き込まれるか、1 つも書き込まれないかのどちらかである。拒否は、revert を取り消す対象の op で示す：`new: E0201 at 2:37 in reducer.inc: … [revert of op_…]`。

書き込み op は自身が触れる定義を変え、ファイルの残りは改行も含めてそのまま残す。op が書かない行はそれぞれ自分の改行（`\n` または `\r\n`、[§1.2](./language.md#_1-2-字句)）を保つ。例外はファイル末尾の行を削除する場合だけで、そのときはその直前の改行も一緒に消える。op が書く改行 — body の行と行の間、追加する定義の前後 — はすべてそのファイルの改行、すなわちファイル中の最初の改行（改行が 1 つも無ければ `\n`）になる。与えられた body や patch の中の改行も同じく書かれるので、CRLF で保存した body ファイルが LF のファイルに CRLF を持ち込むことはない。したがって CRLF で保存されたファイルに対する `rename` は、リネームした名前とその参照だけを変えて行末は変えず、`add` は CRLF の行を追記する。`patch apply` も同じ verb を通して書き込み、`patch revert` も同じように改行を書く。

`patch revert` が取り消す op はどれも、自身を取り消すのに要るものを op ログに記録する（§9.3.2）。`replace` と `edit` は op の前の定義のテキストを、`remove` は削除するすべての定義のテキストとそれがあった位置を記録する。`patch revert` はそのテキストを、空白やコメントも含めて元の位置に書き戻すので、これらの op のうち最新のものを revert するとファイルはその op の前のとおりに戻る。op が触れた定義を op が作ったかどうかは問わない。`replace` の body や `edit` の patch がコメントや空行で終わるとき、op はそれらを定義の最後のトークンの後に書くが、revert はそれらも取り除く。唯一の例外は他の定義と行を共有していた定義を remove した場合で、それは独立した行に戻る（§9.4.1）。書く改行だけは、上のとおりそのファイルの改行になる。

1 つのファイルへの書き込み op は**直列化**される。`add`・`replace`・`edit`・`rename`・`remove`・`patch apply`・`patch revert`・`lock`・`unlock` は、読み込み → 検証 → 書き込み → ログ追記の間ずっとそのファイルの書き込みロック（兄弟ファイル `<file>.kumiki-write.lock`。§9.8.3 の所有ロック `<file>.kumiki-locks.json` とは別物）を保持する。`patch apply` と `patch revert` は、それを構成する op 全体で 1 度だけ保持する。合成したソースは書き込む*前に*検証され、ファイルはその場で書き換えるのではなく rename した兄弟ファイルで置き換えられるので、他の読み手が書きかけのファイルを見ることはなく、reject された op が何かを上書きすることもない。（置き換えなので、ファイルのパスにあるシンボリックリンクは辿られずに置き換えられ、ファイル自身のパーミッションは保たれない。）その後 op ログへの追記に失敗した場合は、ファイルを元に戻して op を reject する。追記が書いたものをログから切り戻すことにも失敗した場合は、op は reject ではなく失敗となり、メッセージはログの最後の行が op の一部を持っているかもしれないと述べる。それ以外の場合、op ログのすべての op はファイルに反映されており、成功を報告した op はすべて両方にある。`kumiki fix --apply` と `fix --auto-patch --apply` も rename で書き込む。書き込みロックは書き込みの間だけ取り、修復を計画して gate にかける間は取らない：その下でファイルを読み直し、修復を計画したときのソースでなくなっていれば何も書き込まずに exit `1` となり、修復を計画した後にファイルが変わったことを告げる。したがって修復が、その間に入った op を上書きすることはなく、修復を改めて実行することになる。

ロックが保持されていれば書き手はその解放を待つ：既定で 30 秒、`KUMIKI_WRITE_LOCK_WAIT_MS` を与えればそのミリ秒数。待ち時間は書き手ごとなので、複数が並んでいれば最後の書き手は前にいるすべての書き手の分だけ待つ。期限内に解放されなければ op は reject される：exit `1`、何も書き込まず、何もログに残さず、メッセージは保持者の pid とホスト（ワーカースレッドならそのスレッドも）、ロックファイルを名指しする。MCP ツールも同じように待ち、その間サーバーは他のリクエストに応答しない。保持者がいないと分かっているロックは、待たずに引き継がれる：このホスト上の終了済みプロセスを名指ししている場合、書き手自身のスレッドを名指ししている場合（そのスレッドは何も保持していないので、自身の解放が失敗して残ったロックである）、または保持者を名指ししていない（空、JSON でない、pid が正の整数でない、スレッド ID が非負整数でない）うえに 2 秒より古い場合である。まだ動いている書き手がそのようなロックを残すことはない：書き手はロックを同じディレクトリの自分だけの名前 `.kumiki-write-<token>.tmp` で書き終えてからリンクして置くので、ロックは存在した時点から保持者を名指ししている。ハードリンクの無いファイルシステムでは、ロックは空で作られてから書き込まれる。それに 2 秒以上かかった書き手は、他の書き手が奪っているかもしれないので、そのロックを取ったものとは数えない。待ち時間が尽きるまで試し直す。1 つのプロセスのワーカースレッドは pid を共有するため、ロックにはプロセスに加えて書き込み中のスレッドも記録される。実行中のプロセスの別スレッドを名指しするロックは、他の生きている書き手と同様に待たれる。スレッドがまだ動いているかは別のスレッドからは確認できないため、書き込みの途中で終了した（terminate されたなど）ワーカースレッドが残したロックは、そのプロセスが終了するまで待たれる。そのスレッドがファイルを書いていなければ、ロックファイルを削除すること。スレッドを記録していないロックは、そのプロセスのメインスレッドを名指ししているものとして読む。別ホスト上のプロセス（別のコンテナ、共有ドライブ上の Windows と WSL など）を名指しするロックは、そのプロセスがまだ動いているかを確認できないため、決して引き継がれない。動いていなければロックファイルを削除すること。

op ログ `<file>.kumiki-ops.jsonl` は 1 行に 1 つの op を持ち、各行は改行で終わる。書き込み op はどれも、自身の行を追記する前に `parent-ops` を得るためにこれを読み、`view --history` と `patch revert` もこれを読む。後ろに改行がなく、妥当な JSON でもない最後の行（途中で打ち切られた追記の残り）は途切れた最後の行であり、読み飛ばされ、次に記録される op がその位置に書かれる。これを読み飛ばした verb はそのことを、ログとその行を名指しして 1 度だけ述べ、それ以外の出力は読み飛ばすものがないログのときと変わらない。ただし追記に失敗した場合は、メッセージが読み飛ばした行が切り取られたことを述べる（後述）。CLI は stderr に、その verb がそこに出力する他の何よりも先に述べる：`warning: <log>:<line>: skipped the last line, which is not valid JSON and has no newline after it; the next op logged replaces it`。MCP クライアントにはサーバーの stderr が見えないので、`kumiki_history` と編集ツールは、その後ツールが成功しても失敗しても、結果の中で述べる：回答または `{error: {kind, message}}` エンベロープの後に 2 つ目のテキスト項目が続き、`warnings:` と JSON のリスト `[{"kind": "malformed-jsonl", "message": "<log>:<line>: skipped the last line, …"}]` を持つ。その message は CLI の警告から `warning: ` を除いた文言である。書き込み op は自身の行を追記する前にこの行を切り取るので、追記に失敗した場合、ログには完全なエントリだけが残り、メッセージは読み飛ばした行が切り取られたことを述べる。存在しないログは空のログである。読めないログ（そのパスにディレクトリがある、など）は、それを読むすべての verb を、ログを名指しするエラーで失敗させる。それ以外の op でない行（JSON でない、オブジェクトでない、または形の誤ったフィールドを持つ。§9.3.2）は、ログを読むすべての verb を、ログとその行を名指しするエラーで失敗させる：書き込み op は reject されてファイルが元に戻され、`view --history` と `patch revert` は exit `1` となる。

### 9.2.3 検証系

```bash
kumiki check                       # 型・参照・effect 全部
kumiki check --types               # 型のみ
kumiki check --refs                # 参照整合性のみ
kumiki check --effects             # capability・policy 整合性のみ
kumiki check --a11y                # アクセシビリティ規約
```

3 つの絞り込みフラグは「どの種類の誤りか」という 1 本の軸で選ぶ。フラグは残すものを指定するので合成される — `--types --refs` は片方ではなく両方の帯を報告する。構造（`E00xx`）、オプトイン検査とテスト DSL 不変条件（`E07xx`）、ランタイムハザード（`E08xx`）はその軸に乗っていない — どのフラグも選択しないため、**どの絞り込みでも必ず報告される**。フラグが決められるのは「どの種類の誤りを聞きたいか」であって、エントリポイントの無いプログラムを健全に見せることはできない。

### 9.2.4 修正補助

```bash
kumiki fix --auto-patch <error-id>          # エラーを自動修正する CRDT op を提案
kumiki fix --apply                          # 提案をそのまま適用
kumiki fix --interactive                    # 提案を 1 つずつ確認しながら適用
```

### 9.2.5 終了コード

どの verb も終了コードで結果を報告する。出力のうちシェルが読むのはそこだけだからである。`kumiki fix --apply && kumiki build …` はファイルが壊れたままなら止まらなければならないし、`kumiki test app.kumiki 'checkout-*'` は渡された名前がどのテストにも一致しなければ失敗しなければならない。

| code | 意味 |
|---|---|
| `0` | 頼まれたことを実行した |
| `1` | 実行した上で、その操作が失敗した |
| `2` | 引数の形が違う |

`2` は `.kumiki` ファイルを読む前に決まる — 位置引数の不足、未知のオプション、許可された集合の外にある位置引数。したがって `2` が「プログラムを見た結果」を意味することは決してない。`2` が何を報告していようと、プログラムは調べられていない。

verb ごとに、`1` が意味するのは以下である。

| verb | `1` になる条件 |
|---|---|
| `.kumiki` ファイルを取るすべての verb | そのパスにプログラムが無い：何も無いか、名前が `.kumiki` で終わらないディレクトリがある（[§9.10](#_9-10-filesystem-compatibility-layer)）。verb は引数の形が正しいと分かった後、引数が名指すファイル以外のものを読み書きする前にファイルを探す。したがって無いファイルの隣には何も書かれず（`lock` と `unlock` はロックファイルを書かない）、メッセージは作業ディレクトリを基準に解決したパスを名指しする：`File "/abs/app.kumiki" not found`、または `"/abs/src" is a directory, and only one whose name ends in ".kumiki" is a program` |
| `check` | 絞り込みフラグを通り抜けた severity `error` の診断がある。警告は終了コードを変えない（`ok (1 warning)` は `0`） |
| `build` | プログラムがコンパイルできない、または出力を書けない |
| `smoke` | アプリが mount に失敗する、または操作が例外を投げる |
| `run` | シナリオ文書が読めない・シナリオではない、またはステップが失敗する |
| `test` | テストが失敗した、**または** フィルタが指定されていてどのテストにも一致しなかった。フィルタ無しでテストが 0 件なら `0`。`--watch` は中断されるまで終わらないので何も報告しない |
| `fix` | プロセス終了時点でファイルが求められた状態になっていない。すなわちエラーが残っている、または `--auto-patch <test>` で指定したテストが通っていない。dry run は何も修復しないので、その状態に既に無いファイルはすべて `1` になる |
| `view` / `refs` | ファイルが構文解析できない、または完全名がその中で定義されていない。`view --history` が要求するのはファイルだけであり、構文解析できないファイルでも `0` で終了する — 削除された定義にも履歴はあり、まさにそのときに参照されるからである。op ログが、途切れた最後の行以外に op でない行を含む場合も `1` で終了する（§9.2.2） |
| `list` | ファイルについてだけ：そのパスにファイルが無い、または構文解析できない。どの種類の定義も指さないフィルタは許可された集合の外にある位置引数なので `2`。実在するがその下に定義が無い場合は何も出力せず `0` |
| `skills` / `explain` / `spec` | 読むディレクトリが空である（§9.2.6）。存在しないスキル・コード・文書は許された集合の外にある位置引数なので `2` になる |
| `add` / `replace` / `remove` / `rename` / `edit` / `patch` | 書き込みが拒否され、何も書き込まれなかった。構文解析できないファイルへの書き込みは、ファイルにも op ログにも何も書かないうちにすべて拒否されるので、そのファイルは手で直す |
| `lock` / `unlock` | `lock` が求めたパターンと重なるパターンを他のエージェントが保持している、`unlock` が名指したエージェントが解放すべきロックを保持していない、またはロックファイルを `lock` の書く形として読めない（[§9.8.3](#_9-8-3-task-boundaries)） |
| `replay` | ログが読めない、指定した episode がログに無い、再生した episode が panic したか未処理の effect エラーを出した、または episode の入口の reducer がプログラムに無い、あるいはログがそれを名指さないか記録していないため再生されなかった（[§10.5.3](./runtime.md#_10-5-3-replay)） |
| `dev` | サーバを起動できなかった。起動後は中断されるまで動き続けるので何も報告しない |

警告が終了コードを変えることはない。2 つの段階を分けているのはまさにそこで、`error` は「プログラムが誤っている」という主張、`warning` は「怪しい」という主張であり、パイプラインを止めてよいのは前者だけである。

MCP サーバ（[§9.7](#_9-7-mcp-server)）は同じ問いに `isError` で答える。ここで `1` になる失敗は、あちらで `isError: true` になる。フラグが内容を変えることはない — 失敗した check は診断を、失敗したシナリオはトレースを返したままである。答えを 1 つも生み出せなかった失敗（ファイルが無い、名前が何も指さない）だけが、内容を封筒 `{"error": {"kind", "message"}}` に置き換える。ファイルが無いときの `message` は verb が出力するものと同じである。

### 9.2.6 スキル・診断・仕様 {#_9-2-6-skills-diagnostics-and-the-spec}

```bash
kumiki skills                # スキルを一覧する（`kumiki skills list` と同じ）
kumiki skills get author     # プログラムの書き方と、つまずきやすいイディオム
kumiki skills get debug      # 診断の読み方、fix の使い方、誤動作するアプリの追い方
kumiki skills get iterate    # 要件をシナリオにし、通るまで回す方法
kumiki skills get embed      # 別のツールがビルドするページにアプリを組み込む方法
kumiki explain E0201         # エラーカタログの 1 つの診断の項目
kumiki spec                  # 仕様文書を一覧し、ファイルの場所を示す
kumiki spec language         # 仕様文書 1 つ（ファイル名で指定）
kumiki --version             # CLI のバージョン。上の verb が答える内容のバージョンでもある
```

この 3 つの verb は、エージェントがこれから使うツールチェーンから Kumiki を学ぶための手段である。答えは CLI のビルドに同梱されたこの仕様とスキルの写しから出るので、エージェントの記憶ではなく同じバージョンのコンパイラを説明し、インストールされた `kumiki` はリポジトリなしで答える。`KUMIKI_SPEC_DIR` は別の仕様の写しを指す。設定されていても空なら、未設定として扱う。

- **`skills`** — スキルは 1 つの Markdown ファイルで、ファイル名がそのスキルの名前になる。frontmatter はエージェントのスキルと同じ形で、`name` を繰り返し、いつ読むかを述べる `description` を持つ。`kumiki skills` は各スキルを説明付きで一覧し、`kumiki skills get <name>` はファイルをそのまま出力する。
- **`explain`** — コードは大文字小文字を問わず読まれ、[errors.md](./errors.md) のその見出しの項目を指す。範囲は見出しから次の項目または帯の見出しまでなので、項目自身の小見出しも含まれる。
- **`spec`** — 仕様文書はファイル名で、`.md` の有無を問わず指定する。文書を指定しないと一覧を出力する。各文書に KB 単位のサイズとタイトル（最初の見出し）を添え、続けてファイルのあるディレクトリを示す。ほとんどの文書は、読む行ごとにコストを払う読み手が丸ごと出力したい長さを超えている。サイズはどの文書がそうかを示し、ディレクトリは、そうした読み手がファイルを検索したり一部だけを読んだりする場所である。
- **`--version`** — `kumiki --version` または `-V` は、CLI のパッケージのバージョンを 1 行で出力し、exit `0` で終わる。これは 3 つの verb が読む仕様とスキルのバージョンである。

どれにも無い名前は exit `2` となり、メッセージは存在するものを列挙する（`explain` では、そのコードに項目が無いこと、またはコードでないことを述べる）。verb が読むディレクトリが空のとき — スキル、仕様、`explain` では仕様の `errors.md` — は、その名前が無いかのように答えるのではなく、exit `1` で終わり、探したディレクトリを示す。これは `KUMIKI_SPEC_DIR` の打ち間違いや写しを欠いたビルドであって、名前についての問いではないからである。

同じ名前の MCP ツール（§9.7）は同じ写しから答える。`kumiki_skills_get`・`kumiki_explain`・`kumiki_spec_get` は verb が出力するテキストを返し、一覧のツールは verb の見出しを付けずに 1 行に 1 項目を返す。どれにも無い名前や、写しが無いことは、verb のメッセージを持つ `isError` の結果になる。

## 9.3 CRDT op の形式

### 9.3.1 op の種類

| op | 意味 |
|---|---|
| `add` | 新規定義追加 |
| `replace` | 定義本体を差し替え |
| `edit` | 定義の一部編集（field 更新、reducer の do= 内文の追加削除など） |
| `rename` | 名前変更（hash 不変、参照は別 op で更新）|
| `remove` | 定義削除（dependent ops 自動生成） |
| `link` | 参照追加（明示） |
| `unlink` | 参照削除（明示） |

### 9.3.2 wire format

```json
{
  "op": "add",
  "layer": "slot",
  "name": "todos",
  "body": "Map(TodoId, Todo) = {}",
  "author": "agent:claude-1",
  "ts": 1779884546123,
  "op-id": "op_01JC...",
  "parent-ops": ["op_01JB..."],
  "depends-on": ["type:TodoId@h:9ab3...", "type:Todo@h:7cde..."]
}
```

| フィールド | 意味 |
|---|---|
| `op` | op 種別 |
| `layer` | 対象レイヤ |
| `name` | 対象名 |
| `body` | 新本体（add/replace で必須）。形は [§9.2.2](#_9-2-2-write-commands) のとおり。tile と type の body は常に節やパラメータを書き、それらが無ければ `=` から始まる（`= heading("Hi")`）。そのため `patch apply` は、定義がその後どんな節を得ていても、op が書いた定義を書く |
| `prev` | `replace` と `edit` のみ：op の前の定義のテキスト。ファイルにあったとおりの、最初のトークンから最後のトークンまで（`slot   count  : N    = 0` など）。`patch revert` はこれを op が書いたものの位置に書き戻す。すなわち定義と、op の body や patch の終わりにあった、定義の後のコメントや空行である（ファイルがそれらを op が書いたとおりに持っている限り）。したがって手で書いた節のようにどのログの body にも無い節やパラメータも戻り、名前と本体の間にあったもの（名前の後のコメント、改行など）も戻る。`patch revert` が記録する `replace` は、定義の後にあったものも含めて上書きしたすべてのテキストを `prev` に記録するので、その revert を revert するとそれも戻る |
| `author` | 発行エージェント |
| `ts` | 発行時刻（UNIX ms） |
| `op-id` | op の ULID |
| `parent-ops` | この op が依拠する直前 op の id（CRDT 順序保証） |
| `depends-on` | 本体が参照する他定義の hash（参照整合性検証用） |
| `removed` | cascade したか、複数の定義を名指しした `remove` のみ：op が削除したすべての定義。要求された定義が、与えられた順に先頭に並ぶ（[§9.4.1](#_9-4-1-pre-check-at-op-issuance)） |
| `bodies` | `remove` のみ：op が削除したすべての定義を `{layer, name, body, text, after, gap, last}` として記録する。要求された定義が先頭。削除時点の本体、remove が切り取ったとおりのテキスト（定義が占めていた行をコメントも含めて。そのどれかをその時点でまだ他の定義が共有していた場合は、最初のトークンから最後のトークンまで）、ファイル内でその直前にあった定義（`after`。最初の定義には無い）、その定義の終わり（またはファイルの先頭）からこの定義の最初の行までの間にあった行の数（`gap`。その定義が終わる行から始まっていた場合は 0）、そして最後の行が改行の無いままファイルを終えていたときの `last: true`（その行で後に続く別の定義がファイルを終えていた場合も含む。そうでなければ無い）である。`patch revert` はこれを復元する（[§9.4.1](#_9-4-1-pre-check-at-op-issuance)） |
| `with` | `add` のみ：同じ op で追加される他の定義 `{layer, name, body}`。複数を取り除いた `remove` の revert が残りの定義を復元する手段 |
| `file` | `add` のみ、かつ複数ファイルのプログラム（[§9.10](#_9-10-filesystem-compatibility-layer)）のみ：定義を書いたファイル。プログラムのディレクトリからのパスで書く。`with` と `bodies` の各要素も自分の `file` を持つ |
| `reverts` | `patch revert` が記録する op のみ：それが取り消す op の `op-id`。`remove` を取り消す `add` は、同じ名前の別の定義ではなく、その `remove` が取り除いた定義を戻す（[§9.5.3](#_9-5-3-names-at-display-time)）。`patch apply` はこれを引き継がない。記録する op も名指しされた op も、書き込み先のログでは自身の id を持つからである |

`with` と `bodies` は `layer`・`name`・`body` が文字列であるオブジェクトの配列、`removed` は op 自身の定義で始まる修飾名の配列、`prev` は `replace` または `edit` の文字列でなければならない（`prev` を持つのはこの 2 つの op だけである）。`file` は `add` と、`with` や `bodies` の要素が持つ文字列である。op ログでは `reverts` は文字列でなければならない。`text`・`after`・`gap`・`last` のどれかを持つ `bodies` の要素は `text` と `gap` を持ち、`text` と `after` は文字列、`gap` は 0 以上の整数、`last` は真偽値である。これに反する patch ファイルの op は、何も書き込む前に、そのフィールドを名指しして拒否される。これに反する op ログの行は、そのフィールド、ログ、行を名指しするエラーになる（§9.2.2）。

`<layer> <name>` で始まらない `prev` は、以前のバージョンが記録したとおり定義の本体を持っており、`patch revert` はそれを `replace` の body として書き戻す。`prev` 無しで記録された `replace` や `edit` の `patch revert` は、ログがその定義について持つ直近の body を使う。そこにある tile や type の body が節やパラメータを書いていなければ、`replace` と同じく定義が持つものが残る。`<layer> <name>` で始まる、定義全体であるログの body は、その定義を名指しして拒否され、何も書き込まれない。

### 9.3.3 op の収束保証

Kumiki graph は **Add-Wins LWW-Map**（最終書き込み勝ち + 削除より追加優先）。

- 同名 add が複数エージェントから来た場合: `op-id` の辞書順で勝者決定
- add と remove が交差: add 勝ち（dangling reference になるくらいなら残す）
- replace 同士: ts 新しい方が勝つ
- rename と remove: rename 勝ち

これらは数学的に収束保証される。が、**意味的整合性は別途検査が必要**（次節）。

## 9.4 参照整合性の強制

CRDT が構文収束を保証しても、**意味的衝突**は別問題：

- A: `kumiki remove slot.draft`
- B: `kumiki add tile.NewForm input(bind=draft)`

両方が CRDT として収束したあと、`tile.NewForm` から `slot.draft` への参照が dangling になる。

Kumiki はこれを **2 段階で防ぐ**：

### 9.4.1 op 発行時の事前検査 {#_9-4-1-pre-check-at-op-issuance}

```bash
kumiki remove slot.draft
# Error: cannot remove slot.draft (referenced by 3 tiles, 2 reducers)
#   tile.NewForm:1
#   tile.Compose:4
#   tile.SearchBox:1
#   reducer.submitNew:2
#   reducer.clearDraft:1
# Use --cascade to remove all dependents, or --force to leave dangling
```

`--cascade` で依存元も同一 op バンドルに含めて remove する。依存元とは、remove する定義を直接または推移的に参照するすべての定義であり、`app` も含まれうる。remove する定義が参照している定義は、それ自身も依存元でない限り残る。`--force` は dangling 許容（warning 出力）。

複数の名前は 1 つの op として remove され、検査するのはその外からの参照である：

```bash
kumiki remove app.kumiki reducer.go tile.B
# removed reducer.go, tile.B  (op_…)
```

ボタンとそれを処理する reducer は互いを参照するので、どちらも単独では消せず、`--cascade` ではボタンを表示するすべての tile も消える。並べて名指しすれば両方が消える。ほかの定義がそのどれかを参照していれば op は拒否され、その参照を名指しして何も書き込まない。`--cascade` を付けると、名指しした各定義の依存元も消える。同じ名前を 2 度書いても 1 度と数える。

[標準 effect](./stdlib.md#_2-6-標準-effect) の名前で宣言された `effect`（[E0234](./errors.md#e0234-reserved-effect-name)）には依存元が無い。宣言がなくなってもその名前は組み込みのものであり続けるので、それを使う `emit`・`app.init` のエントリ・`on=<name>.ok` / `.err` の reducer は dangling にならない：`kumiki remove effect.navigate` は `--cascade` の有無によらず宣言だけを削除する。残るプログラムは他の編集と同じく検証されるので、組み込みが受け取らない引数を渡す `emit` か `app.init` のエントリがあるとき、または `app.caps` に組み込みの capability が無いとき、remove は拒否される。標準 effect の名前で宣言された 2 つ目の effect の `E0234` のような、プログラムのほかのエラーは残って一覧に並ぶので、そのような宣言が複数あっても 1 つずつ削除できる。

その remove の `kumiki patch revert` は、予約された名前で effect を宣言し直すことになるので拒否される。

cascade の、または複数の名前の `remove` op は、取り除いたすべての定義を `removed` に列挙し（要求された定義が先頭）、それぞれの本体を `bodies` に記録する。その op を `kumiki patch revert` すると、それらすべてを **1 つの** `add` op として復元する：最初に要求された定義がその `layer` / `name` / `body` になり、ほかの定義はその `with` リストになる。本体は remove に記録されたものなので、その時点でファイルにあったものである。rename が依存元を書き換えて新しい本体を記録しなかった場合も同じである。各定義は remove が記録した `text` として、直前にあった定義（`after`。その後の rename が与えた名前で探す）の終わり、またはファイルの先頭から `gap` 行後に書き戻されるので、remove の直後にそれを revert するとファイルは remove の前のとおりに戻る。ただし他の定義と行を共有していた定義は別で、独立した行に戻る。その行を始めていた定義なら共有していた行の前に、そうでなければ後に入る。共有していた行の末尾のコメントは、その行に残った定義とともに残る。remove がその行のすべての定義を取り除くときは、最後に取り除く定義がその時点で行を占めているので、その `text` はコメントも含めた行全体になり、コメントはその定義とともに戻る：`slot step : Int = 2   reducer inc on=ui.click(IncBtn) do= count := count + step  # note` という行で `remove slot.step --cascade` を revert すると、`slot step : Int = 2` が独立した行に、`reducer inc on=ui.click(IncBtn) do= count := count + step  # note` がその次の行に書かれる。直前にあった定義と次の定義の間の行が今はそれより少なければ、次の定義とその上のコメント行のすぐ上に入る。ファイルがその行より前で終わっていれば、そこまでの行は空行として書かれ、定義は `last` を記録していない限り改行で終わる。直前にあった定義がもうファイルに無ければ、それを取り除いた `remove` が記録した、その定義があった位置からさらに `gap` 行後に入る（その位置の定義も無ければ、さらに同じようにたどる）ので、remove を古い順に revert しても新しい順と同じく元の位置に戻る。直前にあった定義が手で消されたか、`text` が存在する前に記録された op で消されたために、それがあった位置をどの `remove` も記録していないときに限り、`add` が書くのと同じくファイルの末尾に入る。`text` が存在する前に記録された `remove` は、各本体を `add` と同じくファイルの末尾に書く。`bodies` が存在する前に記録された `remove` は、remove より前に op ログがその名前について記録した最後の本体にフォールバックする。どれか 1 つでも見つからなければ、revert は何も書き込まずに `1` で終了し、復元できなかった定義を名指しする。`removed` なしで記録された cascade は、何を取り除いたかが不明なので拒否される。revert が部分的な復元を成功として報告することはない。

その `add` を revert すると、それが追加した集合、すなわち名前付きの定義と `with` のすべての要素を、ちょうどそのとおりに取り除く。現在その定義を参照しているものから集合を導き直すことはしないので、もう依存していない要素も取り除かれる。その後に rename された要素は新しい名前で取り除かれる（[§9.5.3](#_9-5-3-names-at-display-time)）。要素がもうファイルにない（その後に remove された）場合、集合の外の定義が要素を参照している場合は、何も書き込む前に拒否される。エラーはそのような参照をそれぞれ `<外の定義> references <要素>` として名指しする。要素が他のエージェントにロックされている場合も、他の op と同じく拒否される（[§9.8.3](#_9-8-3-task-boundaries)）：ファイルはバイト単位で元のままで、op は記録されない。復元する `add` が戻す各定義についても同じである。`removed` を持つ `remove` を `patch apply` した場合も同じく、記録された集合を同じ拒否条件のもとで取り除く。ただし、集合の外からの参照を片付けるのはバンドルである（[§9.2.2](#_9-2-2-write-commands)）。

### 9.4.2 op 適用時の事後検査

複数エージェントの op が同時に着信した場合、**graph store はトランザクション境界で参照検査**を実行：

```
transaction begin
  apply op_A (remove slot.draft)
  apply op_B (add tile.NewForm with ref to draft)
check refs
  -> dangling: tile.NewForm -> slot.draft
resolve:
  policy=strict: rollback both ops, mark as conflict
  policy=heal:   add slot.draft back with default value, log conflict
  policy=warn:   apply both, mark warning, emit notification
transaction commit
```

resolve policy は `kumiki config conflict-policy <strict|heal|warn>` で設定。デフォルト `strict`。

## 9.5 hash 計算と参照解決

### 9.5.1 hash 計算

```
canonical(body) = AST正規化 (識別子は型hash+位置に置換、フィールド名アルファベット順、空白除去)
hash(def) = blake3(canonical(def.body) ⊕ hash(dep1) ⊕ hash(dep2) ⊕ ...)
```

hash にはどの定義の名前も含まれない。定義自身の名前は除かれ、他の定義への参照はその綴りではなく参照先の hash として数えられる。空白とコメントも含まれない。したがって rename は、rename された定義とそれを参照するすべての定義の hash を変えない。空白やコメントの変更も同じである。rename の前に記録された `depends-on` のダイジェストは、rename の後も依存先の `kumiki view --hash` と一致する。本体の意味の変更（`Int = 0` を `Int = 1` にする）は、その定義とそれに依存するすべての定義の hash を変える。ただし下記の既知の例外が 1 つある。`slot a : Int = 0` と `slot b : Int = 0` のように名前だけが異なる 2 つの定義は、同じ hash を持つ。hash は定義の最初のトークンから最後のトークンまでのテキスト（§9.2.1）を読むので、定義が自分だけの行にあっても、他の定義と共有する行にあっても同じである。

2 つの相互再帰する型のように、互いに循環して参照し合う定義は、どれの hash も他より先には計算できないので、まとめて 1 つの単位として hash される。単位の中では、ある要素から別の要素への参照は、参照先の hash ではなく、参照先の要素が述べる内容（その要素自身の単位内の要素への参照は除く）として数えられ、各要素の hash は単位のすべての要素が述べる内容を含む。したがって要素の hash はどの要素から先に辿り着いても同じであり、要素の `depends-on` のダイジェストはその `kumiki view --hash` と一致する。

既知の制限：参照は参照先の定義の hash として数えられ、名前だけが異なる 2 つの定義は同じ hash を持つので、その一方への参照ともう一方への参照は同じに数えられる。`slot a` と `slot b` がどちらも `Int = 0` なら、2 つの slot は別々の状態であるにもかかわらず、`a := b` と `b := a` は同じ hash になる。test の `slots` のキーも参照なので、同じ 2 つの slot に対して、`given` が `{slots: {a: 1, b: 2}, …}` の test と `{slots: {b: 1, a: 2}, …}` の test も同じ hash になる。

### 9.5.2 参照解決

ソーステキストの `users` のような名前参照は graph store 内では `slot:hash:9ab3c1...` として記録される。

- 名前 → hash 解決はコンパイル時 / op 適用時に行う
- 同名でも依存先が変われば別 hash
- リネームは `(rename, name-old, name-new)` op のみ。hash は不変
- tile の位置に書いた名前（`column(leaf)`）は、slot や `fn` が同じ名前を持っていてもその名前の tile を指し、値の位置（`text(leaf)`）では値を指す（[言語 §1.7.1](./language.md#_1-7-1-構文)）ので、`refs`・`rename`・`remove --cascade` はチェッカとビルドがそこで解決する定義に従う
- tile の位置（`when` / `if` / `for` / `match` の腕、コンテナの子、tile の本体、tile-test の `expect`）では、プログラムが定義する tile が持たない名前はその名前の slot か `fn` を指し、チェッカはそこでそれを tile でない値として報告する（[E0128](./errors.md#e0128-value-as-child)）。単独で書いた builtin tile の名前も、slot か `fn` がその名前を持てばそれを指す（`slot divider` の横の `when(c, divider)`）。呼び出しや prop ブロックを付けると（`divider()`）builtin で、何も指さない。その名前のスコープ内の束縛はローカルで、これも何も指さない。よって `refs` はその読みを挙げ、`rename` はそれを書き換える：rename は引き続き拒否されるが、古い名前への E0105 ではなく、新しい名前でのプログラム自身の E0128 による。プログラムが定義する tile が持つ新しい名前は、その読みがその tile を読むようになるのでそれより前に拒否され、読みが呼び出しのときは builtin tile の名前も同じである（`twice()` が `divider()` になる）（§9.2.2）

### 9.5.3 表示時の名前 {#_9-5-3-names-at-display-time}

`kumiki view` で取り出すと hash は人間可読名に戻される（**ラベル**）。

rename が動かすのはラベルであり、定義ではない。remove は定義を終わらせる：その後にその名前で add された定義や、その名前へ rename された定義は、別の定義である。同じ定義を戻すのはその remove の `kumiki patch revert` だけで、それが記録する `add` が `reverts` でそのことを示す（§9.3.2）。したがって remove をまたいで op を逆順に取り消せる。remove を取り消した後は、それより前の op の `patch revert` は、定義が一度も無くならなかったかのように作用し、`view --history` は remove より前の op、remove、復元を列挙する。2 回以上取り消された remove はそのたびに写しを戻すので、その定義は、まだファイルにある写しのうち最後に戻されたものになる。ほかの写しはそのまま残り、定義が終わるのは写しがすべて無くなったときである。`kumiki rename slot.count total` の後は次のようになる：

- `kumiki view --history slot.total` は、定義が `slot.count` だった間の op（定義を add した op まで遡る）、rename、その後の op を順に列挙する。以前に `slot.total` という名前で、remove された定義の op も列挙されたままである。`slot.count` は、その名前の履歴として、その名前で行われた op を引き続き列挙する。以前に `slot.count` という名前で remove された定義の op もそこに含まれるが、`slot.total` はそれらを列挙しない。
- rename より前の op を `kumiki patch revert` すると、その定義の現在の名前に対して作用する。`slot.count` の `replace` を revert すると、以前の本体が `slot.total` に復元される。その後に別の定義が `slot.count` という名前を取っていても同じである。以前の本体は、op ログがそれを記録した時点で定義が持っていた名前で探される。その本体が定義自身を名指す箇所、すなわち自身の名前と、自身への各参照（再帰する型や fn）は、rename が書き換えるのと同じ位置で、定義の現在の名前で書かれる。したがって復元された本体は、以前の名前を今持っている定義ではなく、自身を参照する。
- 後の op が remove した定義に対する op を `kumiki patch revert` すると、何も書き込む前に拒否され、定義を終わらせた op が名指しされる：`patch revert: <op> replaced slot.count, which is no longer in the program: <op> removed slot.count; nothing was written`。その remove が取り消されるまでは、現在その名前を何が持っていても同じであり、その後にその名前で add された定義やその名前へ rename された定義も含む。`reverts` が存在する前に記録された復元は何を取り消したかを示さないので、そこでは remove された定義は終わったままである。

## 9.6 エラーコードと自動修復

すべてのエラーは構造化されている：

```json
{
  "code": "E0103",
  "kind": "undef-ref",
  "location": "tile.TodoRow.body:2",
  "message": "Reference to undefined slot 'usres'",
  "suggestion": {
    "kind": "did-you-mean",
    "name": "users",
    "similarity": 0.92
  },
  "auto-patch": {
    "op": "edit",
    "layer": "tile",
    "name": "TodoRow",
    "patch": {"body:2": "replace 'usres' -> 'users'"}
  }
}
```

この `edit` op は、`tile.TodoRow` の 2 行目（定義の最初の行から数える）にある最初の `usres` を置き換える。その行に `usres` が無い場合（エラーが報告された後にその行が変わった場合など）、op は失敗した他の書き込みと同じく拒否される（§9.2.5）：終了コードは `1` で、何も書き込まれず、何も記録されず、メッセージはそのテキストと行を名指しする。`{"find": …, "replace": …}` のパッチも、`find` が定義に無いときは同じく拒否される。

### 9.6.1 コードの定義場所

[エラーコード仕様](./errors.md) が、すべてのコードを 1 箇所で規範的に定義する — 何が発生させ、どんなメッセージを持ち、どう直すか。ここでは再掲しない。表が 2 つあったせいで `E0302` は「effect の直接呼び出し」と「未知の capability」の両方を意味するようになった。どちらの文書を開いたかで意味が変わるコードは、errors.md が言うところの永続的な契約ではない。

自動修復に関して見るべきは errors.md の **自動修復のカバレッジ** 表で、コードごとに `kumiki fix` が修復できるか、どの戦略で行うかを示す。下記のループはそれを消費する。

### 9.6.2 自動修復ループ

```bash
# AI agent script
while true; do
    errors=$(kumiki check --json)
    if [ -z "$errors" ]; then break; fi
    for err in $errors; do
        if has_auto_patch "$err"; then
            kumiki patch apply <(echo "$err" | jq .auto-patch)
        else
            # AI に修正を委ねる
            echo "$err" | ai-fix
        fi
    done
done
```

`kumiki fix --auto-patch <code>` で auto-patch があるエラーは構造的に解決される。auto-patch がないエラーだけ AI のコンテキストに乗せて修正させる。

## 9.7 MCP サーバ {#_9-7-mcp-server}

`@kumikijs/mcp` は stdio で動く Model Context Protocol サーバで、AI エージェントから直接 tool 呼び出しできる：

```bash
npx @kumikijs/mcp
```

サーバは特定のファイルに結び付かない。プログラムを扱う tool は呼び出しごとに `.kumiki` ファイルの `path` を受け取り、`path` を省略できる tool は `path` かプログラムのテキスト `source` のどちらかを受け取る。

提供される tools（`?` の付いた引数は省略できる）：

<!-- tools:start -->

| tool name | 引数 | 戻り値 |
|---|---|---|
| `kumiki_check` | `source?: string, path?: string, capabilities?: string[], strictA11y?: bool, strictIcons?: bool, strictSelectorId?: bool` | 診断リスト（JSON）。各要素の `severity` は `"error"` か `"warning"` で、省略されない。`kumiki fix` が修正の判断に使うフィールドも、設定されていれば載る（[エラー](./errors.md#エラーの形)） |
| `kumiki_build` | `source?: string, path?: string, includeJs?: bool, capabilities?: string[]` | サイズの要約。`includeJs` なら生成された JS。コンパイルの警告があれば続けて返す |
| `kumiki_smoke` | `source?: string, path?: string, capabilities?: string[]` | `kumiki smoke` の判定（[テスト](./testing.md)）。コンパイルの警告があれば続けて返す |
| `kumiki_run_scenario` | `scenario: object, source?: string, path?: string, capabilities?: string[]` | `kumiki run` のステップごとの trace（[テスト](./testing.md)）。コンパイルの警告があれば続けて返す |
| `kumiki_test` | `path: string, filter?: string, capabilities?: string[]` | ファイルの `test` 定義の合否レポート（JSON）。コンパイルの警告があれば続けて返す |
| `kumiki_fix` | `path: string, apply?: bool, only?: string, capabilities?: string[]` | 診断を 1 行に 1 つ。修復がある診断には、字下げした `fix: …` の行でその修復が続く。`apply` なら書き込んだ内容と残った診断（JSON）。`only` は対象を 1 つのコードに絞る |
| `kumiki_auto_patch` | `path: string, testName: string, apply?: bool, capabilities?: string[]` | 失敗しているそのテストからファイルを修復した結果（JSON）。提案・書き込み・拒否のどれになったかは `status` が示す |
| `kumiki_list` | `path: string, layer?: string` | 定義名リスト |
| `kumiki_view` | `path: string, name: string, withDeps?: bool` | 定義テキスト |
| `kumiki_refs` | `path: string, name: string` | 参照元リスト |
| `kumiki_add` | `path: string, layer: string, name: string, body: string, file?: string` | op-id |
| `kumiki_replace` | `path: string, name: string, body: string` | op-id + 落とされた節と型引数 |
| `kumiki_edit` | `path: string, name: string, patch: object` | op-id |
| `kumiki_rename` | `path: string, name: string, newName: string` | op-id |
| `kumiki_remove` | `path: string, name: string \| string[], cascade?: bool` | op-id + 削除された定義名（[§9.4.1](#_9-4-1-pre-check-at-op-issuance)） |
| `kumiki_patch_apply` | `path: string, ops: object[]` | 1 つの書き込みとして適用した各 op の op-id（[§9.2.2](#_9-2-2-write-commands)） |
| `kumiki_history` | `path: string, name: string` | op 履歴 |
| `kumiki_episode` | `path: string, episodeId: string` | その id の episode（JSON） |
| `kumiki_episode_list` | `path: string, limit?: number` | 直近の episode の要約。新しい順（`limit` を省くと 20 件） |
| `kumiki_episode_tail` | `path: string, n?: number` | 直近の episode の全体。新しい順（`n` を省くと 5 件） |
| `kumiki_skills_list` | — | スキルの一覧。1 行に 1 つ、`name  description` の形（§9.2.6） |
| `kumiki_skills_get` | `name: string` | そのスキルに対して `kumiki skills get` が出力するもの（§9.2.6） |
| `kumiki_explain` | `code: string` | そのコードに対して `kumiki explain` が出力するもの（§9.2.6） |
| `kumiki_spec_list` | — | 仕様文書の一覧。1 行に 1 つ（§9.2.6） |
| `kumiki_spec_get` | `doc: string` | その文書に対して `kumiki spec` が出力するもの（§9.2.6） |
| `kumiki_spec_search` | `query: string` | クエリを含む仕様の行。`doc:line  text` の形 |

<!-- tools:end -->

定義の `name` は修飾名 `<layer>.<name>`（`slot.count`）である。`kumiki_add` は `layer` と並べて修飾なしの名前（`count`）を受け取り、`kumiki_rename` の `newName` も修飾なしである。`kumiki_patch_apply` の op は op ログの op と同じ形で、修飾なしの名前を持つ `{op, layer, name}` に、種類に応じて `body`・`patch`・`newName`・`cascade` を加える。

`capabilities` は、`app.caps` に書けるプロジェクト登録の capability である（[標準 capability](./stdlib.md#_2-5-standard-capabilities)）。省略すると、`path` の位置かその上で最も近い `kumiki.caps.json` が登録するものになり、`source` では空になる。

`kumiki_list`・`kumiki_view`・`kumiki_replace`・`kumiki_edit`・`kumiki_rename`・`kumiki_remove` は、同名の CLI verb と同じく、定義を最初のトークンから最後のトークンまでとして扱う（§9.2.1・§9.2.2）。

呼び出しは並列に行ってよい。どの呼び出しも、サーバがほかに何を実行していても、渡されたプログラムについて報告する。`kumiki_smoke`・`kumiki_run_scenario`・`kumiki_test`・`kumiki_auto_patch` はサーバに 1 つだけあるヘッドレスのページでプログラムを実行するので、実行はそこで順番に行われ、それぞれ storage が空の `/` のページから始まる。`kumiki_auto_patch` は、順番が来た時点のファイルを修復する。

クライアントが取り消した呼び出しは、後ろの呼び出しを待たせない。順番を待っている呼び出しは実行されない。実行中の `kumiki_smoke` と `kumiki_run_scenario` は、`wait` ステップなどで待っているときはすぐに、そうでなければ次に待つところで終わる。実行中の `kumiki_auto_patch` は、それ以降何も書き込まない。

AI からはファイル操作の代わりにこれらを呼ぶ。

## 9.8 エージェント並列開発プロトコル

複数エージェントが同時に編集する際の協調：

### 9.8.1 同時性

- 各エージェントは **ローカル graph store のスナップショット**を持って作業
- 出力は op バンドル
- マスター graph store に op を push → CRDT で収束

### 9.8.2 ロックなし

graph store はロックを取らない。op はいつでも push 可能。ただし：

- 参照整合性で reject される可能性あり
- reject されたエージェントはマスターの最新を pull して再試行

これはエージェント間の調整の話であり、定義を編集前に予約する者はいない。1 つの `.kumiki` ファイルへの書き込みは別の話で、書き込み系 verb はファイルそのものの上で順番を取る（§9.2.2）。そのため並行する op は反映されるか reject されるかのどちらかで、黙って失われることはない。

### 9.8.3 タスク境界 {#_9-8-3-task-boundaries}

複数エージェントが同じ定義を編集することは避けたい。タスク分割の単位を「**定義名のドメイン**」で行う：

```
agent-1: slot.todos*, reducer.todo-*, tile.Todo*
agent-2: slot.user*,  reducer.user-*, tile.User*
agent-3: slot.route,  reducer.route-*
```

これは規約だが、Kumiki コンパイラに **ownership lock**（オプション）を追加できる：

```bash
kumiki lock app.kumiki agent-1 'slot.todos*,reducer.todo-*'
```

同名空間に他エージェントが op を出すと reject される。

パターンは、修飾名に対するグロブをカンマで区切って並べたものである。各グロブの前後の空白は無視され、空のグロブは取り除かれる。パターンは少なくとも 1 つのグロブを名指す：1 つも名指さないパターン（`','` など）は、ファイルを読む前に引数の形が誤っているものとして拒否され、コマンドは exit `2` となる（§9.2.5）。グロブの中で `*` はドットも含め任意の文字の並びを表し、それ以外の文字はその文字自身を表す。`lock` は、グロブのどれかが他のエージェントの保持するパターンと重なる場合、つまりドットをちょうど 1 つ持つ名前（すべての修飾名がこの形をしている）で両方にマッチしうるものがある場合を除いて、グロブをそのエージェントに与える。修飾名では、そのドットはレイヤと名前の間にあるものである。したがって、どの修飾名にもマッチしないグロブが拒否されることもある（`slot.count?` は `slot.*` と重なる）。そのようなグロブは何もロックしないので、失われるものはない。`slot.count` と `slot.*` は重なり、`slot.a*` と `slot.*b` も、どちらも他方を含んではいないが、ともに `slot.ab` にマッチするので重なる。`slot.a*` と `*.inc` は重ならない。両方にマッチするのは `slot.a.inc` のように 2 つ目のドットを持つ名前だけだからである。重なるパターンを与えると、両方にマッチする名前について各エージェントが相手のロックに拒否され、誰もそれを編集できなくなる。重なりがあれば要求全体が拒否される：コマンドは exit `1` となり、ロックファイルは変更されず、メッセージは重なったパターンとそれを保持するエージェントを名指しし、要求のどれも与えられなかったこと、そして保持者が先に `unlock` するか、重ならないグロブを求める必要があることを告げる。比較されるのは他のエージェントのパターンだけである：エージェント自身が保持するパターンと重なることを理由にグロブが拒否されることはない。`unlock` はエージェントが保持するすべてのパターンを解放する。何も保持していないエージェントに対しては exit `1` となり、ロックファイルは作成も書き換えもされず、メッセージはロックを保持しているエージェントを名指しする（1 つも無ければそう告げる）。すべての verb と同じく、`lock` と `unlock` はファイルの無いパスを拒否する（§9.2.5）。パスを打ち間違えたエージェントは、何も守らないロックを与えられるのではなく、そのことを告げられる。

ロックは verb が名指しした定義だけでなく、**op が触れるすべての定義**に対して検査される。何に触れたかは verb からではなくソースから読み取る：op が書き込もうとするソースが検証を通った後、前後の定義を修飾名で突き合わせ、追加された定義・削除された定義・本文が変わった定義をすべて検査する。これには `remove --cascade` が取り除く各依存元、`rename` が作る新しい名前と本文を書き換える各定義、そして `replace`・`add`・`edit` の本文が一緒に持ち込む定義（`slot.count` の `replace` で、本文が `slot todosX : Int = 0` という行まで続けば `slot.todosX` が作られる）が含まれる。そのうち 1 つでもロックされていれば op 全体が書き込み前に reject される：ファイルはバイト単位で変わらず、op は記録されず、exit `1` となり、メッセージは修飾名順で最初にロックされていた定義とその所有者を名指しする。名指しされた定義は、何かを書き込む前にも検査される。`patch apply`・`patch revert`・MCP の編集ツールも同じ mutator を通るので、同じ検査を受ける。修復も、書き込もうとするソースに対して同じ検査を受ける：`fix --apply` と `fix --auto-patch --apply`、および `apply` を指定した MCP ツール `kumiki_fix` と `kumiki_auto_patch` は、他のエージェントがロックしている定義に触れる修復を書き込まない。`fix` は同じメッセージを stderr に出して exit `1` となり、MCP ツールはそれを `reason: "locked"` とその `message` を持つ `blocked` として、`isError` 付きで返す。ロックは regression gate より先に問われるので、両方が拒否する修復は `locked` として拒否され、ロックが拒否する修復は再検査もテストの実行もされない。ロックは書き込みロックの下で、その時点のロックファイルに対してもう一度問われる（§9.2.2）。

ロックはロックファイル `<file>.kumiki-locks.json` に保持され、`lock` と `unlock` はそれを 1 つの形で書く：`{"entries": [{"agent": "agent-1", "patterns": ["slot.todos*", "reducer.todo-*"]}]}`。ロックを保持するエージェントごとに 1 つのエントリがあり、そのエージェントが保持するグロブを持つ。ロックファイルが無ければ、何もロックされていない。UTF-8 のバイト順マークで始まるロックファイルは、それを除いて読む。ロックファイルを読むすべてのコマンド（verb・`patch`・MCP ツールのどれが実行する op も、`fix` と MCP の修復ツールが書く修復も、`lock` と `unlock` も）は、読めないロックファイル、JSON でないロックファイル、この形でないロックファイル（`entries` がリストでない、`agent` のテキストを持たないエントリがある、`patterns` がテキストのリストでない、など）を、読み誤ったロック表のもとで動くのではなく拒否する。exit `1` となり、ソースファイルとロックファイルは元のままで、op は記録されない。MCP ツールはエラーエンベロープ `{"error": {"kind": "lock-file", "message": …}}` で答えるので、クライアントはこれをロック違反と区別できる。メッセージは、作業ディレクトリに対して解決したロックファイルのパスと、何が誤っているかを名指しする：読めなければ読み込みのエラー、JSON でなければパーサのエラー（パーサがどこで止まったかを含む）、それ以外はこの形でない最初の部分であり、フィールドであればそれをファイル内のパスで名指しする。そして、`lock` が書く形にファイルを直すか、ファイルを削除する（すべてのロックが解放される）よう告げる：`Lock file "/abs/app.kumiki.kumiki-locks.json" is unreadable: entries[0].patterns is not a list. …`。`lock` が書かないフィールドは、ファイルにあってもエントリにあっても無視され、`lock` や `unlock` がファイルを書き換えるときにはそのまま残る。`patterns` が空のリストであるエントリは何もロックせず、`unlock` はそれを解放する。1 つのエージェントに 2 つのエントリがあれば両方が読まれ、`unlock` は両方を解放する。

## 9.9 episode と op の関係

実行時の episode log はビルド成果物に対して記録される。op は **ソース graph の編集履歴**。両者は分離されている：

| | op log | episode log |
|---|---|---|
| 対象 | ソース定義の変更 | 実行時の状態変化 |
| 永続化先 | graph store | episode store |
| 用途 | 並列開発・回帰検査 | デバッグ・replay test |
| 単位 | CRDT op | reducer 実行 + effect 結果 |

→ episode log は [ランタイム](./runtime.md)。

## 9.10 ファイルシステムとの互換層 {#_9-10-filesystem-compatibility-layer}

ディスク上のプログラムは、1 つの `.kumiki` ファイルか、プログラムのファイルを収めた、名前が `.kumiki` で終わるディレクトリである（[言語コア §1.1.2](./language.md#_1-1-2-the-files-of-a-program)）。すべての verb と、MCP ツールの `path` は、どちらも受け取る。ディレクトリでは次の点が違う：

- **位置はファイルを含む。** `kumiki list` は `slot     filter  (tasks/filter.kumiki:3-3)` と出力し、`kumiki refs` はファイルのパスとその中の行を出力する。診断は `error E0103 undef-ref at tasks/filter.kumiki:9:14: …` となる。JSON の診断は、ディレクトリからのパスを `file` に持ち、`line` はそのファイルの中での行である。
- **`add` は定義を書くファイルを受け取る。** `kumiki add app.kumiki slot filter 'Text = ""' --file tasks/filter.kumiki` のように指定し、`kumiki_add` では `file` に渡す。値はディレクトリからのパスで、`.kumiki` で終わり、`.` で始まる名前を含まない。定義はそのファイルの末尾に書かれる。まだ無いファイルは、途中のディレクトリも含めて作られる。指定しなければ op は拒否され、メッセージが今あるファイルを並べる。1 ファイルのプログラムにはファイルの選択肢が無いので、`--file` は拒否される。
- **ほかの書き込み op は定義の名前で動く。** `replace`・`edit`・`rename`・`remove`・`fix` は、変更する箇所があるファイルをそれぞれ書き換え、ほかのファイルには触れない。最後の定義が削除されたファイルは、空のまま残る。
- **書き込みはディレクトリに対して行い、その中のファイルに対しては行わない。** プログラムのディレクトリにあるファイルを渡すと、書き込み op・`lock`・`unlock` は拒否され、メッセージがディレクトリの名前を示す。そのファイルを対象にするロックと op ログはディレクトリのものであり、ほかのファイルがそのファイルの定義を名前で参照しているからである。`package.json` のあるディレクトリは、名前にかかわらず、ここではプロジェクトとして扱う。
- **op ログはファイルを記録する。** 記録先は `file` である（§9.3.2）。`remove` を `patch revert` すると、各定義は元のファイルに戻る。そのファイルがもう無ければ、直前にあった定義が今あるファイルに戻り、直前にあった定義も残っていなければ、元のファイルが作り直される。プログラムが 1 ファイルだったときに記録された `remove` はファイルを記録していない。直前にあった定義も残っていなければ、revert は拒否され、何も書き込まれない。`add` が受け取らないパスにファイルを作ることになる revert も、同じように拒否される。ディレクトリへの `patch apply` は、`file` の無い `add` を拒否する。1 ファイルのプログラムへの `patch apply` は、op の `file` を取り除く。
- **プログラムに付随するものはディレクトリの隣に置かれる。** op ログは `app.kumiki.kumiki-ops.jsonl` で、ロックと episode ログも同じように名付けられる。書き込みロックは全ファイルに対して 1 つである。
- **ファイルは 1 つずつ置き換えられる**（§9.2.2）。そのため、複数のファイルを変える op が書き込んでいる間は、ほかの読み手から、あるファイルは新しいテキスト、別のファイルは古いテキストに見えることがある。どれかのファイルを書けなかったときは、先に書いたファイルを元に戻し、op を拒否する。

定義を別のファイルへ移すのはテキストの編集であって、op ではない。名前もハッシュも参照も変わらず、履歴もそのまま続く。

graph store を、定義ごとに 1 ファイルとして**このディレクトリに projection** することもできる：

```
project.kumiki/
├── types/
│   ├── User.kumiki
│   └── TodoId.kumiki
├── slots/
│   └── todos.kumiki
├── effects/
│   └── loadTodo.kumiki
├── reducers/
│   └── add.kumiki
├── tiles/
│   ├── TodoRow.kumiki
│   └── App.kumiki
├── fns/
│   └── matchFilter.kumiki
└── .kumiki/
    ├── store.crdt        ← CRDT graph 本体（バイナリ）
    ├── op-log.jsonl
    └── episode-log.jsonl
```

`kumiki sync` で双方向同期：ファイル編集 → op に変換 → store に適用、または store の変更 → ファイルに反映。

これにより既存の Git ベースの workflow とも共存可能。ただし**真の互換性は graph store 側**にある。

## 9.11 設計上の判断記録

| 判断 | 理由 |
|---|---|
| 編集はファイル diff ではなく構造化 op | 並列マージで意味的に安全 |
| 参照整合性は op 発行時と適用時の 2 段階 | CRDT の意味的衝突を構造で防ぐ |
| 自動修復ループ | AI のデバッグサイクルを構造で短縮 |
| MCP サーバ提供 | AI エージェントから直接使える |
| ownership lock オプション | 並列開発の規約を機械化 |
| ファイル投影との互換 | 既存ツール (Git/エディタ) と共存 |

---

## 9.12 次

- ランタイム実装の詳細 → [ランタイム](./runtime.md)
- 完全例 → [examples/](https://github.com/kumikijs/Kumiki/tree/main/packages/examples)

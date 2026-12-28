# graph store — CRDT graph としてのプログラム

> 状態：**未実装**。仕様の「AI 編集」の章が最初に書いていた設計である。このページの verb・オプション・ファイルは、CLI にも MCP サーバにもランタイムにも存在せず、実装の予定も無い。プログラムは `.kumiki` のテキストであり、現在の編集方法は [AI 編集](../spec/ai-edit.md) が述べる。

## 1. 考え方

プログラムをファイルではなく **content-addressable CRDT graph** に格納する。graph はプログラムの定義を持ち、各定義は自身の本体のハッシュで参照される。テキストは projection である：`kumiki view` がエージェントの求めた定義を描き出し、エージェントは op で答え、`kumiki op apply` がそれを graph に畳み込む。

ファイルに対する利点として見込んでいたもの：

- 同時に作業するエージェントが、ファイルのマージ衝突に出会わない
- 名前がアドレスに含まれないので、定義はリネームしても同じ定義のままである

## 2. store と projection

graph の中では、`users` のような参照は `slot:hash:9ab3c1...` として記録される。名前はラベルであり、テキストを描き出すときに projection が戻す。

projection は 1 つの名前ではなくセレクタを受け取るので、1 回の呼び出しでレイヤ全体を描き出せる：`kumiki view 'slot.*'`。

CLI にある op（`add`・`replace`・`edit`・`rename`・`remove`）のほかに、本体に触れずに参照を変える op が 2 つある：

| op | 意味 |
|---|---|
| `link` | 参照を追加する |
| `unlink` | 参照を削除する |

## 3. 収束

graph は **Add-Wins LWW-Map** である：最後の書き込みが勝ち、追加は削除に優先する。同じ op を見た写しは、届いた順にかかわらず同じ graph を持つ。

| 交差する op | 残るもの |
|---|---|
| 同じ名前の add 同士 | `op-id` の辞書順で先のもの |
| add と remove | add。定義を残すほうが、何も指さない参照を残すよりよい |
| replace 同士 | `ts` が新しいもの |
| rename と remove | rename |

## 4. トランザクション境界での整合性

収束が保証するのは graph の形であり、意味ではない。あるエージェントが `slot.draft` を削除する間に、別のエージェントがそれを読む tile を追加すると、どちらの op も発行した時点では正しく、収束した graph には何も指さない参照が残る。そこで store は、op が出会う場所でもう一度参照を検査する：

```text
transaction begin
  apply op_A (remove slot.draft)
  apply op_B (add tile.NewForm with ref to draft)
check refs
  -> dangling: tile.NewForm -> slot.draft
resolve:
  policy=strict: roll back both ops, mark them as a conflict
  policy=heal:   add slot.draft back with its default value, log the conflict
  policy=warn:   apply both, mark a warning, notify
transaction commit
```

policy はプロジェクトの設定 `kumiki config conflict-policy <strict|heal|warn>` で、既定は `strict` である。何も指さない参照をしばらく残すつもりのエージェントは、op を発行するときに `kumiki remove --force` でそう述べる。

## 5. 同時に作業するエージェント

- 各エージェントは **graph のスナップショット**の上で作業し、op のバンドルを作る
- バンドルをマスターの graph に push する。graph はロックを取らずに収束する
- 参照のために拒否されたエージェントは、マスターを pull して op を作り直す

## 6. ファイルとしての graph

Git とエディタのために、graph を、定義ごとに 1 ファイルのプログラムのディレクトリとして projection する。graph 自身は隠しディレクトリが持つ：

```text
project.kumiki/
├── types/
│   └── TodoId.kumiki
├── slots/
│   └── todos.kumiki
├── reducers/
│   └── add.kumiki
├── tiles/
│   └── App.kumiki
└── .kumiki/
    ├── store.crdt        ← graph 本体（バイナリ）
    ├── op-log.jsonl
    └── episode-log.jsonl
```

`kumiki sync` が両者を同期する：編集されたファイルは graph への op になり、graph の変更はファイルに書かれる。

## 7. ツールが代わりに行うこと

| この設計 | 現在 |
|---|---|
| graph がソースで、テキストはその projection | テキストがソースである（[§9.1](../spec/ai-edit.md#_9-1-全体像)） |
| op はどの順に届いても収束する | 1 つのプログラムへの書き込みは順番に行われる（[§9.2.2](../spec/ai-edit.md#_9-2-2-write-commands)） |
| op が出会う場所での 2 度目の参照検査と、衝突の policy | 検査は 1 度、op を書き込む時点のプログラムに対して行う。もう正しくない op は拒否される（[§9.4](../spec/ai-edit.md#_9-4-参照整合性の強制)） |
| 定義はハッシュで見つかる | ハッシュはテキストから計算され、op は本体が依存した定義のハッシュを記録する（[§9.5](../spec/ai-edit.md#_9-5-hash-計算と参照解決)） |
| graph の写しはマージされる | プログラムの写しは、テキストとして Git がマージする |

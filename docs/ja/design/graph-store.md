# graph store — CRDT graph としてのプログラム

> 状態：**未実装**です。AI 編集の仕様が当初採用していた設計で、このページのコマンド、オプション、ファイルは CLI にも MCP サーバーにもランタイムにもなく、実装の予定もありません。プログラムは `.kumiki` のテキストです。現在の編集方法は [AI 編集](../spec/ai-edit.md)を参照してください。

## 1. 考え方

プログラムをファイルではなく **content-addressable CRDT graph** に格納します。graph はプログラムの定義を持ち、各定義は本体のハッシュで参照されます。テキストは projection です。`kumiki view` がエージェントの求めた定義をテキストとして出力し、エージェントは op を返し、`kumiki op apply` がそれを graph に反映します。

ファイルに対して、次の利点を見込んでいました。

- 同時に作業するエージェントの間で、ファイルのマージ衝突が起きません
- 名前が参照先に含まれないので、リネームしても同じ定義のままです

## 2. store と projection

graph の中では、`users` のような参照は `slot:hash:9ab3c1...` として記録されます。名前はラベルで、テキストを出力するときに projection が戻します。

projection は 1 つの名前ではなくセレクタを受け取ります。`kumiki view 'slot.*'` のように、1 回の呼び出しでレイヤ全体を出力できます。

CLI にある op（`add`、`replace`、`edit`、`rename`、`remove`）に加えて、本体に触れずに参照を変える op が 2 つあります。

| op | 意味 |
|---|---|
| `link` | 参照を追加する |
| `unlink` | 参照を削除する |

## 3. 収束

graph は **Add-Wins LWW-Map** です。最後の書き込みが勝ち、追加は削除に優先します。同じ op を受け取った複製は、届いた順序にかかわらず同じ graph になります。

| 競合する op | 残るもの |
|---|---|
| 同じ名前の add 同士 | `op-id` の辞書順で先のもの |
| add と remove | add（参照先のない参照を残すより、定義を残すほうがよいため） |
| replace 同士 | `ts` が新しいもの |
| rename と remove | rename |

## 4. トランザクション境界での整合性

収束が保証するのは graph の形で、意味ではありません。あるエージェントが `slot.draft` を削除する間に、別のエージェントがそれを読む tile を追加したとします。どちらの op も発行した時点では正しいのに、収束した graph には参照先のない参照が残ります。そこで store は、op が合流するところで参照をもう一度検査します。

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

policy はプロジェクトの設定 `kumiki config conflict-policy <strict|heal|warn>` で、既定は `strict` です。参照先のない参照を一時的に残したいエージェントは、op を発行するときに `kumiki remove --force` を指定します。

## 5. 同時に作業するエージェント

- 各エージェントは **graph のスナップショット**の上で作業し、op のバンドルを作ります
- バンドルをマスターの graph に push します。graph はロックを取らずに収束します
- 参照の検査で拒否されたエージェントは、マスターを pull して op を作り直します

## 6. ファイルとしての graph

Git とエディタのために、graph を 1 定義 1 ファイルのディレクトリとして出力します。graph 自体は隠しディレクトリに置きます。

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

`kumiki sync` が両者を同期します。ファイルを編集すると graph への op になり、graph を変更するとファイルに書き出されます。

## 7. 現在のツールとの違い

| この設計 | 現在 |
|---|---|
| graph がソースで、テキストはその projection | テキストがソース（[§9.1](../spec/ai-edit.md#_9-1-全体像)） |
| op はどの順に届いても収束する | 1 つのプログラムへの書き込みは順番に行われる（[§9.2.2](../spec/ai-edit.md#_9-2-2-write-commands)） |
| op が合流するところで参照を再検査し、衝突は policy に従う | 書き込む時点のプログラムに対して 1 回検査し、正しくなくなった op は拒否する（[§9.4](../spec/ai-edit.md#_9-4-参照整合性の強制)） |
| 定義はハッシュで見つかる | ハッシュはテキストから計算し、op は本体が依存した定義のハッシュを記録する（[§9.5](../spec/ai-edit.md#_9-5-hash-計算と参照解決)） |
| graph の複製同士をマージできる | プログラムの複製は、テキストとして Git でマージする |

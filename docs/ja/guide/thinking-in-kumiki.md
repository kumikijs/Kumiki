# Kumiki の考え方

## 7 レイヤと役割の分離

Kumiki は 7 種類の定義の集合です。ファイル境界やモジュールはなく、各定義は名前で参照し合います。

| layer | 一言で | React で言うと |
|---|---|---|
| `type` | ドメインの形 | TypeScript の型 |
| `slot` | 状態 | `useState` |
| `effect` | 外界との副作用 | `useEffect` + fetch ラッパ |
| `reducer` | イベント → 状態更新 | イベントハンドラ + setState |
| `tile` | UI 部品 | コンポーネント |
| `fn` | 純粋関数 | ただの関数（state を読めない） |
| `app` | root | rootの設定 + ルーター |

## 暗黙を排す

Kumiki には Hooks の呼び出し順序ルールも、依存配列も、Context の暗黙スコープもありません。

- **状態は `slot`** に集約され、`reducer` の `:=` のみで変わります。どこで何が書き換わるかはソースコードから追うことができます。
- **副作用は `effect`** に閉じ、必要な **capability** を `app.caps` で明示します。宣言にない capability を使うとエラーになります。
- **`fn` は純粋関数**で、slot を読めません。そのぶんテストしやすく、AI も推論しやすくなります。

## 1 reducer 1 書き込み（パス形状粒度）

1 つの reducer 内で同じ **パス形状** へ複数回書くとエラーになります。これにより更新が 1 か所に集約され、部分編集が安全になります。

```kumiki snippet
# NG: tasks への二重書き込み
tasks := tasks.remove(id)
tasks := tasks.filter(pred)

# OK: チェーンで 1 回に
tasks := tasks.remove(id).filter(pred)
```

`tasks[id].status` と `tasks[id].updatedAt` は別の形状なので共存できます。

## AI が部分編集しやすい設計

各定義が独立し参照が明示的なので、CLI と MCP は **定義単位** で list / view / add / replace / remove / rename / fix できます。これが「AI が並列に触れる」という狙いの中核です。詳しくは [AI 編集](../spec/ai-edit.md) を参照してください。

---
layout: home

hero:
  name: Kumiki
  text: AI の、AI による、AI のための Web フレームワーク
  tagline: 定義同士が組木のように噛み合うので、AI が並列にアプリを書き、直し、組み替えられます。
  image:
    light: /kumiki-mark-animated.svg
    dark: /kumiki-mark-animated-dark.svg
    alt: Kumiki
  actions:
    - theme: brand
      text: はじめる
      link: /ja/guide/getting-started
    - theme: alt
      text: Kumiki とは？
      link: /ja/guide/what-is-kumiki
    - theme: alt
      text: Playground
      link: /ja/guide/playground

features:
  - title: 7 レイヤ
    details: type / slot / effect / reducer / tile / fn / app。状態・副作用・UI が役割ごとに分かれ、暗黙のルールがありません。
    link: /ja/guide/thinking-in-kumiki#layers
    linkText: 7 レイヤを学ぶ
  - title: AI が部分編集しやすい
    details: 各定義が独立し、参照は明示的です。CLI と MCP サーバーが定義単位の list / view / add / replace / fix を提供します。
    link: /ja/spec/tools/editing
    linkText: AI の編集方法を知る
  - title: 実測された学習しやすさ
    details: 複数の AI で実測しており、仕様書だけで 1,000 行規模のアプリがタスクどおりに動き、シナリオを CLI で実行するとすべてのタスクに合格します。
    link: /ja/guide/benchmarks
    linkText: ベンチマークを見る
  - title: 全ての課題はサンプルで解決する
    details: 機能別の作成例とサンプルアプリを揃えています。質問やバグにはそれらを用いて解決できます。
    link: /ja/guide/playground
    linkText: サンプルを動かす
---

## 同じアプリを 2 通りで

入力バリデーションチェック付きのサインアップフォームを React と Kumiki の両方で書きました。左は Kumiki、右は React の等価実装です。

<div class="home-compare">
<div class="home-compare-col">

**Kumiki** — 34 行 · 288 トークン

```kumiki
type Signup = {
  name:  Text where nonempty,
  email: Email,
  age:   Int where between(13, 120)
}

slot form    : Signup       = {name: "", email: "", age: 18}
slot welcome : Option(Text) = None

reducer submit on=ui.submit(SignupForm) do= welcome := Some(form.name)

tile SignupForm = form(column(
    label(text="Name") {for: "name"},
    input(bind=form.name, id="name"),
    error(field=form.name) {color: "danger"},
    label(text="Email") {for: "email"},
    input(bind=form.email, id="email"),
    error(field=form.email) {color: "danger"},
    label(text="Age") {for: "age"},
    input(bind=form.age, type="number", id="age"),
    error(field=form.age) {color: "danger"},
    button(text="Sign up", type="submit")) {gap: "sm"})

tile App = column(
    SignupForm,
    match welcome with
      | None    -> text("Fill in the form.")
      | Some(n) -> text("Welcome, " + n + "!"))
  {pad: "lg", gap: "md"}

app SignupDemo
    caps   = []
    routes = {"/" -> App}
    init   = []
```

</div>
<div class="home-compare-col">

**React** — 48 行 · 455 トークン

```tsx
import { type FormEvent, useState } from "react";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(name: string, email: string, age: string) {
  const n = Number(age);
  return {
    name: name === "" ? "Required" : null,
    email: EMAIL.test(email) ? null : "Invalid email format",
    age: !/^-?\d+$/.test(age) ? "Must be a whole number"
       : n < 13 || n > 120 ? "Must be between 13 and 120" : null,
  };
}

export function App() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [age, setAge] = useState("18");
  const [welcome, setWelcome] = useState<string | null>(null);
  const errors = validate(name, email, age);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (Object.values(errors).some((m) => m !== null)) return;
    setWelcome(name);
  }

  return (
    <div>
      <form onSubmit={submit}>
        <label htmlFor="name">Name</label>
        <input id="name" value={name}
               onChange={(e) => setName(e.target.value)} />
        {errors.name && <p className="error">{errors.name}</p>}
        <label htmlFor="email">Email</label>
        <input id="email" value={email}
               onChange={(e) => setEmail(e.target.value)} />
        {errors.email && <p className="error">{errors.email}</p>}
        <label htmlFor="age">Age</label>
        <input id="age" type="number" value={age}
               onChange={(e) => setAge(e.target.value)} />
        {errors.age && <p className="error">{errors.age}</p>}
        <button type="submit">Sign up</button>
      </form>
      <p>{welcome === null ? "Fill in the form." : `Welcome, ${welcome}!`}</p>
    </div>
  );
}
```

</div>
</div>

<KumikiDemo example="48-signup-form.kumiki" height="460px" />

書き換えて試したくなったら [Playground](/ja/guide/playground) へどうぞ。

## どのアプリでも効く 3 つの違い

<HomeDifferences lang="ja" />

## TodoMVC 全体の比較

<CompareBars :rows="[
  { label: 'トークン数（cl100k）', kumiki: 1604, react: 2198 },
  { label: 'コードの行数', kumiki: 133, react: 262 },
]" />

計測の方法と、編集したときの比較は[ベンチマーク](/ja/guide/benchmarks)にあります。

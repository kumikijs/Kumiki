---
layout: home

hero:
  name: Kumiki
  text: A web framework of AI, by AI, for AI
  tagline: Definitions interlock like Japanese joinery (kumiki) so AI can write, edit, and reassemble an app in parallel.
  image:
    light: /kumiki-mark-animated.svg
    dark: /kumiki-mark-animated-dark.svg
    alt: Kumiki
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: What is Kumiki?
      link: /guide/what-is-kumiki
    - theme: alt
      text: Playground
      link: /guide/playground

features:
  - title: 7 layers
    details: type / slot / effect / reducer / tile / fn / app. State, side effects, and UI are split by role, with no implicit rules.
    link: /guide/thinking-in-kumiki#layers
    linkText: Learn the 7 layers
  - title: Easy for AI to edit in parts
    details: Each definition is independent and references are explicit. The CLI and MCP server provide per-definition list / view / add / replace / fix.
    link: /spec/tools/editing
    linkText: See how an AI edits
  - title: Measured ease of learning
    details: Measured on several AIs. From the spec alone, apps of 1,000 lines do what their task asks, and agents that run scenarios with the CLI pass every task.
    link: /guide/benchmarks
    linkText: See the benchmarks
  - title: Examples that answer your questions
    details: There is an example for each feature, and a set of sample apps. Use them to work through a question or a bug.
    link: /guide/playground
    linkText: Run the examples
---

## The same app, twice

One signup form with validation, written in both Kumiki and React: Kumiki on the left, and the React equivalent on the right.

<div class="home-compare">
<div class="home-compare-col">

**Kumiki** — 34 lines · 288 tokens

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

**React** — 48 lines · 455 tokens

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

Want to change it? Try it in the [Playground](/guide/playground).

## Three differences that hold in every app

<HomeDifferences />

## The whole of TodoMVC, compared

<CompareBars :rows="[
  { label: 'Tokens (cl100k)', kumiki: 1604, react: 2198 },
  { label: 'Lines of code', kumiki: 133, react: 262 },
]" />

[Benchmarks](/guide/benchmarks) has the method, and the comparison for edits.

---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
---

A prop of a builtin that nothing reads, such as a misspelt `disable=true`, is now warned about (W0222).

Every named argument and every `{…}` entry is a prop, so a misspelt one was carried to the element, where no renderer asks for it:

```
button(text="go", disable=true) {calss: "muted"}

warning W0222 unread-prop at 1:19: "disable" on button() is read by nothing — it is no prop of button, and no reducer reads $el.disable; did you mean "disabled"? (see docs/spec/stdlib.md)
warning W0222 unread-prop at 1:34: "calss" on button() is read by nothing — it is no prop of button, and no reducer reads $el.calss; did you mean "class"? (see docs/spec/stdlib.md)
```

A prop some reducer reads off `$el` is not reported, nor is one on a user tile's call site. It is a warning: `check` still exits `0`.

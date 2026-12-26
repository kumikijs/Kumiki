---
"@kumikijs/compiler": minor
---

`kumiki check` warns (W0213) on an `onFocus`, `onBlur` or `onKeyDown` written on a tile that takes no focus, where the handler could never run.

`focus` and `blur` do not bubble, so `box(Field, onFocus=r)` never ran `r` whatever `Field` is. `keydown` does, so `onKeyDown` is reported only on a tile that renders nothing that takes focus:

```
before: ok
after:  warning W0213 handler-on-inert-tile: "onFocus" on box() is dropped — a box takes no focus, and the "focus" of a tile inside it does not bubble to it. Put it on button / editable / input / link / scroll / select / slider / textarea / video, or subscribe with a reducer's on=ui.focus(<Tile>) on a tile that takes focus itself
```

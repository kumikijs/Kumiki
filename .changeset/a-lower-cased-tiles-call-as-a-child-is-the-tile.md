---
"@kumikijs/compiler": patch
---

A lower-cased tile called as a container's child (`column(leaf())`, `column(needs(n))`) renders that tile, as a call of a tile with a capitalised name (`column(Needs(n))`) does.

A container's positional argument written as a tile's name was that tile whatever its case, but the same tile called there was read as a `fn` call, so it was refused as a value even though `tile App = leaf()` and `when(c, leaf())` render it:

```
before: error E0128 value-as-child at 2:19: A value is not a tile: column renders a positional argument only when it is a tile, so this one renders nothing. …
after:  (no diagnostic; the column renders leaf)
```

The call of a tile the program defines under a name no builtin tile has is now that tile's call with what is written, whatever value or `fn` has the name too: a `fn leaf` beside `tile leaf` is still called where a value belongs (`text(leaf())`), a tile that declares `in=` takes the argument as its input, and a wrong argument count is E0213 as it is for `column(Needs())`. `kumiki refs`, `rename` and the tile graph read it as the tile too. A builtin tile's name called there is still that builtin's call (`column(divider())` renders the builtin even with `tile divider` defined), so `kumiki rename` refuses renaming a tile to a builtin's name where it is called as a child or written in an arm. A props block or a named argument on that call (`leaf() {pad: "lg"}`) is still a parse error, so a tile given those is defined under a capitalised name.

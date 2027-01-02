---
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"kumiki": minor
---

`replace` can be given the same text again and again without changing the program, and undoing an edit gives back the file as it was, byte for byte.

A text from a file ends in a line break, and each `replace` used to leave one more of them, and one more copy of a comment the text ended in. The line breaks around the text are no longer written, and a comment it starts or ends in takes the place of the one there. The edit log records the text of an edit where the body alone does not give it (`text`), the line breaks an `add` wrote (`breaks`), whether it created its file (`created`) and the definition a removed one shared its line with, so `patch revert` also gives back comments, empty lines and the line.

An `edit` that changes the name of its definition is refused, since the log could not undo it. `rename` does that.

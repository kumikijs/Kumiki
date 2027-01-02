---
"@kumikijs/compiler": minor
"@kumikijs/runtime": minor
"@kumikijs/cli": minor
---

The cells of a `table-head` are the headers of their columns for a screen reader, `table-cell(…, header=true)` is the header of its row, and a `table` takes a `caption`.

A cell of a `table-head` was a `<td>`, so a screen reader read the values of a table without what they stand for. It is a `<th scope="col">` now, and `header=false` leaves a cell there a `<td>`, such as an empty one in the corner. The text of a header is bold, as a browser draws it, and stands where the text of its column does. A rule of the page for `thead td` no longer matches: write it for `thead th`.

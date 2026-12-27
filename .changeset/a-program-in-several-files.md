---
"@kumikijs/compiler": minor
"@kumikijs/cli": minor
"@kumikijs/mcp": minor
"@kumikijs/vite": minor
---

A program can be split across files: a directory whose name ends in `.kumiki` is one program, made of every `.kumiki` file in it.

The files share one namespace, as if they were one file (docs/spec/language.md): nothing is imported, `app` can be in any of them, and moving a definition to another file changes no reference to it. Every CLI verb, the MCP tools' `path` and `import App from "./app.kumiki"` through the Vite plugin take the directory where they take a file.

- A diagnostic, `kumiki list` and `kumiki refs` say which file they mean, and the line in it: `error E0103 undef-ref at tasks/filter.kumiki:9:14`. A diagnostic in JSON has the file as `file`.
- `kumiki add` takes `--file <path>` (`file` in `kumiki_add`), which a program in several files needs. `replace`, `edit`, `rename`, `remove` and `fix` rewrite only the files that hold what they change. The op log records the file, and `patch revert` puts a removed definition back in it.
- An error or a warning of the Vite plugin has its kind and place in the message, as `kumiki check` prints it: `E0103 undef-ref at tasks/filter.kumiki:9:14: …`.
- `E0004` and `E0007` say where the first of the two definitions is.
- `@kumikijs/compiler` exports `joinFiles` and `splitFiles`, for a caller that has the files' text, and `@kumikijs/compiler/node` exports `readProgram`.

A path that is a directory with another name is refused with `"<path>" is a directory, and only one whose name ends in ".kumiki" is a program`. It was `File "<path>" not found`.

import type { LanguageRegistration } from "shiki";

/** The notation the spec gives syntax in, which Shiki has no grammar for. */
export const ebnfGrammar: LanguageRegistration = {
  name: "ebnf",
  scopeName: "source.ebnf",
  repository: {},
  patterns: [
    { match: ";.*$", name: "comment.line" },
    { match: "'[^']*'", name: "string.quoted.single" },
    { match: "^\\s*([a-z][a-z-]*)(?=\\s*::=)", captures: { 1: { name: "entity.name.function" } } },
    { match: "::=|[|?*+()]", name: "keyword.operator" },
  ],
};

import {
  explain,
  listSkills,
  readSkill,
  readSpec,
  specDocs,
  unexplained,
  unknownSkill,
  unknownSpecDoc,
} from "@kumikijs/cli";
import { z } from "zod";
import { searchSpec } from "../spec.ts";
import { text } from "../wire.ts";
import type { RegisterTool } from "./registrar.ts";

// The CLI's `skills`, `explain` and `spec` verbs, answering from the docs the server's CLI ships
// with, so the answers match its version.
export function registerSpecTools(tool: RegisterTool): void {
  tool(
    "kumiki_skills_list",
    {
      title: "List the Kumiki skills",
      description:
        "What `kumiki skills list` prints: each skill for writing Kumiki, one per line as `name  description`. Read 'author' with kumiki_skills_get before writing Kumiki.",
      inputSchema: {},
    },
    async () =>
      text(
        listSkills()
          .map((s) => `${s.name}  ${s.description}`)
          .join("\n"),
      ),
  );

  tool(
    "kumiki_skills_get",
    {
      title: "Read a Kumiki skill",
      description:
        "What `kumiki skills get <name>` prints: the full text of one skill, such as 'author', 'debug' or 'iterate'.",
      inputSchema: { name: z.string() },
    },
    async ({ name }) => {
      const body = readSkill(name);
      if (body === null) throw new Error(unknownSkill(name));
      return text(body);
    },
  );

  tool(
    "kumiki_explain",
    {
      title: "Explain a diagnostic",
      description:
        "What `kumiki explain <code>` prints: a diagnostic's entry in the error catalog (such as 'E0201'), with the rule, why it exists, and the fix.",
      inputSchema: { code: z.string() },
    },
    async ({ code }) => {
      const body = explain(code);
      if (body === null) throw new Error(unexplained(code));
      return text(body);
    },
  );

  tool(
    "kumiki_spec_list",
    {
      title: "List spec documents",
      description: "What `kumiki spec` lists: the documents of the normative spec, one per line.",
      inputSchema: {},
    },
    async () => text(specDocs().join("\n") || "(the spec was not found)"),
  );

  tool(
    "kumiki_spec_get",
    {
      title: "Get a spec document",
      description:
        "What `kumiki spec <doc>` prints: the full text of one spec document (e.g. 'language' or 'errors.md').",
      inputSchema: { doc: z.string() },
    },
    async ({ doc }) => {
      const body = readSpec(doc);
      if (body === null) throw new Error(unknownSpecDoc(doc));
      return text(body);
    },
  );

  tool(
    "kumiki_spec_search",
    {
      title: "Search the spec",
      description: "Keyword search across the normative spec documents. Returns doc:line matches.",
      inputSchema: { query: z.string() },
    },
    async ({ query }) => {
      const hits = searchSpec(query).map((h) => `${h.doc}:${h.line}  ${h.text}`);
      return text(hits.join("\n") || `(no matches for "${query}")`);
    },
  );
}

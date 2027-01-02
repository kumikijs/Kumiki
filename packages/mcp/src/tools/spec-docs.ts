import {
  explain,
  listSkills,
  missingCatalog,
  missingSkills,
  missingSpec,
  readSkill,
  readSpec,
  searchSpec,
  specPages,
  unexplained,
  unknownSkill,
} from "@kumikijs/cli";
import { z } from "zod";
import { ANSWER_LIMIT, text } from "../wire.ts";
import type { RegisterTool } from "./registrar.ts";

/** Fail the call when the docs a tool reads are not there, saying where it looked. */
function failIfMissing(missing: string | null): void {
  if (missing !== null) throw new Error(missing);
}

// The CLI's `skills`, `explain` and `spec` verbs, answering from the docs the server's CLI ships
// with, so the answers match its version. The `get` tools and `kumiki_explain` return the text the
// verb prints; the list tools return one entry per line, without the verb's header.
export function registerSpecTools(tool: RegisterTool): void {
  tool(
    "kumiki_skills_list",
    {
      title: "List the Kumiki skills",
      access: "reads",
      description:
        "The skills `kumiki skills` lists, one per line as `name  description`. Read 'author' with kumiki_skills_get before writing Kumiki.",
      inputSchema: {},
    },
    async () => {
      failIfMissing(missingSkills());
      return text(
        listSkills()
          .map((s) => `${s.name}  ${s.description}`)
          .join("\n"),
      );
    },
  );

  tool(
    "kumiki_skills_get",
    {
      title: "Read a Kumiki skill",
      access: "reads",
      description:
        "What `kumiki skills get <name>` prints: the full text of one skill, such as 'author', 'debug' or 'iterate'.",
      inputSchema: { name: z.string() },
    },
    async ({ name }) => {
      failIfMissing(missingSkills());
      const body = readSkill(name);
      if (body === null) throw new Error(unknownSkill(name));
      return text(body);
    },
  );

  tool(
    "kumiki_explain",
    {
      title: "Explain a diagnostic",
      access: "reads",
      description:
        "What `kumiki explain <code>` prints: the entry of a diagnostic in the spec (such as 'E0201'): the rule, an example that breaks it, and the fix.",
      inputSchema: { code: z.string() },
    },
    async ({ code }) => {
      failIfMissing(missingCatalog());
      const body = explain(code);
      if (body === null) throw new Error(unexplained(code));
      return text(body);
    },
  );

  tool(
    "kumiki_spec_list",
    {
      title: "List the pages of the spec",
      access: "reads",
      description: "The pages `kumiki spec` lists, one per line as `name  size  title`.",
      inputSchema: {},
    },
    async () => {
      failIfMissing(missingSpec());
      return text(specPages());
    },
  );

  tool(
    "kumiki_spec_get",
    {
      title: "Read the spec",
      access: "reads",
      description:
        "What `kumiki spec <doc> [section]` prints: a page such as 'language/types', or one section of it, named by its number, its heading or its id. With `outline`, the headings of the page with their sizes, which is also the answer for what is too long for one. `doc` also takes the two joined by a '#', as a link in the spec and a search result write them.",
      inputSchema: {
        doc: z.string(),
        section: z.string().optional(),
        outline: z.boolean().optional().describe("Only the headings of the page, with their sizes"),
      },
    },
    async ({ doc, section, outline }) => {
      failIfMissing(missingSpec());
      const answer = readSpec(doc, { section, outline, limit: ANSWER_LIMIT });
      if ("unknown" in answer) throw new Error(answer.unknown);
      return text(answer.text);
    },
  );

  tool(
    "kumiki_spec_search",
    {
      title: "Search the spec",
      access: "reads",
      description:
        "What `kumiki spec --search <words>` prints: the sections that have all of the words, in any order and either case, the best match first. Each is `doc#id  heading` with a line of its text; read one with kumiki_spec_get.",
      inputSchema: { query: z.string() },
    },
    async ({ query }) => {
      failIfMissing(missingSpec());
      return text(searchSpec(query));
    },
  );
}

import type { Command } from "commander";
import { missingSkills, readSkill, skillsListing, unknownSkill } from "../skills.ts";

const USAGE = "Usage: kumiki skills [list | get <name>]";

/** Exit 1 when the skills are not there: no name could be found or listed. */
function requireSkills(): void {
  const missing = missingSkills();
  if (missing !== null) {
    console.error(`kumiki skills: ${missing}`);
    process.exit(1);
  }
}

export function registerSkills(program: Command): string {
  const skills = program
    .command("skills")
    .description("List the skills for writing Kumiki, or print one")
    .allowExcessArguments(false);
  skills
    .command("list", { isDefault: true })
    .description("List the skills, each with what it is for")
    .allowExcessArguments(false)
    .action(() => {
      requireSkills();
      process.stdout.write(skillsListing());
    });
  skills
    .command("get")
    .description("Print a skill")
    .argument("<name>", "a skill `kumiki skills list` names, such as author")
    .allowExcessArguments(false)
    .action((name: string) => {
      requireSkills();
      const text = readSkill(name);
      if (text === null) {
        console.error(`kumiki skills: ${unknownSkill(name)}`);
        process.exit(2);
      }
      process.stdout.write(text);
    });
  return USAGE;
}

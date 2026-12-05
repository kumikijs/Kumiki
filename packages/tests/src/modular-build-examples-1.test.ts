import { allFiles } from "@kumikijs/examples";
import { describeModularExamples } from "./helpers/modular.ts";
import { shareOf } from "./helpers/share.ts";

describeModularExamples(shareOf(import.meta.url, allFiles()));

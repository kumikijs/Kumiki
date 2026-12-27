import { allFiles } from "@kumikijs/examples";
import { describeExamples } from "./helpers/examples.ts";
import { shareOf } from "./helpers/share.ts";

describeExamples(shareOf(import.meta.url, allFiles()));

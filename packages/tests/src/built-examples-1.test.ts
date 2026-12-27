import { allFiles } from "@kumikijs/examples";
import { describeBuiltExamples } from "./helpers/built.ts";
import { shareOf } from "./helpers/share.ts";

describeBuiltExamples(shareOf(import.meta.url, allFiles()));

import { scenarioCases } from "@kumikijs/examples";
import { describeScenarios } from "./helpers/scenario-corpus.ts";
import { shareOf } from "./helpers/share.ts";

describeScenarios(shareOf(import.meta.url, scenarioCases()));

export { levenshtein, nearestName, nearestNames } from "@kumikijs/runtime/text-distance";
export type * from "./ast.ts";
export { calleeCandidates, isBuiltinCallee } from "./builtin-calls.ts";
export {
  BUILTIN_PROP_ROWS,
  type BuiltinPropType,
  COMMON_PROPS,
  isBuiltinProp,
  ownBuiltinProps,
  STYLE_PROP_NAMES,
  WORD_PROPS,
  type WordProp,
} from "./builtin-props.ts";
export {
  BUILTIN_TILES,
  CORE_PARTS,
  isPerTileFamily,
  PER_TILE_FAMILIES,
  RUNTIME_MODULE_IMPORTS,
  TEXT_ARG_BUILTINS,
  TILE_FAMILY,
  type TileFamily,
  tileModule,
  VALUE_ARG_BUILTINS,
} from "./builtins.ts";
export {
  BUILTIN_EFFECT_CAPS,
  BUILTIN_EFFECTS,
  type BuiltinEffect,
  type CapabilityLookup,
  type CapabilityManifest,
  type ManifestResult,
  onlyHostAnswers,
  parseCapabilityManifest,
  type RegisteredCapabilities,
  registeredNames,
  STANDARD_CAPABILITIES,
} from "./capabilities.ts";
export {
  type BindSegment,
  indexSegmentJs,
  isUnwrapStep,
  UNWRAP_SEGMENT,
} from "./codegen/path-segment.ts";
export {
  type CodegenOptions,
  type CodegenResult,
  codegen,
  FIELD_ACCESS_SHORTCUTS,
  KNOWN_MEMBERS,
  KNOWN_METHODS,
  RUNTIME_HELPERS,
} from "./codegen.ts";
export {
  type CompileFail,
  type CompileOk,
  type CompileResult,
  compile,
  type ExtendedCodegenOptions,
  inlineRuntime,
  parseFailure,
} from "./compile.ts";
export { generateDts } from "./dts.ts";
export { type GenDescData, refineGenerator } from "./for-all-generator.ts";
export { LexError, lex } from "./lexer.ts";
export { OTHER_NAMES, type OtherNames } from "./other-names.ts";
export { type ParsedSource, parseSource } from "./parse-source.ts";
export { ParseError, parse } from "./parser.ts";
export {
  joinFiles,
  placeOf,
  rewriteFile,
  type SourceFile,
  splitFiles,
} from "./program-files.ts";
export {
  buildDefIndex,
  type DefIndex,
  layerOfDef,
  type Reference,
  type RefLayer,
  readsBuiltin,
  referencesIn,
} from "./references.ts";
export { refinementToJs } from "./refinements.ts";
export type { SourceError } from "./source-error.ts";
export { typeCandidates } from "./stdlib-types.ts";
export {
  collectTimerNames,
  constructorTags,
  qualifierCandidates,
  variantTagsOf,
} from "./symbols.ts";
export {
  A11Y_CODES,
  check,
  type JsonDiagnostic,
  type KumikiError,
  ROUTE_SLOT_FIELDS,
  type Severity,
  severityOf,
  toJsonDiagnostic,
} from "./typecheck.ts";
export { UI_LIFTS, type UiLift } from "./ui-lifts.ts";
export { type WrittenFile, writtenFiles } from "./written-files.ts";

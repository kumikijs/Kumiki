import {
  type CapabilityLookup,
  CapabilityManifestError,
  resolveCapabilityManifest,
} from "@kumikijs/compiler/node";

export function capsFor(inputPath: string): CapabilityLookup {
  try {
    return resolveCapabilityManifest(inputPath);
  } catch (e) {
    if (e instanceof CapabilityManifestError) {
      console.error(`capability manifest error: ${e.message}`);
      process.exit(1);
    }
    throw e;
  }
}

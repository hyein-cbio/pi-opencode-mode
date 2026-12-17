import manifest from "./package.json" with { type: "json" };

// npm, the installer and the runtime all use the same exact versions, oldest first.
export const CODEMODE_PACKAGE = "@opencode/codemode";
export const CODEMODE_VERSIONS = Object.freeze(manifest.dependencies[CODEMODE_PACKAGE].split(" || "));
export const [baseline, verifiedLatest] = CODEMODE_VERSIONS;

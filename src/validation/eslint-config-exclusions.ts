import * as JSONC from "jsonc-parser";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join } from "node:path";

import { CONFIG_PROCESS_CWD } from "../lib/config/cwd";

const GLOB_MARKER = "*";
const FILE_EXTENSION_PATTERN = /\.[^/]+$/;
const TYPE_SCRIPT_EXCLUDE_TREE_GLOB = "/**/*";

interface TypeScriptConfigFile {
  readonly exclude?: readonly string[];
  readonly extends?: string | readonly string[];
}

export interface ReadTypeScriptExcludeGlobsDeps {
  readonly readFileSync?: (path: string, encoding: BufferEncoding) => string;
  readonly resolvePackageConfig?: (fromConfigFile: string, specifier: string) => string;
  readonly cwd?: () => string;
}

const defaultReadTypeScriptExcludeGlobsDeps: Required<ReadTypeScriptExcludeGlobsDeps> = {
  readFileSync: (path, encoding) => readFileSync(path, encoding),
  resolvePackageConfig: (fromConfigFile, specifier) => createRequire(fromConfigFile).resolve(specifier),
  cwd: () => CONFIG_PROCESS_CWD.read(),
};

export function readTypeScriptExcludeGlobs(
  configFile: string,
  deps?: ReadTypeScriptExcludeGlobsDeps,
): string[] {
  const resolvedDeps: Required<ReadTypeScriptExcludeGlobsDeps> = {
    readFileSync: deps?.readFileSync ?? defaultReadTypeScriptExcludeGlobsDeps.readFileSync,
    resolvePackageConfig: deps?.resolvePackageConfig ?? defaultReadTypeScriptExcludeGlobsDeps.resolvePackageConfig,
    cwd: deps?.cwd ?? defaultReadTypeScriptExcludeGlobsDeps.cwd,
  };
  return [...new Set(readTypeScriptExclusions(configFile, resolvedDeps).map(toTypeScriptExcludeGlob))];
}

function resolveTypeScriptConfigPath(
  configFile: string,
  baseDir: string,
): string {
  return isAbsolute(configFile) ? configFile : join(baseDir, configFile);
}

function resolveExtendedTypeScriptConfigPath(
  configFile: string,
  extendedConfigFile: string,
  deps: Required<ReadTypeScriptExcludeGlobsDeps>,
): string {
  if (!extendedConfigFile.startsWith(".") && !isAbsolute(extendedConfigFile)) {
    return deps.resolvePackageConfig(configFile, extendedConfigFile);
  }

  return resolveTypeScriptConfigPath(extendedConfigFile, dirname(configFile));
}

function normalizeTypeScriptExtends(value: TypeScriptConfigFile["extends"]): readonly string[] {
  if (Array.isArray(value)) {
    return value;
  }
  return typeof value === "string" ? [value] : [];
}

function toTypeScriptExcludeGlob(path: string): string {
  return path.endsWith(TYPE_SCRIPT_EXCLUDE_TREE_GLOB)
      || path.includes(GLOB_MARKER)
      || FILE_EXTENSION_PATTERN.test(basename(path))
    ? path
    : `${path}${TYPE_SCRIPT_EXCLUDE_TREE_GLOB}`;
}

function readTypeScriptConfigFile(
  resolvedConfigFile: string,
  deps: Required<ReadTypeScriptExcludeGlobsDeps>,
): TypeScriptConfigFile {
  try {
    const configContent = deps.readFileSync(resolvedConfigFile, "utf-8");
    return JSONC.parse(configContent) as TypeScriptConfigFile;
  } catch (error) {
    throw new Error(
      `Unable to read TypeScript config for ESLint exclusions: ${resolvedConfigFile}`,
      { cause: error },
    );
  }
}

/**
 * Read TypeScript exclusions to maintain perfect scope alignment.
 * Follows `extends` so derived configs inherit base exclusions such as `dist`.
 */
function readTypeScriptExclusions(
  configFile: string,
  deps: Required<ReadTypeScriptExcludeGlobsDeps>,
  seen: ReadonlySet<string> = new Set(),
): string[] {
  const resolvedConfigFile = resolveTypeScriptConfigPath(configFile, deps.cwd());
  if (seen.has(resolvedConfigFile)) {
    return [];
  }

  const nextSeen = new Set(seen).add(resolvedConfigFile);
  const config = readTypeScriptConfigFile(resolvedConfigFile, deps);
  const ownExcludes = [...(config.exclude ?? [])];
  const baseExcludes = normalizeTypeScriptExtends(config.extends)
    .flatMap((value) => {
      const baseFile = resolveExtendedTypeScriptConfigPath(resolvedConfigFile, value, deps);
      return readTypeScriptExclusions(baseFile, deps, nextSeen);
    });
  if (baseExcludes.length > 0) {
    return [...baseExcludes, ...ownExcludes];
  }
  return ownExcludes;
}

import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import type { FileTree, FileTreeEntry } from "@/lib/file-system/file-tree";

import {
  createIgnoreSourceReader,
  DEFAULT_IGNORE_SOURCE_OVERRIDES,
  type IgnoreSourceDependencies,
  type IgnoreSourceReader,
} from "./ignore-source";
import { LAYER_SEQUENCE } from "./layer-sequence";
import type {
  LayerDecision,
  LayerEntry,
  ScopeEntry,
  ScopeRequest,
  ScopeResolverConfig,
  ScopeResolverState,
  ScopeResult,
} from "./types";

export type {
  LayerDecision,
  LayerEntry,
  ScopeEntry,
  ScopeRequest,
  ScopeResolverConfig,
  ScopeResolverState,
  ScopeResult,
} from "./types";

export type ScopeResolverDependencies = {
  readonly fileTree?: FileTree;
  readonly ignoreSource?: IgnoreSourceDependencies;
};

export const EXPLICIT_OVERRIDE_LAYER = "explicit-override" as const;
export const GIT_INTERNAL_DIRECTORY = ".git";
export const GITDIR_POINTER_PREFIX = "gitdir:";
const DIRECTORY_TRAVERSAL_MODE = {
  AUTOMATIC: "automatic",
  EXPLICIT: "explicit",
} as const;

type LayerPair = {
  readonly entry: LayerEntry;
  readonly layerConfig: unknown;
};

type DirectoryTraversalMode = (typeof DIRECTORY_TRAVERSAL_MODE)[keyof typeof DIRECTORY_TRAVERSAL_MODE];

function isNodeError(err: unknown): err is NodeJS.ErrnoException {
  return err instanceof Error && "code" in err;
}

async function isDirectory(absolutePath: string, fileTree?: FileTree): Promise<boolean> {
  if (fileTree !== undefined) {
    try {
      await fileTree.readDirectory(absolutePath);
      return true;
    } catch (err) {
      if (isNodeError(err) && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
        return false;
      }
      throw err;
    }
  }
  try {
    return (await stat(absolutePath)).isDirectory();
  } catch (err) {
    if (isNodeError(err) && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
      return false;
    }
    throw err;
  }
}

async function isGitdirPointerFile(absolutePath: string, fileTree?: FileTree): Promise<boolean> {
  try {
    const content = fileTree !== undefined
      ? await fileTree.readText(absolutePath)
      : await readFile(absolutePath, "utf8");
    return content.startsWith(GITDIR_POINTER_PREFIX);
  } catch (err) {
    if (isNodeError(err) && (err.code === "ENOENT" || err.code === "ENOTDIR" || err.code === "EISDIR")) {
      return false;
    }
    throw err;
  }
}

async function readDirectoryEntries(absoluteDir: string, fileTree?: FileTree): Promise<readonly FileTreeEntry[]> {
  if (fileTree !== undefined) {
    try {
      return await fileTree.readDirectory(absoluteDir);
    } catch (err) {
      if (isNodeError(err) && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
        return [];
      }
      throw err;
    }
  }
  try {
    const dirents = await readdir(absoluteDir, { withFileTypes: true });
    return dirents.map((entry) => ({
      name: entry.name,
      isDirectory: entry.isDirectory(),
      isFile: entry.isFile(),
    }));
  } catch (err) {
    if (isNodeError(err) && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
      return [];
    }
    throw err;
  }
}

function normalizeProductPath(productDir: string, absolutePath: string): string {
  const rel = relative(productDir, absolutePath);
  return sep === "/" ? rel : rel.split(sep).join("/");
}

async function isGitMetadataEntry(
  absolutePath: string,
  entry: FileTreeEntry,
  fileTree?: FileTree,
): Promise<boolean> {
  if (entry.name !== GIT_INTERNAL_DIRECTORY) return false;
  if (entry.isDirectory) return true;
  if (!entry.isFile) return false;
  return isGitdirPointerFile(absolutePath, fileTree);
}

async function directoryContainsGitdirPointer(
  absoluteDir: string,
  entries: readonly FileTreeEntry[],
  fileTree?: FileTree,
): Promise<boolean> {
  for (const entry of entries) {
    if (
      entry.name === GIT_INTERNAL_DIRECTORY
      && entry.isFile
      && await isGitdirPointerFile(join(absoluteDir, entry.name), fileTree)
    ) {
      return true;
    }
  }
  return false;
}

async function collectPaths(
  absoluteDir: string,
  productDir: string,
  result: string[],
  mode: DirectoryTraversalMode,
  skipWhenGitMetadataPresent = false,
  fileTree?: FileTree,
): Promise<void> {
  const dirEntries = await readDirectoryEntries(absoluteDir, fileTree);
  if (
    mode === DIRECTORY_TRAVERSAL_MODE.AUTOMATIC
    && skipWhenGitMetadataPresent
    && await directoryContainsGitdirPointer(absoluteDir, dirEntries, fileTree)
  ) {
    return;
  }
  for (const entry of dirEntries) {
    const absolutePath = join(absoluteDir, entry.name);
    const relativePath = normalizeProductPath(productDir, absolutePath);
    if (await isGitMetadataEntry(absolutePath, entry, fileTree)) continue;
    if (entry.isDirectory) {
      await collectPaths(
        absolutePath,
        productDir,
        result,
        mode,
        mode === DIRECTORY_TRAVERSAL_MODE.AUTOMATIC,
        fileTree,
      );
    } else if (entry.isFile) {
      result.push(relativePath);
    }
  }
}

export async function resolveScope(
  productDir: string,
  request: ScopeRequest,
  config: ScopeResolverConfig,
  deps?: ScopeResolverDependencies,
): Promise<ScopeResult> {
  const ignoreReader = createIgnoreSourceReader(
    productDir,
    { overrides: request.overrides ?? DEFAULT_IGNORE_SOURCE_OVERRIDES },
    deps?.ignoreSource,
  );
  return runPipeline(LAYER_SEQUENCE, productDir, request, config, ignoreReader, deps?.fileTree);
}

export async function runPipeline(
  sequence: readonly LayerEntry[],
  productDir: string,
  request: ScopeRequest,
  config: ScopeResolverConfig,
  ignoreReader: IgnoreSourceReader,
  fileTree?: FileTree,
): Promise<ScopeResult> {
  const resolverState: ScopeResolverState = { request, config, ignoreReader };
  const layerPairs: LayerPair[] = sequence.map((entry) => ({
    entry,
    layerConfig: entry.extractState(resolverState),
  }));

  const included: ScopeEntry[] = [];
  const excluded: ScopeEntry[] = [];

  const explicitPaths = request.explicit ?? [];
  const explicitPathSet = new Set<string>();

  for (const path of explicitPaths) {
    await addExplicitPath(path, productDir, explicitPathSet, included, fileTree);
  }

  if (request.walkRoot !== undefined) {
    const allPaths: string[] = [];
    await collectPaths(request.walkRoot, productDir, allPaths, DIRECTORY_TRAVERSAL_MODE.AUTOMATIC, false, fileTree);

    for (const path of allPaths) {
      if (explicitPathSet.has(path)) continue;
      const classified = classifyPath(path, layerPairs);
      if (classified.excluded) {
        excluded.push(classified.entry);
      } else {
        included.push(classified.entry);
      }
    }
  }

  return {
    included,
    excluded,
    appliedOverrides: ignoreReader.appliedOverrides(),
  };
}

async function addExplicitPath(
  path: string,
  productDir: string,
  explicitPathSet: Set<string>,
  included: ScopeEntry[],
  fileTree?: FileTree,
): Promise<void> {
  addExplicitEntry(path, explicitPathSet, included);
  const absolutePath = join(productDir, path);
  if (!await isDirectory(absolutePath, fileTree)) return;
  const descendantPaths: string[] = [];
  await collectPaths(absolutePath, productDir, descendantPaths, DIRECTORY_TRAVERSAL_MODE.EXPLICIT, false, fileTree);
  for (const descendantPath of descendantPaths) {
    addExplicitEntry(descendantPath, explicitPathSet, included);
  }
}

function addExplicitEntry(path: string, explicitPathSet: Set<string>, included: ScopeEntry[]): void {
  if (explicitPathSet.has(path)) return;
  explicitPathSet.add(path);
  included.push({
    path,
    decisionTrail: [{ matched: true, layer: EXPLICIT_OVERRIDE_LAYER }],
  });
}

function classifyPath(path: string, layerPairs: readonly LayerPair[]): { excluded: boolean; entry: ScopeEntry } {
  const trail = decisionTrailForPath(path, layerPairs);
  return {
    excluded: trail.length > 0,
    entry: { path, decisionTrail: trail },
  };
}

function decisionTrailForPath(path: string, layerPairs: readonly LayerPair[]): readonly LayerDecision[] {
  const trail: LayerDecision[] = [];
  for (const { entry, layerConfig } of layerPairs) {
    const decision = entry.predicate(path, layerConfig);
    if (decision.matched) {
      trail.push(decision);
    }
  }
  return trail;
}

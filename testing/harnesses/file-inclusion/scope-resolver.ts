import { join } from "node:path";

import { DEFAULT_IGNORE_SOURCE_OVERRIDES, EMPTY_INCLUDED_SET_IGNORE_READER } from "@/lib/file-inclusion/ignore-source";
import {
  GITDIR_POINTER_PREFIX,
  type ScopeResolverConfig,
  type ScopeResolverDependencies,
  type ScopeResolverState,
} from "@/lib/file-inclusion/pipeline";
import { SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { GIT_WORKTREE_TEST_GENERATOR, sampleGitWorktreeTestValue } from "@testing/generators/git-worktree/git-worktree";
import {
  createScriptedWorktreeIgnoreSource,
  type ScriptedWorktreeIgnoreModel,
} from "@testing/harnesses/file-inclusion/ignore-source";
import {
  differentPrefixPath,
  distinctUntrackedPaths,
  nestedTrackedPath,
  pathPrefix,
} from "@testing/harnesses/file-inclusion/path-predicates";
import { createInMemoryFileTree, type InMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

export { PROPERTY_NUM_RUNS } from "@testing/harnesses/spec-tree/generators";

export const integrationConfig = MINIMAL_SPEC_TREE_CONFIG;

export const resolverConfig: ScopeResolverConfig = {};

export const specTreePath = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}/17-file-inclusion.enabler/file-inclusion.md`;

export type ScopeResolverFixture = {
  readonly trackedFilePath: string;
  readonly untrackedFilePath: string;
  readonly ignoredFilePath: string;
  readonly domainExcludedPath: string;
  readonly domainExcludePrefix: string;
  readonly domainIncludedPath: string;
  readonly domainIncludePrefix: string;
  readonly domainIncludeMissPath: string;
  readonly ignoredPattern: string;
  readonly fileContent: string;
};

export function scopeResolverFixture(): ScopeResolverFixture {
  const [tracked, domainExcludedPath, domainIncludedPath] = distinctPrefixedTrackedPaths(3);
  const [untrackedPath] = distinctUntrackedPaths(1);
  const ignoredPattern = sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.gitignorePattern());
  return {
    trackedFilePath: tracked,
    untrackedFilePath: untrackedPath,
    ignoredFilePath: ignoredPattern,
    domainExcludedPath,
    domainExcludePrefix: pathPrefix(domainExcludedPath),
    domainIncludedPath,
    domainIncludePrefix: pathPrefix(domainIncludedPath),
    domainIncludeMissPath: differentPrefixPath(domainIncludedPath),
    ignoredPattern,
    fileContent: sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.fileContent()),
  };
}

export function distinctPrefixedTrackedPaths(count: number): readonly string[] {
  const paths = new Map<string, string>();
  const maxAttempts = count * 50;
  for (let attempt = 0; attempt < maxAttempts && paths.size < count; attempt += 1) {
    const candidate = nestedTrackedPath();
    paths.set(pathPrefix(candidate), candidate);
  }
  if (paths.size !== count) {
    throw new Error("Unable to generate tracked paths with distinct prefixes");
  }
  return [...paths.values()];
}

export type InMemoryScopeResolverEnv = {
  readonly productDir: string;
  readonly tree: InMemoryFileTree;
  readonly deps: ScopeResolverDependencies;
};

export async function createInMemoryScopeResolverEnv(
  model: Omit<ScriptedWorktreeIgnoreModel, "productDir"> & {
    readonly productDir?: string;
    readonly extraFiles?: Readonly<Record<string, string>>;
  },
): Promise<InMemoryScopeResolverEnv> {
  const productDir = model.productDir ?? sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
  const tree = createInMemoryFileTree();
  tree.writeDirectory(productDir);
  const content = sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.fileContent());
  const allFiles = [
    ...(model.tracked ?? []),
    ...(model.untracked ?? []),
    ...(model.gitignored ?? []),
    ...(model.infoExcluded ?? []),
    ...(model.globalExcluded ?? []),
    ...(model.ignoreFileExcluded ?? []),
  ];
  const extraEntries = Object.entries(model.extraFiles ?? {});
  const allPaths = [...allFiles, ...extraEntries.map(([path]) => path)];
  for (const relativePath of allFiles) {
    const hasChild = allPaths.some((candidate) => candidate.startsWith(`${relativePath}/`));
    if (hasChild) {
      tree.writeDirectory(join(productDir, relativePath));
    } else {
      await tree.writeText(join(productDir, relativePath), content);
    }
  }
  for (const [relativePath, text] of extraEntries) {
    await tree.writeText(join(productDir, relativePath), text);
  }
  const { deps: ignoreSource } = createScriptedWorktreeIgnoreSource({
    ...model,
    productDir,
  });
  return {
    productDir,
    tree,
    deps: {
      fileTree: tree,
      ignoreSource,
    },
  };
}

export async function writeInMemoryScopeResolverFixture(
  fixture: ScopeResolverFixture,
  extra: Omit<ScriptedWorktreeIgnoreModel, "productDir"> & {
    readonly extraFiles?: Readonly<Record<string, string>>;
  } = {},
): Promise<InMemoryScopeResolverEnv> {
  return createInMemoryScopeResolverEnv({
    ...extra,
    tracked: [
      fixture.trackedFilePath,
      fixture.domainExcludedPath,
      fixture.domainIncludedPath,
      ...(extra.tracked ?? []),
    ],
    untracked: [
      fixture.untrackedFilePath,
      fixture.domainIncludeMissPath,
      ...(extra.untracked ?? []),
    ],
    gitignored: [fixture.ignoredFilePath, ...(extra.gitignored ?? [])],
    extraFiles: {
      ".gitignore": `${fixture.ignoredPattern}\n`,
      ...extra.extraFiles,
    },
  });
}

export function gitdirPointerContent(target: string): string {
  return `${GITDIR_POINTER_PREFIX} ${target}\n`;
}

export function makeResolverState(
  request: ScopeResolverState["request"] = {},
): ScopeResolverState {
  return {
    config: resolverConfig,
    ignoreReader: EMPTY_INCLUDED_SET_IGNORE_READER,
    request: {
      overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      ...request,
    },
  };
}

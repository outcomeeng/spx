import { describe, expect, it } from "vitest";

import { DEFAULT_IGNORE_SOURCE_OVERRIDES } from "@/lib/file-inclusion/ignore-source";
import { GIT_INTERNAL_DIRECTORY, resolveScope, type ScopeEntry, type ScopeResult } from "@/lib/file-inclusion/pipeline";
import { compareAsciiStrings } from "@/lib/state-store";
import {
  fileContent,
  ignoredPattern,
  submodulePath,
  trackedFilePath,
} from "@testing/harnesses/file-inclusion/ignore-source";
import { pathPrefix } from "@testing/harnesses/file-inclusion/path-predicates";
import {
  createInMemoryScopeResolverEnv,
  distinctPrefixedTrackedPaths,
  gitdirPointerContent,
  resolverConfig,
} from "@testing/harnesses/file-inclusion/scope-resolver";
import { GIT_TEST_CONFIG } from "@testing/harnesses/git-test-vocabulary";
import { withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";

function normalizeEntries(entries: readonly ScopeEntry[]): readonly ScopeEntry[] {
  return [...entries].sort((a, b) => compareAsciiStrings(a.path, b.path));
}

function normalizeResult(result: ScopeResult): ScopeResult {
  return {
    included: normalizeEntries(result.included),
    excluded: normalizeEntries(result.excluded),
    appliedOverrides: result.appliedOverrides,
  };
}

describe("Scenario L2: scope resolver against a real git worktree", () => {
  it("returns the same included entries, excluded entries, decision trails and applied overrides in memory and on disk", async () => {
    await withGitWorktreeEnv(async (env) => {
      const [tracked, domainExcluded] = distinctPrefixedTrackedPaths(2);
      const domainExcludePrefix = pathPrefix(domainExcluded);
      const ignoredWalked = ignoredPattern();
      const ignoredExplicit = `explicit-${ignoredPattern()}`;
      const submodule = submodulePath();
      const submoduleChild = `${submodule}/${trackedFilePath()}`;
      const content = fileContent();

      await env.writeTracked(tracked, content);
      await env.writeTracked(domainExcluded, content);
      await env.writeGitignore(".", `${ignoredWalked}\n${ignoredExplicit}\n`);
      await env.writeUntracked(ignoredWalked, content);
      await env.writeUntracked(ignoredExplicit, content);
      await env.addSubmodule(submodule);
      await env.writeUntracked(submoduleChild, content);

      const inMemory = await createInMemoryScopeResolverEnv({
        productDir: env.productDir,
        tracked: [tracked, domainExcluded, GIT_TEST_CONFIG.SUBMODULES_FILE, submodule],
        untracked: [GIT_TEST_CONFIG.GITIGNORE_FILE],
        gitignored: [ignoredWalked, ignoredExplicit],
        extraFiles: {
          [GIT_TEST_CONFIG.GITIGNORE_FILE]: `${ignoredWalked}\n${ignoredExplicit}\n`,
          [GIT_TEST_CONFIG.SUBMODULES_FILE]: "",
          [`${submodule}/${GIT_INTERNAL_DIRECTORY}`]: gitdirPointerContent(submodule),
          [submoduleChild]: content,
        },
      });

      const request = {
        walkRoot: env.productDir,
        explicit: [ignoredExplicit],
        domainPathFilter: { exclude: [domainExcludePrefix] },
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      };

      const inMemoryResult = await resolveScope(env.productDir, request, resolverConfig, inMemory.deps);
      const realResult = await resolveScope(env.productDir, request, resolverConfig);

      expect(normalizeResult(realResult)).toEqual(normalizeResult(inMemoryResult));
    });
  });
});

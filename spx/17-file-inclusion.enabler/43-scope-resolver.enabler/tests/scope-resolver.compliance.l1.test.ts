import { describe, expect, it } from "vitest";

import { DEFAULT_IGNORE_SOURCE_OVERRIDES } from "@/lib/file-inclusion/ignore-source";
import { LAYER_SEQUENCE } from "@/lib/file-inclusion/layer-sequence";
import {
  EXPLICIT_OVERRIDE_LAYER,
  GIT_INTERNAL_DIRECTORY,
  resolveScope,
  runPipeline,
} from "@/lib/file-inclusion/pipeline";
import type { LayerEntry } from "@/lib/file-inclusion/pipeline";
import { GIT_TRACKING_LAYER } from "@/lib/file-inclusion/predicates/git-tracking";
import type { LayerDecision } from "@/lib/file-inclusion/types";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { sampleGitWorktreeTestValue } from "@testing/generators/git-worktree/git-worktree";
import { fileContent, trackedFilePath } from "@testing/harnesses/file-inclusion/ignore-source";
import {
  createInMemoryScopeResolverEnv,
  gitdirPointerContent,
  makeResolverState,
  resolverConfig,
  scopeResolverFixture,
  writeInMemoryScopeResolverFixture,
} from "@testing/harnesses/file-inclusion/scope-resolver";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

describe("scope resolver — compliance", () => {
  it("LAYER_SEQUENCE is a non-empty ordered tuple whose entries expose predicate and extractState", () => {
    expect(Array.isArray(LAYER_SEQUENCE)).toBe(true);
    expect(LAYER_SEQUENCE.length).toBeGreaterThan(0);
    for (const entry of LAYER_SEQUENCE) {
      expect(entry.predicate).toBeDefined();
      expect(entry.extractState).toBeDefined();
    }
  });

  it("LAYER_SEQUENCE layer names are non-empty strings", () => {
    const state = makeResolverState();
    const layerNames = LAYER_SEQUENCE.map((entry) => {
      const sample = entry.predicate("", entry.extractState(state));
      return sample.layer;
    });
    expect(layerNames.length).toBeGreaterThan(0);
    for (const name of layerNames) {
      expect(name.length).toBeGreaterThan(0);
    }
  });

  it("explicit-override short-circuits at pipeline level", async () => {
    const fixture = scopeResolverFixture();
    const env = await writeInMemoryScopeResolverFixture(fixture);
    const explicitPaths = [
      fixture.ignoredFilePath,
      fixture.domainExcludedPath,
      fixture.domainIncludeMissPath,
    ];
    const result = await resolveScope(
      env.productDir,
      {
        explicit: explicitPaths,
        domainPathFilter: {
          exclude: [fixture.domainExcludePrefix],
          include: [fixture.domainIncludePrefix],
        },
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );

    for (const explicitPath of explicitPaths) {
      const entry = result.included.find((e) => e.path === explicitPath);
      expect(entry, `scope.resolver.compliance absent from scope.included: ${explicitPath}`).toBeDefined();
      expect(entry!.decisionTrail).toEqual([{ matched: true, layer: EXPLICIT_OVERRIDE_LAYER }]);
    }
  });

  it("explicit-override does not evaluate non-override layer predicates", async () => {
    const productDir = sampleConfigTestValue(CONFIG_TEST_GENERATOR.productDir());
    const tree = createInMemoryFileTree();
    tree.writeDirectory(productDir);
    const explicitPath = trackedFilePath();
    const throwingLayer: LayerEntry = {
      predicate: (): LayerDecision => {
        throw new Error("non-override layer predicate evaluated for explicit path");
      },
      extractState: () => ({}),
    };

    const result = await runPipeline(
      [throwingLayer],
      productDir,
      { explicit: [explicitPath], overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES },
      resolverConfig,
      {
        isInIncludedSet: () => false,
        hasIncludedDescendant: () => false,
        appliedOverrides: () => DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      tree,
    );

    expect(result.included).toEqual([
      {
        path: explicitPath,
        decisionTrail: [{ matched: true, layer: EXPLICIT_OVERRIDE_LAYER }],
      },
    ]);
  });

  it("explicit directory descendants bypass git-based directory pruning", async () => {
    const explicitDirectory = trackedFilePath();
    const explicitChild = `${explicitDirectory}/${trackedFilePath()}`;
    const env = await createInMemoryScopeResolverEnv({
      gitignored: [explicitChild],
    });

    const result = await resolveScope(
      env.productDir,
      { explicit: [explicitDirectory], overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES },
      resolverConfig,
      env.deps,
    );

    const explicitDirectoryEntry = result.included.find((entry) => entry.path === explicitDirectory);
    const explicitChildEntry = result.included.find((entry) => entry.path === explicitChild);
    expect(explicitDirectoryEntry).toBeDefined();
    expect(explicitChildEntry).toBeDefined();
    expect(explicitDirectoryEntry!.decisionTrail).toEqual([{ matched: true, layer: EXPLICIT_OVERRIDE_LAYER }]);
    expect(explicitChildEntry!.decisionTrail).toEqual([{ matched: true, layer: EXPLICIT_OVERRIDE_LAYER }]);
  });

  it("explicit directory descendants include submodule contents", async () => {
    const explicitDirectory = trackedFilePath();
    const submodule = `${explicitDirectory}/${trackedFilePath()}`;
    const submoduleChild = `${submodule}/${trackedFilePath()}`;
    const env = await createInMemoryScopeResolverEnv({
      tracked: [submodule],
      extraFiles: {
        [`${submodule}/${GIT_INTERNAL_DIRECTORY}`]: gitdirPointerContent(submodule),
        [submoduleChild]: fileContent(),
      },
    });

    const result = await resolveScope(
      env.productDir,
      { explicit: [explicitDirectory], overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES },
      resolverConfig,
      env.deps,
    );

    const explicitChildEntry = result.included.find((entry) => entry.path === submoduleChild);
    expect(explicitChildEntry).toBeDefined();
    expect(explicitChildEntry!.decisionTrail).toEqual([{ matched: true, layer: EXPLICIT_OVERRIDE_LAYER }]);
  });

  it("ScopeResult excluded entries always carry per-path decision trails", async () => {
    const fixture = scopeResolverFixture();
    const env = await writeInMemoryScopeResolverFixture(fixture);
    const result = await resolveScope(
      env.productDir,
      {
        walkRoot: env.productDir,
        domainPathFilter: { exclude: [fixture.domainExcludePrefix] },
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );
    for (const excluded of result.excluded) {
      expect(
        excluded.decisionTrail.length,
        `excluded path "${excluded.path}" must have a non-empty decision trail`,
      ).toBeGreaterThan(0);
    }
  });

  it("automatic walking classifies ignored-only directory descendants as excluded", async () => {
    const ignoredDirectory = trackedFilePath();
    const ignoredChild = `${ignoredDirectory}/${trackedFilePath()}`;
    const env = await createInMemoryScopeResolverEnv({
      gitignored: [ignoredChild],
    });

    const result = await resolveScope(
      env.productDir,
      {
        walkRoot: env.productDir,
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );

    expect(result.included.some((entry) => entry.path === ignoredChild)).toBe(false);
    const excludedEntry = result.excluded.find((entry) => entry.path === ignoredChild);
    expect(excludedEntry).toBeDefined();
    expect(excludedEntry!.decisionTrail.some((decision) => decision.layer === GIT_TRACKING_LAYER)).toBe(true);
  });

  it("ScopeResult caller-supplied explicit paths always carry an explicit-override trail entry", async () => {
    const fixture = scopeResolverFixture();
    const env = await writeInMemoryScopeResolverFixture(fixture);
    const explicitPaths = [
      fixture.ignoredFilePath,
      fixture.domainExcludedPath,
      fixture.domainIncludeMissPath,
    ];
    const result = await resolveScope(
      env.productDir,
      {
        explicit: explicitPaths,
        walkRoot: env.productDir,
        domainPathFilter: {
          exclude: [fixture.domainExcludePrefix],
          include: [fixture.domainIncludePrefix],
        },
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );
    for (const path of explicitPaths) {
      const entry = result.included.find((e) => e.path === path);
      expect(entry, `explicit path "${path}" must be in included`).toBeDefined();
      expect(
        entry!.decisionTrail.some((d) => d.layer === EXPLICIT_OVERRIDE_LAYER),
        `explicit path "${path}" must have explicit-override in trail`,
      ).toBe(true);
    }
  });

  it("walked scope never includes the linked-worktree .git admin file", async () => {
    const tracked = trackedFilePath();
    const env = await createInMemoryScopeResolverEnv({
      tracked: [tracked],
      extraFiles: {
        [GIT_INTERNAL_DIRECTORY]: gitdirPointerContent(tracked),
      },
    });

    const result = await resolveScope(
      env.productDir,
      {
        walkRoot: env.productDir,
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );

    expect(result.included.some((entry) => entry.path === GIT_INTERNAL_DIRECTORY)).toBe(false);
    expect(result.excluded.some((entry) => entry.path === GIT_INTERNAL_DIRECTORY)).toBe(false);
  });

  it("automatic walking from a git worktree root still visits tracked descendants", async () => {
    const tracked = trackedFilePath();
    const env = await createInMemoryScopeResolverEnv({
      tracked: [tracked],
    });

    const result = await resolveScope(
      env.productDir,
      {
        walkRoot: env.productDir,
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );

    expect(result.included.some((entry) => entry.path === tracked)).toBe(true);
  });

  it("explicit directory expansion includes ordinary tracked files named .git", async () => {
    const normalDirectory = sampleGitWorktreeTestValue(arbitraryPathSegment());
    const trackedGitFile = `${normalDirectory}/${GIT_INTERNAL_DIRECTORY}`;
    const env = await createInMemoryScopeResolverEnv({
      tracked: [trackedGitFile],
    });

    const result = await resolveScope(
      env.productDir,
      {
        explicit: [normalDirectory],
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );

    expect(result.included.some((entry) => entry.path === trackedGitFile)).toBe(true);
    expect(result.excluded.some((entry) => entry.path === trackedGitFile)).toBe(false);
  });

  it("automatic walking descends through directories containing ordinary tracked files named .git", async () => {
    const normalDirectory = sampleGitWorktreeTestValue(arbitraryPathSegment());
    const trackedGitFile = `${normalDirectory}/${GIT_INTERNAL_DIRECTORY}`;
    const trackedChild = `${normalDirectory}/${trackedFilePath()}`;
    const env = await createInMemoryScopeResolverEnv({
      tracked: [trackedGitFile, trackedChild],
    });

    const result = await resolveScope(
      env.productDir,
      {
        walkRoot: env.productDir,
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );

    expect(result.included.some((entry) => entry.path === trackedChild)).toBe(true);
    expect(result.excluded.some((entry) => entry.path === trackedChild)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";

import {
  EXPLICIT_OVERRIDE_LAYER,
  FILE_INCLUSION_CONFIG_FIELDS,
  FILE_INCLUSION_SECTION,
  fileInclusionConfigDescriptor,
  REGISTERED_TOOL_NAMES,
  resolveScope,
  TOOL_DEFAULT_FLAGS,
  toToolArguments,
} from "@/lib/file-inclusion";
import type { ToolAdaptersConfig } from "@/lib/file-inclusion";
import { DEFAULT_IGNORE_SOURCE_OVERRIDES } from "@/lib/file-inclusion/ignore-source";
import { GIT_INTERNAL_DIRECTORY } from "@/lib/file-inclusion/pipeline";
import { DOMAIN_PATH_FILTER_LAYER } from "@/lib/file-inclusion/predicates/domain-path-filter";
import { GIT_TRACKING_LAYER } from "@/lib/file-inclusion/predicates/git-tracking";
import { CONFIG_GENERATOR, sampleConfigValue } from "@testing/generators/config/config";
import { withInMemoryConfig } from "@testing/harnesses/config/in-memory-config";
import { fileContent, ignoredPattern, trackedFilePath } from "@testing/harnesses/file-inclusion/ignore-source";
import { pathPrefix } from "@testing/harnesses/file-inclusion/path-predicates";
import {
  createInMemoryScopeResolverEnv,
  distinctPrefixedTrackedPaths,
  gitdirPointerContent,
  resolverConfig,
  scopeResolverFixture,
  writeInMemoryScopeResolverFixture,
} from "@testing/harnesses/file-inclusion/scope-resolver";

const testTool = REGISTERED_TOOL_NAMES[0];
if (!testTool) throw new Error("file-inclusion: no registered tools");

describe("file-inclusion service — scenarios", () => {
  it("explicit paths are included with explicit-override as first decision trail entry", async () => {
    const fixture = scopeResolverFixture();
    const env = await writeInMemoryScopeResolverFixture(fixture);
    const result = await resolveScope(
      env.productDir,
      {
        explicit: [fixture.ignoredFilePath],
        domainPathFilter: { exclude: [fixture.ignoredFilePath] },
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );
    const entry = result.included.find((e) => e.path === fixture.ignoredFilePath);
    expect(entry, `scope.included missing entry for "${fixture.ignoredFilePath}"`).toBeDefined();
    expect(entry!.decisionTrail[0]?.layer).toBe(EXPLICIT_OVERRIDE_LAYER);
  });

  it("walked scope excludes domain-filter and git-tracking entries with responsible layers", async () => {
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

    const domainExcluded = result.excluded.find((e) => e.path === fixture.domainExcludedPath);
    expect(domainExcluded, `scope.excluded missing entry for "${fixture.domainExcludedPath}"`).toBeDefined();
    expect(domainExcluded!.decisionTrail.some((d) => d.layer === DOMAIN_PATH_FILTER_LAYER)).toBe(true);

    const gitExcluded = result.excluded.find((e) => e.path === fixture.ignoredFilePath);
    expect(gitExcluded, `scope.excluded missing entry for "${fixture.ignoredFilePath}"`).toBeDefined();
    expect(gitExcluded!.decisionTrail.some((d) => d.layer === GIT_TRACKING_LAYER)).toBe(true);

    const included = result.included.find((e) => e.path === fixture.trackedFilePath);
    expect(included, `scope.included missing entry for "${fixture.trackedFilePath}"`).toBeDefined();
  });

  it("walked scope excludes all git ignore sources, submodule contents, and domain include misses", async () => {
    const fixture = scopeResolverFixture();
    const [nestedDirectory, submodule] = distinctPrefixedTrackedPaths(2).map((path) => pathPrefix(path));
    const nestedPattern = ignoredPattern();
    const nestedIgnored = `${nestedDirectory}/${nestedPattern}`;
    const infoIgnored = ignoredPattern();
    const globalIgnored = ignoredPattern();
    const submoduleContent = trackedFilePath();
    const submoduleInnerPath = `${submodule}/${submoduleContent}`;
    const env = await writeInMemoryScopeResolverFixture(fixture, {
      tracked: [submodule],
      gitignored: [nestedIgnored],
      infoExcluded: [infoIgnored],
      globalExcluded: [globalIgnored],
      extraFiles: {
        [`${submodule}/${GIT_INTERNAL_DIRECTORY}`]: gitdirPointerContent(submodule),
        [submoduleInnerPath]: fileContent(),
      },
    });

    const gitResult = await resolveScope(
      env.productDir,
      {
        walkRoot: env.productDir,
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );
    const includeResult = await resolveScope(
      env.productDir,
      {
        walkRoot: env.productDir,
        domainPathFilter: { include: [fixture.domainIncludePrefix] },
        overrides: DEFAULT_IGNORE_SOURCE_OVERRIDES,
      },
      resolverConfig,
      env.deps,
    );

    for (const gitExcludedPath of [nestedIgnored, infoIgnored, globalIgnored]) {
      const entry = gitResult.excluded.find((candidate) => candidate.path === gitExcludedPath);
      expect(entry).toBeDefined();
      expect(entry!.decisionTrail.some((decision) => decision.layer === GIT_TRACKING_LAYER)).toBe(true);
    }

    expect(gitResult.included.some((entry) => entry.path === submoduleInnerPath)).toBe(false);
    expect(gitResult.excluded.some((entry) => entry.path === submoduleInnerPath)).toBe(false);

    const includeMiss = includeResult.excluded.find((entry) => entry.path === fixture.domainIncludeMissPath);
    expect(includeMiss).toBeDefined();
    expect(includeMiss!.decisionTrail.some((decision) => decision.layer === DOMAIN_PATH_FILTER_LAYER)).toBe(true);
  });

  it("walked scope includes every git ignore source when no-ignore is set", async () => {
    const [nestedDirectory] = distinctPrefixedTrackedPaths(1).map((path) => pathPrefix(path));
    const nestedPattern = ignoredPattern();
    const nestedIgnored = `${nestedDirectory}/${nestedPattern}`;
    const infoIgnored = ignoredPattern();
    const globalIgnored = ignoredPattern();
    const env = await createInMemoryScopeResolverEnv({
      gitignored: [nestedIgnored],
      infoExcluded: [infoIgnored],
      globalExcluded: [globalIgnored],
    });

    const result = await resolveScope(
      env.productDir,
      {
        walkRoot: env.productDir,
        overrides: {
          noIgnore: true,
          noIgnoreVcs: false,
          ignoreFile: undefined,
        },
      },
      resolverConfig,
      env.deps,
    );

    expect(result.appliedOverrides.noIgnore).toBe(true);
    for (const includedPath of [nestedIgnored, infoIgnored, globalIgnored]) {
      const entry = result.included.find((candidate) => candidate.path === includedPath);
      expect(entry).toBeDefined();
      expect(entry!.decisionTrail.some((decision) => decision.layer === GIT_TRACKING_LAYER)).toBe(false);
    }
  });

  it("tool arguments reference only the resolved excluded set in the tool's native flag syntax", async () => {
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

    const toolFlag = TOOL_DEFAULT_FLAGS[testTool];
    const adapterConfig: ToolAdaptersConfig = { [testTool]: { ignoreFlag: toolFlag } };
    const args = toToolArguments(result, testTool, adapterConfig);

    const excludedPaths = new Set(result.excluded.map((e) => e.path));
    const outputPaths = new Set<string>();
    for (let i = 0; i < args.length; i += 1) {
      if (args[i] === toolFlag) {
        const path = args[i + 1];
        if (path !== undefined) {
          outputPaths.add(path);
        }
      }
    }

    for (const path of outputPaths) {
      expect(excludedPaths.has(path), `"${path}" in args must be in excluded set`).toBe(true);
    }
    for (const path of excludedPaths) {
      expect(outputPaths.has(path), `"${path}" from excluded must appear in args`).toBe(true);
    }
  });

  it("file-inclusion scope and tool values resolve through the config descriptor", async () => {
    const generated = sampleConfigValue(CONFIG_GENERATOR.fileInclusionOverride());

    await withInMemoryConfig(generated.config, async ({ resolveConfig }) => {
      const result = await resolveConfig([fileInclusionConfigDescriptor]);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value[FILE_INCLUSION_SECTION]).toEqual(generated.expected);
      }
    });
  });

  it("file-inclusion tool overrides default missing adapter fields from the registered tool", async () => {
    const generated = sampleConfigValue(CONFIG_GENERATOR.fileInclusionPartialToolOverride());

    await withInMemoryConfig(generated.config, async ({ resolveConfig }) => {
      const result = await resolveConfig([fileInclusionConfigDescriptor]);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value[FILE_INCLUSION_SECTION]).toEqual(generated.expected);
      }
    });
  });

  it("file-inclusion rejects unknown tool override names", async () => {
    const generated = sampleConfigValue(CONFIG_GENERATOR.fileInclusionUnknownToolOverride());

    await withInMemoryConfig(generated.config, async ({ resolveConfig }) => {
      const result = await resolveConfig([fileInclusionConfigDescriptor]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain(generated.toolName);
      }
    });
  });

  it("file-inclusion rejects an explicit null value for the scope section", async () => {
    await withInMemoryConfig(
      { [FILE_INCLUSION_SECTION]: { [FILE_INCLUSION_CONFIG_FIELDS.SCOPE]: null } },
      async ({ resolveConfig }) => {
        const result = await resolveConfig([fileInclusionConfigDescriptor]);

        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error).toContain(`${FILE_INCLUSION_SECTION}.${FILE_INCLUSION_CONFIG_FIELDS.SCOPE}`);
        }
      },
    );
  });

  it("file-inclusion rejects an explicit null value for the tools section", async () => {
    await withInMemoryConfig(
      { [FILE_INCLUSION_SECTION]: { [FILE_INCLUSION_CONFIG_FIELDS.TOOLS]: null } },
      async ({ resolveConfig }) => {
        const result = await resolveConfig([fileInclusionConfigDescriptor]);

        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.error).toContain(`${FILE_INCLUSION_SECTION}.${FILE_INCLUSION_CONFIG_FIELDS.TOOLS}`);
        }
      },
    );
  });
});

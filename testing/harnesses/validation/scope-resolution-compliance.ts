import { basename, dirname, join, relative } from "node:path";

import { describe, expect, it } from "vitest";
import { stringify } from "yaml";

import { VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import {
  TYPESCRIPT_TOOL_DISCOVERY,
  TYPESCRIPT_VALIDATION_MESSAGES,
  typescriptCommand,
  type TypeScriptCommandDeps,
} from "@/commands/validation/typescript";
import {
  VALIDATION_PATH_TOOL_SUBSECTIONS,
  VALIDATION_PATHS_SUBSECTION,
  validationConfigDescriptor,
} from "@/validation/config/descriptor";
import { validationPathFilterForTool } from "@/validation/config/path-filter";
import {
  constrainTypeScriptScopeToExplicitTargets,
  EXPLICIT_TYPESCRIPT_SCOPE_TARGET_KIND,
  getTypeScriptScope,
  pathPassesTypeScriptScope,
  resolveTypeScriptValidationScope,
  TEMPORARY_TSCONFIG_PARENT_SEGMENTS,
  TSCONFIG_FILES,
  TYPESCRIPT_FALLBACK_INCLUDE_PATTERNS,
  TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX,
  typeScriptScopePatternTargetsTypeScriptSource,
} from "@/validation/config/scope";
import { detectTypeScript, TOOL_DISCOVERY } from "@/validation/discovery";
import {
  CIRCULAR_DEPS_KEYS,
  type CircularDependencyGraphRunner,
  type CircularDeps,
  DEPENDENCY_CRUISER_MODULE_SYSTEMS,
  DEPENDENCY_CRUISER_PACKAGE_EXCLUDE_PATTERN,
  DEPENDENCY_CRUISER_PATH_PREFIX_PATTERN,
  DEPENDENCY_CRUISER_TRAILING_RECURSIVE_GLOB_PATTERN,
  DEPENDENCY_CRUISER_TS_PRE_COMPILATION_DEPS,
  DEPENDENCY_CRUISER_TYPESCRIPT_RESOLVE_EXTENSIONS,
  DEPENDENCY_CRUISER_TYPESCRIPT_SOURCE_GLOB_SUFFIXES,
  DEPENDENCY_CRUISER_TYPESCRIPT_SOURCE_PATTERN,
  validateCircularDependencies,
} from "@/validation/steps/circular";
import { KNIP_COMMAND_TOKENS, type KnipDeps, validateKnip } from "@/validation/steps/knip";
import { type TypeScriptDeps, validateTypeScript } from "@/validation/steps/typescript";
import { VALIDATION_SCOPES } from "@/validation/types";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { type LiteralFixtureEnv, withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";

function createInMemoryTypeScriptDeps(
  options: {
    readonly existsSync?: TypeScriptDeps["existsSync"];
    readonly onWrite?: (path: string, data: string) => void;
  } = {},
): TypeScriptDeps {
  let tempSeq = 0;
  return {
    mkdtemp: (async (prefix: string) => `${prefix}${++tempSeq}`) as unknown as TypeScriptDeps["mkdtemp"],
    mkdirSync: () => undefined,
    writeFileSync: (path, data) => {
      options.onWrite?.(path.toString(), data.toString());
    },
    rmSync: () => undefined,
    existsSync: options.existsSync ?? (() => false),
  };
}

function createRootRecordingDeps(
  productDir: string,
  checkedPaths: string[],
): TypeScriptDeps {
  return createInMemoryTypeScriptDeps({
    existsSync: (path) => {
      const checkedPath = path.toString();
      checkedPaths.push(checkedPath);
      return checkedPath.startsWith(productDir);
    },
  });
}

function createDependencyGraphResult(): Awaited<ReturnType<CircularDependencyGraphRunner>> {
  return {
    output: {
      modules: [],
      summary: {
        error: 0,
        ignore: 0,
        info: 0,
        optionsUsed: {},
        totalCruised: 0,
        totalDependenciesCruised: 0,
        violations: [],
        warn: 0,
      },
    },
    exitCode: VALIDATION_EXIT_CODES.SUCCESS,
  };
}

function expectedDependencyCruiserSourcePatterns(directory: string): string[] {
  return DEPENDENCY_CRUISER_TYPESCRIPT_SOURCE_GLOB_SUFFIXES.map((suffix) => join(directory, suffix));
}

function expectedKnipDirectorySourcePatterns(directory: string): string[] {
  return TYPESCRIPT_FALLBACK_INCLUDE_PATTERNS.map((pattern) => join(directory, pattern));
}

interface RecordingKnipDepsContext {
  readonly writtenConfigs: string[];
  readonly writtenConfigPaths: string[];
  readonly deps: KnipDeps;
}

interface RecordingTypeScriptDepsContext {
  readonly writtenConfigs: string[];
  readonly writtenConfigPaths: string[];
  readonly deps: TypeScriptDeps;
}

function createRecordingKnipDeps(): RecordingKnipDepsContext {
  const writtenConfigs: string[] = [];
  const writtenConfigPaths: string[] = [];
  let tempSeq = 0;
  return {
    writtenConfigs,
    writtenConfigPaths,
    deps: {
      existsSync: () => false,
      mkdir: async () => undefined,
      mkdtemp: (async (prefix: string) => `${prefix}${++tempSeq}`) as unknown as KnipDeps["mkdtemp"],
      rm: async () => {},
      writeFile: async (path, data) => {
        writtenConfigPaths.push(path.toString());
        writtenConfigs.push(data.toString());
      },
    },
  };
}

function createRecordingTypeScriptDeps(): RecordingTypeScriptDepsContext {
  const writtenConfigs: string[] = [];
  const writtenConfigPaths: string[] = [];
  return {
    writtenConfigs,
    writtenConfigPaths,
    deps: createInMemoryTypeScriptDeps({
      onWrite: (path, data) => {
        writtenConfigPaths.push(path);
        writtenConfigs.push(data);
      },
    }),
  };
}

function expectTemporaryConfigPathInsideNodeModules(
  productDir: string,
  configPath: string | undefined,
): void {
  expect(configPath?.startsWith(join(productDir, "node_modules"))).toBe(true);
  expect(
    configPath?.startsWith(
      join(productDir, ...TEMPORARY_TSCONFIG_PARENT_SEGMENTS),
    ),
  ).toBe(true);
}

async function withCleanTypeScriptProject(
  callback: (env: LiteralFixtureEnv) => Promise<void>,
): Promise<void> {
  await withLiteralFixtureEnv({}, async (env) => {
    await env.writeRaw(
      TSCONFIG_FILES.full,
      JSON.stringify({
        compilerOptions: {
          target: "ES2020",
          module: "commonjs",
          strict: true,
        },
        include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
      }),
    );
    await env.writeRaw(
      join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
      "export const clean = true;\n",
    );
    await callback(env);
  });
}

function createInMemoryTypeScriptCommandDeps(
  env: LiteralFixtureEnv,
  runner: RecordingSpawnOptionsRunner,
  tsDeps: TypeScriptDeps,
): TypeScriptCommandDeps {
  const toolPath = join(env.productDir, ...TYPESCRIPT_TOOL_DISCOVERY.PRODUCT_EXECUTABLE_SEGMENTS);
  return {
    detectTypeScript: (dir) => detectTypeScript(dir, env.languageDetectionDeps),
    discoverTool: async (tool) => ({
      found: true,
      location: { tool, path: toolPath, source: TOOL_DISCOVERY.SOURCES.PROJECT },
    }),
    validateTypeScript: (context, options) => validateTypeScript(context, { ...options, runner, deps: tsDeps }),
    files: env.files,
    scopeDeps: env.scopeDeps,
  };
}

type TypeScriptValidationRequest = Parameters<typeof validateTypeScript>[0];

interface ProductDirValidationRun {
  readonly productDir: string;
  readonly checkedPaths: readonly string[];
  readonly runner: RecordingSpawnOptionsRunner;
  readonly result: Awaited<ReturnType<typeof validateTypeScript>>;
}

async function runTypeScriptValidationFromProductDir(
  request: Omit<TypeScriptValidationRequest, "productDir">,
): Promise<ProductDirValidationRun> {
  return await withLiteralFixtureEnv({}, async (env) => {
    const runner = new RecordingSpawnOptionsRunner();
    const checkedPaths: string[] = [];
    const deps = createRootRecordingDeps(env.productDir, checkedPaths);

    const result = await validateTypeScript(
      { ...request, productDir: env.productDir },
      { runner, deps },
    );

    return { productDir: env.productDir, checkedPaths, runner, result };
  });
}

interface TemporaryTypeScriptConfigRun {
  readonly productDir: string;
  readonly writtenConfigs: readonly string[];
  readonly writtenConfigPaths: readonly string[];
  readonly result: Awaited<ReturnType<typeof validateTypeScript>>;
}

async function runTypeScriptValidationWithRecordedConfig(
  request: Omit<TypeScriptValidationRequest, "productDir">,
): Promise<TemporaryTypeScriptConfigRun> {
  return await withLiteralFixtureEnv({}, async (env) => {
    const runner = new RecordingSpawnOptionsRunner();
    const { deps, writtenConfigs, writtenConfigPaths } = createRecordingTypeScriptDeps();

    const result = await validateTypeScript(
      { ...request, productDir: env.productDir },
      { runner, deps },
    );

    return { productDir: env.productDir, writtenConfigs, writtenConfigPaths, result };
  });
}

const narrowSourceDirectory = join(
  VALIDATION_PIPELINE_DATA.sourceDirectoryName,
  VALIDATION_PIPELINE_DATA.narrowSourceDirectoryName,
);
const deepSourceDirectory = join(
  narrowSourceDirectory,
  VALIDATION_PIPELINE_DATA.deepSourceDirectoryName,
  VALIDATION_PIPELINE_DATA.nestedSourceDirectoryName,
);
const topLevelSourceFile = join(
  VALIDATION_PIPELINE_DATA.sourceDirectoryName,
  VALIDATION_PIPELINE_DATA.cleanSourceFileName,
);
const nestedSourceFile = join(
  narrowSourceDirectory,
  VALIDATION_PIPELINE_DATA.cleanSourceFileName,
);
const deepSourceFile = join(
  deepSourceDirectory,
  VALIDATION_PIPELINE_DATA.cleanSourceFileName,
);
const extensionlessNestedPath = join(
  VALIDATION_PIPELINE_DATA.sourceDirectoryName,
  VALIDATION_PIPELINE_DATA.extensionlessSourceFileName,
);

describe("ALWAYS: TypeScript scope resolution uses the requested product directory", () => {
  it("discovers TypeScript directories under the requested product directory", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(VALIDATION_PIPELINE_DATA.scopeResolutionSourceFile, "");

      const scope = getTypeScriptScope(VALIDATION_SCOPES.FULL, env.productDir, env.scopeDeps);

      expect(scope.directories).toContain(VALIDATION_PIPELINE_DATA.scopeResolutionDirectoryName);
    });
  });

  it("resolves array-based TypeScript config extends without crashing", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
        "",
      );
      await env.writeRaw(
        "base-includes.json",
        JSON.stringify({
          exclude: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
          include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
        }),
      );
      await env.writeRaw(
        "base-excludes.json",
        JSON.stringify({
          exclude: [VALIDATION_PIPELINE_DATA.productionScopeExcludePattern],
        }),
      );
      await env.writeRaw(
        TSCONFIG_FILES.production,
        JSON.stringify({
          extends: ["./base-includes.json", "./base-excludes.json"],
        }),
      );

      const scope = getTypeScriptScope(VALIDATION_SCOPES.PRODUCTION, env.productDir, env.scopeDeps);

      expect(scope.filePatterns).toEqual([VALIDATION_PIPELINE_DATA.productionScopeFilePattern]);
      expect(scope.excludePatterns).toEqual([VALIDATION_PIPELINE_DATA.productionScopeExcludePattern]);
    });
  });

  it("filters TypeScript include patterns whose target is absent or wholly excluded", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
        "",
      );
      await env.writeRaw(
        TSCONFIG_FILES.production,
        JSON.stringify({
          include: [
            VALIDATION_PIPELINE_DATA.productionScopeFilePattern,
            VALIDATION_PIPELINE_DATA.absentScopeFilePattern,
            VALIDATION_PIPELINE_DATA.productionScopeExcludePattern,
          ],
          exclude: [VALIDATION_PIPELINE_DATA.productionScopeExcludePattern],
        }),
      );

      const scope = getTypeScriptScope(VALIDATION_SCOPES.PRODUCTION, env.productDir, env.scopeDeps);

      expect(scope.filePatterns).toEqual([VALIDATION_PIPELINE_DATA.productionScopeFilePattern]);
    });
  });

  it("ignores non-TypeScript include patterns when resolving TypeScript scope", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.markdownOnlyFileName),
        "",
      );
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({
          include: [VALIDATION_PIPELINE_DATA.recursiveMarkdownSourceFilePattern],
        }),
      );

      const scope = getTypeScriptScope(VALIDATION_SCOPES.FULL, env.productDir, env.scopeDeps);

      expect(scope.directories).toEqual([]);
      expect(scope.filePatterns).toEqual([]);
    });
  });

  it("classifies TypeScript source include patterns without widening extensionless files", () => {
    expect(typeScriptScopePatternTargetsTypeScriptSource(VALIDATION_PIPELINE_DATA.sourceDirectoryName)).toBe(false);
    expect(typeScriptScopePatternTargetsTypeScriptSource(VALIDATION_PIPELINE_DATA.productionScopeFilePattern)).toBe(
      true,
    );
    expect(typeScriptScopePatternTargetsTypeScriptSource(VALIDATION_PIPELINE_DATA.typeScriptOnlySourceFilePattern))
      .toBe(true);
    expect(typeScriptScopePatternTargetsTypeScriptSource(topLevelSourceFile)).toBe(true);
    expect(typeScriptScopePatternTargetsTypeScriptSource(extensionlessNestedPath)).toBe(false);
    expect(
      typeScriptScopePatternTargetsTypeScriptSource(`**/${VALIDATION_PIPELINE_DATA.extensionlessSourceFileName}`),
    ).toBe(false);
    expect(typeScriptScopePatternTargetsTypeScriptSource(VALIDATION_PIPELINE_DATA.recursiveMarkdownSourceFilePattern))
      .toBe(false);
  });

  it("keeps literal nested directory includes scoped to their TypeScript subtree", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(nestedSourceFile, "");
      await env.writeRaw(topLevelSourceFile, "");
      await env.writeRaw(TSCONFIG_FILES.full, JSON.stringify({ include: [narrowSourceDirectory] }));

      const scope = getTypeScriptScope(VALIDATION_SCOPES.FULL, env.productDir, env.scopeDeps);

      expect(scope.filePatterns).toEqual([
        `${narrowSourceDirectory}${TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX}`,
      ]);
      expect(pathPassesTypeScriptScope(nestedSourceFile, scope)).toBe(true);
      expect(pathPassesTypeScriptScope(topLevelSourceFile, scope)).toBe(false);
    });
  });

  it("keeps literal directory includes recursive without probing subtree depth", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(deepSourceFile, "");
      await env.writeRaw(TSCONFIG_FILES.full, JSON.stringify({ include: [narrowSourceDirectory] }));

      const scope = getTypeScriptScope(VALIDATION_SCOPES.FULL, env.productDir, env.scopeDeps);

      expect(scope.filePatterns).toEqual([
        `${narrowSourceDirectory}${TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX}`,
      ]);
      expect(pathPassesTypeScriptScope(deepSourceFile, scope)).toBe(true);
    });
  });

  it("keeps literal directory includes whose final segment has a TypeScript suffix", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const modernNamedDirectorySourceFile = join(
        VALIDATION_PIPELINE_DATA.modernSourceFileName,
        VALIDATION_PIPELINE_DATA.cleanSourceFileName,
      );
      await env.writeRaw(modernNamedDirectorySourceFile, "");
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({
          include: [VALIDATION_PIPELINE_DATA.modernSourceFileName],
        }),
      );

      const scope = getTypeScriptScope(VALIDATION_SCOPES.FULL, env.productDir, env.scopeDeps);

      expect(scope.filePatterns).toEqual([
        `${VALIDATION_PIPELINE_DATA.modernSourceFileName}${TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX}`,
      ]);
      expect(pathPassesTypeScriptScope(modernNamedDirectorySourceFile, scope)).toBe(true);
    });
  });

  it("does not widen scope for dotless literal file includes", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(extensionlessNestedPath, "");
      await env.writeRaw(TSCONFIG_FILES.full, JSON.stringify({ include: [extensionlessNestedPath] }));

      const scope = getTypeScriptScope(VALIDATION_SCOPES.FULL, env.productDir, env.scopeDeps);

      expect(scope.directories).toEqual([]);
      expect(scope.filePatterns).toEqual([]);
    });
  });

  it("uses fallback TypeScript config patterns that include modern module files", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.modernSourceFileName),
        "",
      );

      const scope = getTypeScriptScope(VALIDATION_SCOPES.FULL, env.productDir, {
        ...env.scopeDeps,
        readFileSync: () => {
          throw new Error("unreadable fixture tsconfig");
        },
      });

      expect(scope.directories).toEqual([VALIDATION_PIPELINE_DATA.sourceDirectoryName]);
      expect(scope.filePatterns).toEqual([...TYPESCRIPT_FALLBACK_INCLUDE_PATTERNS]);
    });
  });

  it.each(VALIDATION_PIPELINE_DATA.extensionSpecificExcludeScenarios)(
    "ignores directories whose only TypeScript source matches $excludePattern",
    async ({ excludePattern, sourceFileName }) => {
      const excludedSourceFile = join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, sourceFileName);
      await withLiteralFixtureEnv({}, async (env) => {
        await env.writeRaw(excludedSourceFile, "");
        await env.writeRaw(TSCONFIG_FILES.full, JSON.stringify({ exclude: [excludePattern] }));

        const scope = getTypeScriptScope(VALIDATION_SCOPES.FULL, env.productDir, env.scopeDeps);

        expect(scope.directories).not.toContain(VALIDATION_PIPELINE_DATA.sourceDirectoryName);
        expect(pathPassesTypeScriptScope(excludedSourceFile, scope)).toBe(false);
      });
    },
  );

  it("keeps directories that contain TypeScript sources not matched by an extension-specific exclude", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const excludedSourceFile = join(
        VALIDATION_PIPELINE_DATA.sourceDirectoryName,
        VALIDATION_PIPELINE_DATA.typeScriptJsxSourceFileName,
      );
      await env.writeRaw(excludedSourceFile, "");
      await env.writeRaw(topLevelSourceFile, "");
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({
          exclude: [VALIDATION_PIPELINE_DATA.typeScriptJsxSourceFilePattern],
        }),
      );

      const scope = getTypeScriptScope(VALIDATION_SCOPES.FULL, env.productDir, env.scopeDeps);

      expect(scope.directories).toContain(VALIDATION_PIPELINE_DATA.sourceDirectoryName);
      expect(pathPassesTypeScriptScope(excludedSourceFile, scope)).toBe(false);
      expect(pathPassesTypeScriptScope(topLevelSourceFile, scope)).toBe(true);
    });
  });

  it("does not discover directories outside explicit TypeScript include patterns", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
        "",
      );
      await env.writeRaw(
        join(
          VALIDATION_PIPELINE_DATA.testDirectoryName,
          basename(sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath())),
        ),
        "",
      );
      await env.writeRaw(
        TSCONFIG_FILES.production,
        JSON.stringify({
          include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
        }),
      );

      const scope = getTypeScriptScope(VALIDATION_SCOPES.PRODUCTION, env.productDir, env.scopeDeps);

      expect(scope.directories).toEqual([VALIDATION_PIPELINE_DATA.sourceDirectoryName]);
    });
  });

  it("keeps catch-all TypeScript include globs from narrowing top-level discovery", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
        "",
      );
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.scriptSourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
        "",
      );
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({
          include: [
            VALIDATION_PIPELINE_DATA.typeScriptOnlySourceFilePattern,
            ...TYPESCRIPT_FALLBACK_INCLUDE_PATTERNS,
          ],
        }),
      );

      const scope = getTypeScriptScope(VALIDATION_SCOPES.FULL, env.productDir, env.scopeDeps);

      expect(scope.directories).toEqual([
        VALIDATION_PIPELINE_DATA.scriptSourceDirectoryName,
        VALIDATION_PIPELINE_DATA.sourceDirectoryName,
      ]);
    });
  });

  it("lets child TypeScript exclude replace inherited excludes", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
        "",
      );
      await env.writeRaw(
        "base-excludes.json",
        JSON.stringify({
          exclude: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
        }),
      );
      await env.writeRaw(
        TSCONFIG_FILES.production,
        JSON.stringify({
          extends: "./base-excludes.json",
          include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
          exclude: [VALIDATION_PIPELINE_DATA.productionScopeExcludePattern],
        }),
      );

      const scope = getTypeScriptScope(VALIDATION_SCOPES.PRODUCTION, env.productDir, env.scopeDeps);

      expect(scope.filePatterns).toEqual([VALIDATION_PIPELINE_DATA.productionScopeFilePattern]);
      expect(scope.excludePatterns).toEqual([VALIDATION_PIPELINE_DATA.productionScopeExcludePattern]);
    });
  });

  it("runs TypeScript validation from the requested product directory", async () => {
    const { checkedPaths, productDir, result, runner } = await runTypeScriptValidationFromProductDir({
      scope: VALIDATION_SCOPES.FULL,
    });

    expect(result.success).toBe(true);
    expect(checkedPaths.every((path) => path.startsWith(productDir))).toBe(true);
    expect(runner.commands.every((command) => command.startsWith(productDir))).toBe(true);
    expect(runner.options.every((options) => options.cwd === productDir)).toBe(true);
  });

  it("runs file-scoped TypeScript validation from the requested product directory", async () => {
    const { checkedPaths, productDir, result, runner } = await runTypeScriptValidationFromProductDir({
      scope: VALIDATION_SCOPES.FULL,
      files: [VALIDATION_PIPELINE_DATA.scopeResolutionSourceFile],
    });

    expect(result.success).toBe(true);
    expect(checkedPaths.every((path) => path.startsWith(productDir))).toBe(true);
    expect(runner.commands.every((command) => command.startsWith(productDir))).toBe(true);
    expect(runner.options.every((options) => options.cwd === productDir)).toBe(true);
  });

  it("runs config-filtered TypeScript validation through a scoped temporary config", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const runner = new RecordingSpawnOptionsRunner();
      const { deps, writtenConfigs, writtenConfigPaths } = createRecordingTypeScriptDeps();

      const result = await validateTypeScript(
        {
          scope: VALIDATION_SCOPES.FULL,
          productDir: env.productDir,
          scopeConfig: {
            directories: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
            filePatterns: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
            excludePatterns: [VALIDATION_PIPELINE_DATA.productionScopeExcludePattern],
            filteredByValidationPaths: true,
          },
        },
        { runner, deps },
      );

      expect(result.success).toBe(true);
      expect(runner.options.every((options) => options.cwd === env.productDir)).toBe(true);
      expect(writtenConfigs).toHaveLength(1);
      const writtenConfig = JSON.parse(writtenConfigs[0] ?? "{}");
      const configRelativePath = (pattern: string): string =>
        relative(dirname(writtenConfigPaths[0] ?? ""), join(env.productDir, pattern));
      expect(writtenConfig).toMatchObject({
        extends: join(env.productDir, TSCONFIG_FILES.full),
        include: [configRelativePath(VALIDATION_PIPELINE_DATA.productionScopeFilePattern)],
        exclude: [configRelativePath(VALIDATION_PIPELINE_DATA.productionScopeExcludePattern)],
      });
      expect(writtenConfig.compilerOptions).toEqual({ noEmit: true });
    });
  });

  it("skips config-filtered TypeScript validation when validation paths match no targets", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const runner = new RecordingSpawnOptionsRunner();

      const result = await validateTypeScript(
        {
          scope: VALIDATION_SCOPES.FULL,
          productDir: env.productDir,
          scopeConfig: {
            directories: [],
            filePatterns: [],
            excludePatterns: [],
            filteredByValidationPaths: true,
            filteredByValidationPathIncludes: true,
            filteredByValidationPathNoMatches: true,
          },
        },
        { runner, deps: createInMemoryTypeScriptDeps() },
      );

      expect(result.success).toBe(true);
      expect(result.skipped).toBe(true);
      expect(runner.commands).toEqual([]);
    });
  });

  it("preserves file-scoped TypeScript validation through validation paths", async () => {
    const testFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.testFilePath());
    await withLiteralFixtureEnv(
      {
        [validationConfigDescriptor.section]: {
          [VALIDATION_PATHS_SUBSECTION]: {
            include: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
          },
        },
      },
      async (env) => {
        await env.writeRaw(
          TSCONFIG_FILES.full,
          JSON.stringify({
            include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern, testFilePath],
          }),
        );
        await env.writeRaw(testFilePath, "expect(true).toBe(true);\n");
        const scopeConfig = resolveTypeScriptValidationScope({
          productDir: env.productDir,
          scope: VALIDATION_SCOPES.FULL,
          paths: [testFilePath],
          validationPathFilter: validationPathFilterForTool(
            { include: [VALIDATION_PIPELINE_DATA.sourceDirectoryName] },
            VALIDATION_PATH_TOOL_SUBSECTIONS.TYPESCRIPT,
          ),
          markExplicitPathsAsValidationFilter: true,
        }, env.scopeDeps);

        expect(scopeConfig.filteredByValidationPathNoMatches).not.toBe(true);
        expect(scopeConfig.filePatterns).toContain(testFilePath);
      },
    );
  });

  it("expands TypeScript directory path operands through a scoped temporary config", async () => {
    await withCleanTypeScriptProject(async (env) => {
      const runner = new RecordingSpawnOptionsRunner();
      const { deps, writtenConfigs, writtenConfigPaths } = createRecordingTypeScriptDeps();

      const result = await typescriptCommand(
        { cwd: env.productDir, files: [VALIDATION_PIPELINE_DATA.sourceDirectoryName] },
        createInMemoryTypeScriptCommandDeps(env, runner, deps),
      );

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.output).toBe(TYPESCRIPT_VALIDATION_MESSAGES.SUCCESS);
      expect(writtenConfigs).toHaveLength(1);
      expectTemporaryConfigPathInsideNodeModules(env.productDir, writtenConfigPaths[0]);
      const writtenConfig = JSON.parse(writtenConfigs[0] ?? "{}") as { include?: string[] };
      expect(writtenConfig.include).toEqual([
        relative(
          dirname(writtenConfigPaths[0] ?? ""),
          join(env.productDir, VALIDATION_PIPELINE_DATA.productionScopeFilePattern),
        ),
      ]);
    });
  });

  it("preserves TypeScript root directory operands through validation include paths", async () => {
    await withCleanTypeScriptProject(async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.secondarySourceDirectoryName, VALIDATION_PIPELINE_DATA.secondarySourceFileName),
        VALIDATION_PIPELINE_DATA.secondaryTypeErrorSourceContent,
      );
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({
          include: [
            `${VALIDATION_PIPELINE_DATA.sourceDirectoryName}${TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX}`,
            `${VALIDATION_PIPELINE_DATA.secondarySourceDirectoryName}${TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX}`,
          ],
        }),
      );
      await env.writeRaw(
        VALIDATION_PIPELINE_DATA.validationConfigFilename,
        stringify({
          validation: {
            paths: { include: [VALIDATION_PIPELINE_DATA.sourceDirectoryName] },
          },
        }),
      );
      const runner = new RecordingSpawnOptionsRunner();
      const { deps, writtenConfigs, writtenConfigPaths } = createRecordingTypeScriptDeps();

      const result = await typescriptCommand(
        { cwd: env.productDir, files: ["."] },
        createInMemoryTypeScriptCommandDeps(env, runner, deps),
      );

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      const writtenConfig = JSON.parse(writtenConfigs[0] ?? "{}") as { include?: string[] };
      expect(writtenConfig.include).toContain(
        relative(
          dirname(writtenConfigPaths[0] ?? ""),
          join(
            env.productDir,
            `${VALIDATION_PIPELINE_DATA.secondarySourceDirectoryName}${TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX}`,
          ),
        ),
      );
    });
  });

  it("intersects TypeScript directory operands with validation include paths", async () => {
    await withCleanTypeScriptProject(async (env) => {
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.secondarySourceDirectoryName, VALIDATION_PIPELINE_DATA.secondarySourceFileName),
        VALIDATION_PIPELINE_DATA.secondarySourceContent,
      );
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({
          include: [
            `${VALIDATION_PIPELINE_DATA.sourceDirectoryName}${TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX}`,
            `${VALIDATION_PIPELINE_DATA.secondarySourceDirectoryName}${TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX}`,
          ],
        }),
      );

      const scopeConfig = resolveTypeScriptValidationScope({
        productDir: env.productDir,
        scope: VALIDATION_SCOPES.FULL,
        paths: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
        validationPathFilter: validationPathFilterForTool(
          {
            include: [
              VALIDATION_PIPELINE_DATA.sourceDirectoryName,
              VALIDATION_PIPELINE_DATA.secondarySourceDirectoryName,
            ],
          },
          VALIDATION_PATH_TOOL_SUBSECTIONS.TYPESCRIPT,
        ),
        markExplicitPathsAsValidationFilter: true,
      }, env.scopeDeps);

      expect(scopeConfig.filteredByValidationPathNoMatches).not.toBe(true);
      expect(scopeConfig.filePatterns.length + scopeConfig.directories.length).toBeGreaterThan(0);
      expect(scopeConfig.filePatterns.join("\n")).not.toContain(
        VALIDATION_PIPELINE_DATA.secondarySourceDirectoryName,
      );
      expect(scopeConfig.directories).not.toContain(VALIDATION_PIPELINE_DATA.secondarySourceDirectoryName);
    });
  });

  it("preserves TypeScript descendants below directory path operands through validation excludes", async () => {
    await withCleanTypeScriptProject(async (env) => {
      const excludedPath =
        `${VALIDATION_PIPELINE_DATA.sourceDirectoryName}/${VALIDATION_PIPELINE_DATA.excludedSourceDirectoryName}`;
      await env.writeRaw(
        join(excludedPath, VALIDATION_PIPELINE_DATA.excludedSourceFileName),
        VALIDATION_PIPELINE_DATA.secondaryTypeErrorSourceContent,
      );
      await env.writeRaw(
        VALIDATION_PIPELINE_DATA.validationConfigFilename,
        stringify({
          validation: {
            paths: {
              include: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
              exclude: [excludedPath],
            },
          },
        }),
      );
      const runner = new RecordingSpawnOptionsRunner();
      const { deps, writtenConfigs } = createRecordingTypeScriptDeps();

      const result = await typescriptCommand(
        { cwd: env.productDir, files: [VALIDATION_PIPELINE_DATA.sourceDirectoryName] },
        createInMemoryTypeScriptCommandDeps(env, runner, deps),
      );

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      const writtenConfig = JSON.parse(writtenConfigs[0] ?? "{}") as { exclude?: string[] };
      expect(writtenConfig.exclude ?? []).toEqual([]);
    });
  });

  it("bypasses nested validation includes for explicit TypeScript directory operands", async () => {
    await withCleanTypeScriptProject(async (env) => {
      const narrowedPath =
        `${VALIDATION_PIPELINE_DATA.sourceDirectoryName}/${VALIDATION_PIPELINE_DATA.narrowedSourceDirectoryName}`;
      await env.writeRaw(
        join(narrowedPath, VALIDATION_PIPELINE_DATA.narrowedSourceFileName),
        VALIDATION_PIPELINE_DATA.secondaryTypeErrorSourceContent,
      );
      await env.writeRaw(
        VALIDATION_PIPELINE_DATA.validationConfigFilename,
        stringify({
          validation: {
            paths: { include: [narrowedPath] },
          },
        }),
      );

      const scopeConfig = resolveTypeScriptValidationScope({
        productDir: env.productDir,
        scope: VALIDATION_SCOPES.FULL,
        paths: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
        validationPathFilter: validationPathFilterForTool(
          { include: [narrowedPath] },
          VALIDATION_PATH_TOOL_SUBSECTIONS.TYPESCRIPT,
        ),
        markExplicitPathsAsValidationFilter: true,
      }, env.scopeDeps);

      expect(scopeConfig.filePatterns).toContain(
        `${VALIDATION_PIPELINE_DATA.sourceDirectoryName}${TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX}`,
      );
      expect(scopeConfig.filePatterns).not.toContain(
        `${narrowedPath}${TYPESCRIPT_SCOPE_DIRECTORY_PATTERN_SUFFIX}`,
      );
    });
  });

  it("does not expand TypeScript validation scope to include paths outside tsconfig scope", async () => {
    const testFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.testFilePath());
    await withLiteralFixtureEnv(
      {
        [validationConfigDescriptor.section]: {
          [VALIDATION_PATHS_SUBSECTION]: { include: [testFilePath] },
        },
      },
      async (env) => {
        await env.writeRaw(
          TSCONFIG_FILES.full,
          JSON.stringify({ include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern] }),
        );
        await env.writeRaw(VALIDATION_PIPELINE_DATA.scopeResolutionSourceFile, "");
        const runner = new RecordingSpawnOptionsRunner();

        const result = await typescriptCommand(
          { cwd: env.productDir },
          createInMemoryTypeScriptCommandDeps(env, runner, createInMemoryTypeScriptDeps()),
        );

        expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
        expect(result.output).toBe(TYPESCRIPT_VALIDATION_MESSAGES.NO_VALIDATION_PATH_TARGETS);
      },
    );
  });

  it("records explicit tool-scope misses separately from validation path misses", async () => {
    const testFilePath = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.testFilePath());
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({ include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern] }),
      );
      await env.writeRaw(testFilePath, "expect(true).toBe(true);\n");

      const scopeConfig = resolveTypeScriptValidationScope({
        productDir: env.productDir,
        scope: VALIDATION_SCOPES.FULL,
        paths: [testFilePath],
        validationPathFilter: validationPathFilterForTool(
          { include: [VALIDATION_PIPELINE_DATA.sourceDirectoryName] },
          VALIDATION_PATH_TOOL_SUBSECTIONS.TYPESCRIPT,
        ),
      }, env.scopeDeps);

      expect(scopeConfig.explicitPathNoMatches).toBe(true);
      expect(scopeConfig.filteredByValidationPaths).not.toBe(true);
      expect(scopeConfig.filteredByValidationPathIncludes).not.toBe(true);
      expect(scopeConfig.filteredByValidationPathNoMatches).not.toBe(true);
    });
  });

  it("requires explicit files to match TypeScript include patterns when directories are broader", () => {
    const scope = {
      directories: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
      filePatterns: [VALIDATION_PIPELINE_DATA.narrowProductionScopeFilePattern],
      excludePatterns: [],
    };

    expect(pathPassesTypeScriptScope(nestedSourceFile, scope)).toBe(true);
    expect(pathPassesTypeScriptScope(topLevelSourceFile, scope)).toBe(false);
  });

  it("preserves literal TypeScript file patterns covered by explicit directory targets", () => {
    const narrowedScope = constrainTypeScriptScopeToExplicitTargets(
      {
        directories: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
        filePatterns: [nestedSourceFile],
        excludePatterns: [],
      },
      [
        {
          kind: EXPLICIT_TYPESCRIPT_SCOPE_TARGET_KIND.DIRECTORY,
          path: narrowSourceDirectory,
        },
      ],
    );

    expect(narrowedScope).toEqual({
      directories: [narrowSourceDirectory],
      filePatterns: [nestedSourceFile],
      excludePatterns: [],
    });
  });

  it("runs config-filtered Knip validation through a scoped temporary config", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const runner = new RecordingSpawnOptionsRunner();
      const { deps, writtenConfigs, writtenConfigPaths } = createRecordingKnipDeps();

      const result = await validateKnip(
        {
          productDir: env.productDir,
          typescriptScope: {
            directories: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
            filePatterns: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
            excludePatterns: [VALIDATION_PIPELINE_DATA.productionScopeExcludePattern],
            filteredByValidationPaths: true,
          },
        },
        runner,
        deps,
      );

      expect(result.success).toBe(true);
      expect(runner.options.every((options) => options.cwd === env.productDir)).toBe(true);
      expect(runner.args[0]?.slice(0, 3)).toEqual([
        KNIP_COMMAND_TOKENS.COMMAND,
        KNIP_COMMAND_TOKENS.USE_TSCONFIG_FILES_FLAG,
        KNIP_COMMAND_TOKENS.TSCONFIG_FLAG,
      ]);
      expectTemporaryConfigPathInsideNodeModules(env.productDir, writtenConfigPaths[0]);
      expect(writtenConfigs).toHaveLength(1);
      expect(JSON.parse(writtenConfigs[0] ?? "{}")).toEqual({
        extends: join(env.productDir, TSCONFIG_FILES.full),
        include: [
          ...expectedKnipDirectorySourcePatterns(VALIDATION_PIPELINE_DATA.sourceDirectoryName)
            .map((pattern) => join(env.productDir, pattern)),
          join(env.productDir, VALIDATION_PIPELINE_DATA.productionScopeFilePattern),
        ],
        exclude: [join(env.productDir, VALIDATION_PIPELINE_DATA.productionScopeExcludePattern)],
      });
    });
  });

  it("cleans config-filtered Knip temporary config once when error and close both fire", async () => {
    const errorMessage = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    await withLiteralFixtureEnv({}, async (env) => {
      const runner = new RecordingSpawnOptionsRunner({
        script: { errorMessage, closeCode: VALIDATION_EXIT_CODES.FAILURE },
      });
      const cleanupTargets: string[] = [];
      let tempSeq = 0;
      const deps: KnipDeps = {
        existsSync: () => false,
        mkdir: async () => undefined,
        mkdtemp: (async (prefix: string) => `${prefix}${++tempSeq}`) as unknown as KnipDeps["mkdtemp"],
        rm: async (path) => {
          cleanupTargets.push(path.toString());
        },
        writeFile: async () => {},
      };

      const result = await validateKnip(
        {
          productDir: env.productDir,
          typescriptScope: {
            directories: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
            filePatterns: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
            excludePatterns: [VALIDATION_PIPELINE_DATA.productionScopeExcludePattern],
            filteredByValidationPaths: true,
          },
        },
        runner,
        deps,
      );

      expect(result).toEqual({ success: false, error: errorMessage });
      expect(cleanupTargets).toHaveLength(1);
      expect(runner.options.every((options) => options.cwd === env.productDir)).toBe(true);
    });
  });

  it("runs file-scoped Knip validation through a scoped temporary config", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const runner = new RecordingSpawnOptionsRunner();
      const { deps, writtenConfigs } = createRecordingKnipDeps();

      const result = await validateKnip(
        {
          productDir: env.productDir,
          typescriptScope: {
            directories: [],
            filePatterns: [VALIDATION_PIPELINE_DATA.scopeResolutionSourceFile],
            excludePatterns: [VALIDATION_PIPELINE_DATA.productionScopeExcludePattern],
            filteredByValidationPaths: true,
          },
        },
        runner,
        deps,
      );

      expect(result).toEqual({ success: true, output: "" });
      expect(runner.commands).toEqual([KNIP_COMMAND_TOKENS.NPX_COMMAND]);
      expect(runner.args).toEqual([
        [
          KNIP_COMMAND_TOKENS.COMMAND,
          KNIP_COMMAND_TOKENS.USE_TSCONFIG_FILES_FLAG,
          KNIP_COMMAND_TOKENS.TSCONFIG_FLAG,
          expect.stringContaining(TSCONFIG_FILES.full),
        ],
      ]);
      expect(JSON.parse(writtenConfigs[0] ?? "{}")).toEqual({
        extends: join(env.productDir, TSCONFIG_FILES.full),
        include: [join(env.productDir, VALIDATION_PIPELINE_DATA.scopeResolutionSourceFile)],
        exclude: [join(env.productDir, VALIDATION_PIPELINE_DATA.productionScopeExcludePattern)],
      });
    });
  });

  it("runs directory-scoped Knip validation with fallback patterns and retained literal file patterns", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const runner = new RecordingSpawnOptionsRunner();
      const { deps, writtenConfigs, writtenConfigPaths } = createRecordingKnipDeps();

      const result = await validateKnip(
        {
          productDir: env.productDir,
          typescriptScope: {
            directories: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
            filePatterns: [nestedSourceFile],
            excludePatterns: [],
            filteredByValidationPaths: true,
          },
        },
        runner,
        deps,
      );

      expect(result).toEqual({ success: true, output: "" });
      expectTemporaryConfigPathInsideNodeModules(env.productDir, writtenConfigPaths[0]);
      expect(JSON.parse(writtenConfigs[0] ?? "{}")).toEqual({
        extends: join(env.productDir, TSCONFIG_FILES.full),
        include: [
          ...expectedKnipDirectorySourcePatterns(VALIDATION_PIPELINE_DATA.sourceDirectoryName)
            .map((pattern) => join(env.productDir, pattern)),
          join(env.productDir, nestedSourceFile),
        ],
        exclude: [],
      });
    });
  });

  it("runs circular validation with project-root-anchored dependency-cruiser inputs", async () => {
    await withLiteralFixtureEnv({}, async (env) => {
      const tsconfigExcludePatternWithGlob = "dist+(cache)/**/*";
      const dependencyCruiserExcludePattern = [
        DEPENDENCY_CRUISER_PATH_PREFIX_PATTERN,
        String.raw`dist\+\(cache\)`,
        DEPENDENCY_CRUISER_TRAILING_RECURSIVE_GLOB_PATTERN,
      ].join("");
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({
          include: [VALIDATION_PIPELINE_DATA.scopeResolutionSourceFile],
        }),
      );
      await env.writeRaw(VALIDATION_PIPELINE_DATA.scopeResolutionSourceFile, "");
      const dependencyGraphCalls: Parameters<CircularDependencyGraphRunner>[] = [];
      const extractedTypeScriptConfigFiles: string[] = [];
      const deps: CircularDeps = {
        [CIRCULAR_DEPS_KEYS.DEPENDENCY_CRUISER]: async (...call) => {
          dependencyGraphCalls.push(call);
          return createDependencyGraphResult();
        },
        [CIRCULAR_DEPS_KEYS.EXTRACT_TYPESCRIPT_CONFIG]: (tsConfigFile) => {
          extractedTypeScriptConfigFiles.push(tsConfigFile);
          return { options: {}, fileNames: [], errors: [] };
        },
      };

      const result = await validateCircularDependencies(
        VALIDATION_SCOPES.FULL,
        {
          directories: [VALIDATION_PIPELINE_DATA.scopeResolutionDirectoryName],
          filePatterns: [],
          excludePatterns: [tsconfigExcludePatternWithGlob],
        },
        env.productDir,
        deps,
      );

      expect(result.success).toBe(true);
      expect(dependencyGraphCalls).toHaveLength(1);
      const [paths, config, resolveOptions, transpileOptions] = dependencyGraphCalls[0] ?? [];
      expect(paths).toEqual(
        expectedDependencyCruiserSourcePatterns(VALIDATION_PIPELINE_DATA.scopeResolutionDirectoryName),
      );
      expect(config?.baseDir).toBe(env.productDir);
      expect(config?.tsConfig?.fileName).toBe(join(env.productDir, TSCONFIG_FILES.full));
      expect(config?.tsPreCompilationDeps).toBe(DEPENDENCY_CRUISER_TS_PRE_COMPILATION_DEPS);
      expect(config?.moduleSystems).toEqual([...DEPENDENCY_CRUISER_MODULE_SYSTEMS]);
      expect(config?.includeOnly).toEqual({ path: DEPENDENCY_CRUISER_TYPESCRIPT_SOURCE_PATTERN });
      const dependencyCruiserSourceMatcher = new RegExp(DEPENDENCY_CRUISER_TYPESCRIPT_SOURCE_PATTERN, "u");
      expect(dependencyCruiserSourceMatcher.test(VALIDATION_PIPELINE_DATA.cleanSourceFileName)).toBe(true);
      expect(dependencyCruiserSourceMatcher.test(VALIDATION_PIPELINE_DATA.modernSourceFileName)).toBe(true);
      expect(dependencyCruiserSourceMatcher.test(VALIDATION_PIPELINE_DATA.commonjsSourceFileName)).toBe(true);
      expect(dependencyCruiserSourceMatcher.test(VALIDATION_PIPELINE_DATA.declarationSourceFileName)).toBe(false);
      expect(dependencyCruiserSourceMatcher.test(VALIDATION_PIPELINE_DATA.modernDeclarationSourceFileName)).toBe(false);
      expect(dependencyCruiserSourceMatcher.test(VALIDATION_PIPELINE_DATA.commonjsDeclarationSourceFileName)).toBe(
        false,
      );
      expect(config?.enhancedResolveOptions?.extensions).toEqual([
        ...DEPENDENCY_CRUISER_TYPESCRIPT_RESOLVE_EXTENSIONS,
      ]);
      expect(config?.exclude).toEqual({
        path: [
          DEPENDENCY_CRUISER_PACKAGE_EXCLUDE_PATTERN,
          dependencyCruiserExcludePattern,
        ],
      });
      expect(resolveOptions).toBeUndefined();
      expect(transpileOptions?.tsConfig).toBeDefined();
      expect(extractedTypeScriptConfigFiles).toEqual([join(env.productDir, TSCONFIG_FILES.full)]);
    });
  });
});

describe("ALWAYS: the temporary tsconfig reproduces the project's TypeScript resolution", () => {
  it("writes the scope-filtered temporary config inside the project's node_modules and fabricates no compiler options", async () => {
    const { productDir, result, writtenConfigs, writtenConfigPaths } = await runTypeScriptValidationWithRecordedConfig({
      scope: VALIDATION_SCOPES.FULL,
      scopeConfig: {
        directories: [VALIDATION_PIPELINE_DATA.sourceDirectoryName],
        filePatterns: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
        excludePatterns: [VALIDATION_PIPELINE_DATA.productionScopeExcludePattern],
        filteredByValidationPaths: true,
      },
    });

    expect(result.success).toBe(true);
    expect(writtenConfigPaths).toHaveLength(1);
    expectTemporaryConfigPathInsideNodeModules(productDir, writtenConfigPaths[0]);
    const writtenConfig = JSON.parse(writtenConfigs[0] ?? "{}");
    expect(writtenConfig.extends).toBe(join(productDir, TSCONFIG_FILES.full));
    expect(writtenConfig.compilerOptions).toEqual({ noEmit: true });
    expect(writtenConfig).not.toHaveProperty("typeRoots");
    expect(writtenConfig).not.toHaveProperty("types");
    expect(writtenConfig.compilerOptions).not.toHaveProperty("typeRoots");
    expect(writtenConfig.compilerOptions).not.toHaveProperty("types");
  });

  it("writes the file-specific temporary config inside the project's node_modules and fabricates no compiler options", async () => {
    const { productDir, result, writtenConfigs, writtenConfigPaths } = await runTypeScriptValidationWithRecordedConfig({
      scope: VALIDATION_SCOPES.FULL,
      files: [VALIDATION_PIPELINE_DATA.scopeResolutionSourceFile],
    });

    expect(result.success).toBe(true);
    expect(writtenConfigPaths).toHaveLength(1);
    expectTemporaryConfigPathInsideNodeModules(productDir, writtenConfigPaths[0]);
    const writtenConfig = JSON.parse(writtenConfigs[0] ?? "{}");
    expect(writtenConfig.extends).toBe(join(productDir, TSCONFIG_FILES.full));
    expect(writtenConfig.compilerOptions).toEqual({ noEmit: true });
    expect(writtenConfig).not.toHaveProperty("typeRoots");
    expect(writtenConfig).not.toHaveProperty("types");
    expect(writtenConfig.compilerOptions).not.toHaveProperty("typeRoots");
    expect(writtenConfig.compilerOptions).not.toHaveProperty("types");
  });
});

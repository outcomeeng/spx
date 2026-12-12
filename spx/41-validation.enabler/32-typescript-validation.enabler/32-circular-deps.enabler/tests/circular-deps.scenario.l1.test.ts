import type { ICruiseOptions, ICruiseResult, IReporterOutput } from "dependency-cruiser";
import { basename, join } from "node:path/posix";
import type { ParsedCommandLine } from "typescript";
import { describe, expect, it } from "vitest";

import { circularCommand } from "@/commands/validation/circular";
import { VALIDATION_COMMAND_OUTPUT, VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { TSCONFIG_FILES } from "@/validation/config/scope";
import { detectTypeScript } from "@/validation/discovery/index";
import { CIRCULAR_DEPS_KEYS, type CircularDeps, validateCircularDependencies } from "@/validation/steps/circular";
import { VALIDATION_SCOPES } from "@/validation/types";
import { sampleDistinctSourceFilePaths } from "@testing/generators/literal/literal";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { withLiteralFixtureEnv } from "@testing/harnesses/literal/harness";
import {
  createEmptyCircularCruiseResult,
  createTypeOnlyCircularCruiseResult,
  extractCircularCruiseExcludePattern,
  registerCircularDependencyScenarios,
} from "@testing/harnesses/validation/circular-deps-scenarios";

registerCircularDependencyScenarios();

const emptyParsedTsConfig: ParsedCommandLine = {
  options: {},
  fileNames: [],
  errors: [],
};

function createCruiserOutput(result: ICruiseResult): IReporterOutput {
  return {
    output: result,
    exitCode: VALIDATION_EXIT_CODES.SUCCESS,
  };
}

describe("spx validation circular — in-memory scope, exclude, and type-only cycle scenarios", () => {
  it("reports no cycles when a TypeScript project cycle consists solely of type-only imports", async () => {
    const [sourcePath, targetPath] = sampleDistinctSourceFilePaths(2);
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({ include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern] }),
      );
      await env.writeRaw(sourcePath, "export type TypeA = string;\n");
      await env.writeRaw(targetPath, "export type TypeB = string;\n");

      const circularDeps: CircularDeps = {
        [CIRCULAR_DEPS_KEYS.DEPENDENCY_CRUISER]: async () =>
          createCruiserOutput(createTypeOnlyCircularCruiseResult(sourcePath, targetPath)),
        [CIRCULAR_DEPS_KEYS.EXTRACT_TYPESCRIPT_CONFIG]: () => emptyParsedTsConfig,
      };

      const result = await circularCommand(
        { cwd: env.productDir },
        {
          detectTypeScript: (dir) => detectTypeScript(dir, env.languageDetectionDeps),
          files: env.files,
          scopeDeps: env.scopeDeps,
          validateCircularDependencies: (scope, scopeConfig, productDir) =>
            validateCircularDependencies(scope, scopeConfig, productDir, circularDeps),
        },
      );

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.output).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_NONE_FOUND);
      expect(result.output).not.toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
    });
  });

  it("passes recursive generated-file tsconfig excludes through to dependency-cruiser", async () => {
    const [sourcePath, targetPath] = sampleDistinctSourceFilePaths(2);
    await withLiteralFixtureEnv({}, async (env) => {
      const generatedDir = join(
        VALIDATION_PIPELINE_DATA.sourceDirectoryName,
        VALIDATION_PIPELINE_DATA.recursiveDependencyRootDirectoryName,
      );
      await env.writeRaw(
        join(generatedDir, basename(sourcePath)),
        "export const generatedA = 1;\n",
      );
      await env.writeRaw(
        join(generatedDir, basename(targetPath)),
        "export const generatedB = 2;\n",
      );
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({
          include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
          exclude: [VALIDATION_PIPELINE_DATA.recursiveDependencyExcludePattern],
        }),
      );

      let capturedOptions: ICruiseOptions | undefined;
      const circularDeps: CircularDeps = {
        [CIRCULAR_DEPS_KEYS.DEPENDENCY_CRUISER]: async (_files, options) => {
          capturedOptions = options;
          return createCruiserOutput(createEmptyCircularCruiseResult());
        },
        [CIRCULAR_DEPS_KEYS.EXTRACT_TYPESCRIPT_CONFIG]: () => emptyParsedTsConfig,
      };

      const result = await circularCommand(
        { cwd: env.productDir },
        {
          detectTypeScript: (dir) => detectTypeScript(dir, env.languageDetectionDeps),
          files: env.files,
          scopeDeps: env.scopeDeps,
          validateCircularDependencies: (scope, scopeConfig, productDir) =>
            validateCircularDependencies(scope, scopeConfig, productDir, circularDeps),
        },
      );

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.output).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_NONE_FOUND);
      expect(result.output).not.toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
      const excludePattern = extractCircularCruiseExcludePattern(capturedOptions);
      expect(excludePattern).toBeDefined();
      expect(new RegExp(excludePattern ?? "", "u").test(join(generatedDir, basename(sourcePath)))).toBe(true);
    });
  });

  it("excludes test-only circular dependencies when running with --scope production", async () => {
    const [sourcePath, targetPath] = sampleDistinctSourceFilePaths(2);
    await withLiteralFixtureEnv({}, async (env) => {
      await env.writeRaw(
        TSCONFIG_FILES.full,
        JSON.stringify({
          include: [
            VALIDATION_PIPELINE_DATA.productionScopeFilePattern,
            VALIDATION_PIPELINE_DATA.testScopeFilePattern,
          ],
        }),
      );
      await env.writeRaw(
        TSCONFIG_FILES.production,
        JSON.stringify({
          extends: `./${TSCONFIG_FILES.full}`,
          include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
        }),
      );
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.sourceDirectoryName, VALIDATION_PIPELINE_DATA.cleanSourceFileName),
        "export const cleanProd = true;\n",
      );
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.testDirectoryName, basename(sourcePath)),
        "export const testCycleA = 1;\n",
      );
      await env.writeRaw(
        join(VALIDATION_PIPELINE_DATA.testDirectoryName, basename(targetPath)),
        "export const testCycleB = 2;\n",
      );

      let capturedTargets: readonly string[] = [];
      const circularDeps: CircularDeps = {
        [CIRCULAR_DEPS_KEYS.DEPENDENCY_CRUISER]: async (files) => {
          capturedTargets = [...files];
          return createCruiserOutput(createEmptyCircularCruiseResult());
        },
        [CIRCULAR_DEPS_KEYS.EXTRACT_TYPESCRIPT_CONFIG]: () => emptyParsedTsConfig,
      };

      const result = await circularCommand(
        { cwd: env.productDir, scope: VALIDATION_SCOPES.PRODUCTION },
        {
          detectTypeScript: (dir) => detectTypeScript(dir, env.languageDetectionDeps),
          files: env.files,
          scopeDeps: env.scopeDeps,
          validateCircularDependencies: (scope, scopeConfig, productDir) =>
            validateCircularDependencies(scope, scopeConfig, productDir, circularDeps),
        },
      );

      expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
      expect(result.output).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_NONE_FOUND);
      expect(result.output).not.toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
      expect(capturedTargets.length).toBeGreaterThan(0);
      expect(
        capturedTargets.every((target) => !target.startsWith(`${VALIDATION_PIPELINE_DATA.testDirectoryName}/`)),
      ).toBe(true);
    });
  });
});

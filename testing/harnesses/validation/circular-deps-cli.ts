import { mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path/posix";
import { expect, it } from "vitest";

import { circularCommand } from "@/commands/validation/circular";
import { VALIDATION_COMMAND_OUTPUT, VALIDATION_EXIT_CODES } from "@/commands/validation/messages";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { TSCONFIG_FILES } from "@/validation/config/scope";
import { VALIDATION_SCOPES } from "@/validation/types";
import { sampleDistinctSourceFilePaths } from "@testing/generators/literal/literal";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { runValidationSubprocess } from "@testing/harnesses/validation/cli";
import { HARNESS_TIMEOUT, PROJECT_FIXTURES, withValidationEnv } from "@testing/harnesses/with-validation-env";

const [sourceModule, targetModule] = sampleDistinctSourceFilePaths(2);
const sourceModuleFileName = basename(sourceModule);
const targetModuleFileName = basename(targetModule);
const sourceModuleSpecifier = `./${basename(sourceModuleFileName, ".ts")}`;
const targetModuleSpecifier = `./${basename(targetModuleFileName, ".ts")}`;

async function writeProductionTsConfigWithTestScope(path: string): Promise<void> {
  const testsDir = join(path, VALIDATION_PIPELINE_DATA.testDirectoryName);
  await mkdir(testsDir, { recursive: true });
  await writeFile(
    join(path, TSCONFIG_FILES.full),
    JSON.stringify({
      compilerOptions: {
        target: "ES2020",
        module: "commonjs",
        strict: true,
        esModuleInterop: true,
        skipLibCheck: true,
        forceConsistentCasingInFileNames: true,
      },
      include: [
        VALIDATION_PIPELINE_DATA.productionScopeFilePattern,
        VALIDATION_PIPELINE_DATA.testScopeFilePattern,
      ],
    }),
  );
  await writeFile(
    join(path, TSCONFIG_FILES.production),
    JSON.stringify({
      extends: `./${TSCONFIG_FILES.full}`,
      include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
    }),
  );
}

async function writeTestOnlyCycle(path: string): Promise<void> {
  const testsDir = join(path, VALIDATION_PIPELINE_DATA.testDirectoryName);
  await mkdir(testsDir, { recursive: true });
  await writeFile(
    join(testsDir, sourceModuleFileName),
    `import { cycleB } from "${targetModuleSpecifier}";\n\nexport function cycleA(): string {\n  return cycleB();\n}\n`,
  );
  await writeFile(
    join(testsDir, targetModuleFileName),
    `import { cycleA } from "${sourceModuleSpecifier}";\n\nexport function cycleB(): string {\n  return cycleA();\n}\n`,
  );
}

async function expectPackagedCliRoutesCircularValidation(): Promise<void> {
  await withValidationEnv({ fixture: PROJECT_FIXTURES.CLEAN_PROJECT }, async ({ path }) => {
    const result = await runValidationSubprocess(
      [validationCliDefinition.subcommands.circular.commandName],
      { cwd: path },
    );

    expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
    expect(result.stdout).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_NONE_FOUND);
    expect(result.stdout).not.toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
  });
}

async function expectPackagedCliReportsCircularDependencies(): Promise<void> {
  await withValidationEnv({ fixture: PROJECT_FIXTURES.WITH_CIRCULAR_DEPS }, async ({ path }) => {
    const result = await runValidationSubprocess(
      [validationCliDefinition.subcommands.circular.commandName],
      { cwd: path },
    );

    expect(result.exitCode).not.toBe(VALIDATION_EXIT_CODES.SUCCESS);
    expect(result.stderr).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
    expect(result.stderr).toContain(VALIDATION_PIPELINE_DATA.circularOutput.DETAIL_A_TO_B);
  });
}

export function registerCircularDepsScenarioL2Tests(): void {
  it(
    "packaged CLI routes validation circular to dependency-cruiser",
    { timeout: HARNESS_TIMEOUT },
    expectPackagedCliRoutesCircularValidation,
  );
  it(
    "packaged CLI reports real circular dependencies",
    { timeout: HARNESS_TIMEOUT },
    expectPackagedCliReportsCircularDependencies,
  );
  it(
    "reports a real circular dependency from a TypeScript project",
    { timeout: HARNESS_TIMEOUT },
    async () => {
      await withValidationEnv({ fixture: PROJECT_FIXTURES.WITH_CIRCULAR_DEPS }, async ({ path }) => {
        const result = await circularCommand({ cwd: path });

        expect(result.exitCode).not.toBe(VALIDATION_EXIT_CODES.SUCCESS);
        expect(result.output).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
      });
    },
  );
  it(
    "reports no cycles for a project whose circular imports are type-only",
    { timeout: HARNESS_TIMEOUT },
    async () => {
      await withValidationEnv({ fixture: PROJECT_FIXTURES.WITH_TYPE_ONLY_CIRCULAR_DEPS }, async ({ path }) => {
        const result = await circularCommand({ cwd: path });

        expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
        expect(result.output).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_NONE_FOUND);
        expect(result.output).not.toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
      });
    },
  );
  it(
    "honors recursive generated-file excludes accepted by dependency-cruiser",
    { timeout: HARNESS_TIMEOUT },
    async () => {
      await withValidationEnv({ fixture: PROJECT_FIXTURES.CLEAN_PROJECT }, async ({ path }) => {
        const generatedDir = join(
          path,
          VALIDATION_PIPELINE_DATA.sourceDirectoryName,
          VALIDATION_PIPELINE_DATA.recursiveDependencyRootDirectoryName,
        );
        await mkdir(generatedDir, { recursive: true });
        await writeFile(
          join(generatedDir, sourceModuleFileName),
          `import { cycleB } from "${targetModuleSpecifier}";\n\nexport function cycleA(): string {\n  return cycleB();\n}\n`,
        );
        await writeFile(
          join(generatedDir, targetModuleFileName),
          `import { cycleA } from "${sourceModuleSpecifier}";\n\nexport function cycleB(): string {\n  return cycleA();\n}\n`,
        );
        await writeFile(
          join(path, TSCONFIG_FILES.full),
          JSON.stringify({
            compilerOptions: {
              target: "ES2020",
              module: "commonjs",
              strict: true,
            },
            include: [VALIDATION_PIPELINE_DATA.productionScopeFilePattern],
            exclude: [VALIDATION_PIPELINE_DATA.recursiveDependencyExcludePattern],
          }),
        );

        const result = await circularCommand({ cwd: path });

        expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
        expect(result.output).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_NONE_FOUND);
        expect(result.output).not.toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
      });
    },
  );
  it(
    "ignores real circular dependencies outside production TypeScript scope",
    { timeout: HARNESS_TIMEOUT },
    async () => {
      await withValidationEnv({ fixture: PROJECT_FIXTURES.CLEAN_PROJECT }, async ({ path }) => {
        await writeProductionTsConfigWithTestScope(path);
        await writeTestOnlyCycle(path);

        const result = await circularCommand({
          cwd: path,
          scope: VALIDATION_SCOPES.PRODUCTION,
        });

        expect(result.exitCode).toBe(VALIDATION_EXIT_CODES.SUCCESS);
        expect(result.output).toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_NONE_FOUND);
        expect(result.output).not.toContain(VALIDATION_COMMAND_OUTPUT.CIRCULAR_FOUND);
      });
    },
  );
}

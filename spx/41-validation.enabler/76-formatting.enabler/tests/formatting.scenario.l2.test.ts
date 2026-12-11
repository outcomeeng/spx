import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { stringify } from "yaml";

import { allCommand } from "@/commands/validation/all";
import { FORMATTING_COMMAND_OUTPUT, formattingCommand } from "@/commands/validation/formatting";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import type { FormattingValidationContext } from "@/validation/steps/formatting";
import { FORMATTING_VALIDATION_DATA } from "@testing/generators/validation/formatting";
import { GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-constants";
import { runValidationSubprocess } from "@testing/harnesses/validation/cli";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { VALIDATION_FIXTURE_TEXT_ENCODING } from "@testing/harnesses/with-validation-env";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

const execFileAsync = promisify(execFile);

interface SharedFormattingBoundaryFixtures {
  readonly workspaceRoot: string;
  readonly cleanDir: string;
  readonly unformattedDir: string;
  readonly gitignoredDir: string;
  readonly invocationRepoDir: string;
  readonly invocationSubDir: string;
  readonly filteredDir: string;
}

let fixtures!: SharedFormattingBoundaryFixtures;
let createdWorkspaceRoot: string | undefined;

async function initProductDir(dir: string, dprintConfig: string, rootFileContent: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, FORMATTING_VALIDATION_DATA.dprintConfigFilename), dprintConfig);
  await writeFile(join(dir, FORMATTING_VALIDATION_DATA.typeScriptSourceFilename), rootFileContent);
}

beforeAll(async () => {
  const workspaceRoot = await createTempDir("dprint-boundary-");
  createdWorkspaceRoot = workspaceRoot;
  try {
    const dprintConfig = await readFile(
      join(process.cwd(), FORMATTING_VALIDATION_DATA.dprintConfigFilename),
      VALIDATION_FIXTURE_TEXT_ENCODING,
    );

    const cleanDir = join(workspaceRoot, "well-formatted");
    await initProductDir(cleanDir, dprintConfig, FORMATTING_VALIDATION_DATA.formattableTypeScriptContent);
    await execFileAsync("dprint", ["fmt", FORMATTING_VALIDATION_DATA.typeScriptSourceFilename], { cwd: cleanDir });

    const unformattedDir = join(workspaceRoot, "unformatted");
    await initProductDir(unformattedDir, dprintConfig, FORMATTING_VALIDATION_DATA.unformattedTypeScriptContent);

    const gitignoredDir = join(workspaceRoot, "gitignored");
    await initProductDir(gitignoredDir, dprintConfig, FORMATTING_VALIDATION_DATA.unformattedTypeScriptContent);
    await writeFile(
      join(gitignoredDir, FORMATTING_VALIDATION_DATA.gitignoreFilename),
      `${FORMATTING_VALIDATION_DATA.typeScriptSourceFilename}\n`,
    );

    const invocationRepoDir = join(workspaceRoot, "invocation-repo");
    await initProductDir(invocationRepoDir, dprintConfig, FORMATTING_VALIDATION_DATA.formattableTypeScriptContent);
    await execFileAsync("git", [GIT_TEST_SUBCOMMANDS.INIT], { cwd: invocationRepoDir });
    const invocationSubDir = join(invocationRepoDir, FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName);
    await mkdir(invocationSubDir, { recursive: true });
    await writeFile(
      join(invocationRepoDir, FORMATTING_VALIDATION_DATA.narrowedScopeTypeScriptSourcePath),
      FORMATTING_VALIDATION_DATA.unformattedTypeScriptContent,
    );

    const filteredDir = join(workspaceRoot, "filtered");
    await initProductDir(filteredDir, dprintConfig, FORMATTING_VALIDATION_DATA.unformattedTypeScriptContent);
    await mkdir(
      join(
        filteredDir,
        FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName,
        FORMATTING_VALIDATION_DATA.excludedScopeDirectoryName,
      ),
      { recursive: true },
    );
    await mkdir(join(filteredDir, FORMATTING_VALIDATION_DATA.secondaryScopeDirectoryName), { recursive: true });
    await writeFile(
      join(filteredDir, FORMATTING_VALIDATION_DATA.narrowedScopeTypeScriptSourcePath),
      FORMATTING_VALIDATION_DATA.unformattedTypeScriptContent,
    );
    await writeFile(
      join(filteredDir, FORMATTING_VALIDATION_DATA.excludedScopeTypeScriptSourcePath),
      FORMATTING_VALIDATION_DATA.unformattedTypeScriptContent,
    );
    await writeFile(
      join(filteredDir, FORMATTING_VALIDATION_DATA.secondaryScopeTypeScriptSourcePath),
      FORMATTING_VALIDATION_DATA.unformattedTypeScriptContent,
    );
    await writeFile(
      join(filteredDir, FORMATTING_VALIDATION_DATA.validationConfigFilename),
      stringify({
        validation: {
          paths: {
            include: [
              FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName,
              FORMATTING_VALIDATION_DATA.secondaryScopeDirectoryName,
            ],
            exclude: [
              `${FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName}/${FORMATTING_VALIDATION_DATA.excludedScopeDirectoryName}`,
            ],
          },
        },
      }),
    );

    fixtures = {
      workspaceRoot,
      cleanDir,
      unformattedDir,
      gitignoredDir,
      invocationRepoDir,
      invocationSubDir,
      filteredDir,
    };
  } catch (error) {
    createdWorkspaceRoot = undefined;
    await removeTempDir(workspaceRoot);
    throw error;
  }
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  if (createdWorkspaceRoot !== undefined) {
    await removeTempDir(createdWorkspaceRoot);
  }
});

describe("dprint formatting validation real-boundary scenarios", () => {
  it("reports no problems and exits 0 when all files are formatted", async () => {
    const result = await formattingCommand({ cwd: fixtures.cleanDir });

    expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.passExitCode);
    expect(result.output).toBe(FORMATTING_COMMAND_OUTPUT.NO_ISSUES);
  }, VITEST_TEST_TIMEOUT);

  it("reports a problem naming the file and exits non-zero when a file is unformatted", async () => {
    const result = await formattingCommand({ cwd: fixtures.unformattedDir });

    expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(result.output).toContain(FORMATTING_VALIDATION_DATA.typeScriptSourceFilename);
  }, VITEST_TEST_TIMEOUT);

  it("fails the full spx validation all pipeline when formatting fails", async () => {
    const result = await allCommand({ cwd: fixtures.unformattedDir });

    expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(result.output).toContain(FORMATTING_COMMAND_OUTPUT.FAILURE_SUMMARY);
  }, VITEST_TEST_TIMEOUT);

  it("exits non-zero and identifies the unformatted file via the packaged CLI", async () => {
    const result = await runValidationSubprocess(
      [
        validationCliDefinition.subcommands.format.commandName,
        FORMATTING_VALIDATION_DATA.typeScriptSourceFilename,
      ],
      { cwd: fixtures.unformattedDir },
    );

    expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(result.stderr).toContain(FORMATTING_VALIDATION_DATA.typeScriptSourceFilename);
  }, VITEST_TEST_TIMEOUT);

  it("expands a directory operand to a recursive glob before dprint dispatch", async () => {
    const result = await runValidationSubprocess(
      [validationCliDefinition.subcommands.format.commandName, "."],
      { cwd: fixtures.unformattedDir },
    );

    expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(result.stderr).toContain(FORMATTING_VALIDATION_DATA.typeScriptSourceFilename);

    const contexts: FormattingValidationContext[] = [];
    await formattingCommand(
      { cwd: fixtures.unformattedDir, files: ["."] },
      {
        validateFormatting: async (context) => {
          contexts.push(context);
          return { success: true, output: "" };
        },
      },
    );
    expect(contexts).toEqual([
      expect.objectContaining({ files: [FORMATTING_VALIDATION_DATA.recursiveDirectoryGlob] }),
    ]);
  }, VITEST_TEST_TIMEOUT);

  it("resolves a relative operand from an invocation subdirectory before product-relative dispatch", async () => {
    const result = await runValidationSubprocess(
      [
        validationCliDefinition.subcommands.format.commandName,
        FORMATTING_VALIDATION_DATA.typeScriptSourceFilename,
      ],
      { cwd: fixtures.invocationSubDir },
    );

    expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(result.stderr).toContain(FORMATTING_VALIDATION_DATA.narrowedScopeTypeScriptSourcePath);
  }, VITEST_TEST_TIMEOUT);

  it("passes explicit directory operands to dprint without wrapper include or exclude filtering", async () => {
    const rootResult = await runValidationSubprocess(
      [validationCliDefinition.subcommands.format.commandName, "."],
      { cwd: fixtures.filteredDir },
    );
    expect(rootResult.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(rootResult.stderr).toContain(FORMATTING_VALIDATION_DATA.typeScriptSourceFilename);

    const narrowedResult = await runValidationSubprocess(
      [
        validationCliDefinition.subcommands.format.commandName,
        FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName,
      ],
      { cwd: fixtures.filteredDir },
    );
    expect(narrowedResult.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(narrowedResult.stderr).toContain(FORMATTING_VALIDATION_DATA.narrowedScopeTypeScriptSourcePath);
    expect(narrowedResult.stderr).toContain(FORMATTING_VALIDATION_DATA.excludedScopeTypeScriptSourcePath);
    expect(narrowedResult.stderr).not.toContain(FORMATTING_VALIDATION_DATA.secondaryScopeTypeScriptSourcePath);

    const excludedFileResult = await runValidationSubprocess(
      [
        validationCliDefinition.subcommands.format.commandName,
        FORMATTING_VALIDATION_DATA.excludedScopeTypeScriptSourcePath,
      ],
      { cwd: fixtures.filteredDir },
    );
    expect(excludedFileResult.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(excludedFileResult.stderr).toContain(FORMATTING_VALIDATION_DATA.excludedScopeTypeScriptSourcePath);

    const contexts: FormattingValidationContext[] = [];
    await formattingCommand(
      { cwd: fixtures.filteredDir, files: [FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName] },
      {
        validateFormatting: async (context) => {
          contexts.push(context);
          return { success: true, output: "" };
        },
      },
    );
    expect(contexts).toEqual([
      expect.objectContaining({
        files: [
          `${FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName}/${FORMATTING_VALIDATION_DATA.recursiveDirectoryGlob}`,
        ],
        excludes: [],
      }),
    ]);
  }, VITEST_TEST_TIMEOUT);

  it("ignores .gitignored unformatted files and exits 0", async () => {
    const result = await formattingCommand({ cwd: fixtures.gitignoredDir });

    expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.passExitCode);
    expect(result.output).toBe(FORMATTING_COMMAND_OUTPUT.NO_ISSUES);
    expect(result.output).not.toContain(FORMATTING_VALIDATION_DATA.typeScriptSourceFilename);
  }, VITEST_TEST_TIMEOUT);
});

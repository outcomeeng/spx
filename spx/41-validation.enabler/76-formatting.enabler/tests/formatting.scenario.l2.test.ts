import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { FORMATTING_COMMAND_OUTPUT, formattingCommand } from "@/commands/validation/formatting";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { FORMATTING_VALIDATION_DATA } from "@testing/generators/validation/formatting";
import { runValidationSubprocess } from "@testing/harnesses/validation/cli";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import { VALIDATION_FIXTURE_TEXT_ENCODING } from "@testing/harnesses/with-validation-env";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

const execFileAsync = promisify(execFile);

interface SharedFormattingBoundaryFixtures {
  readonly cleanDir: string;
  readonly gitignoredDir: string;
  readonly unformattedDir: string;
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

    const gitignoredDir = join(workspaceRoot, "gitignored");
    await initProductDir(gitignoredDir, dprintConfig, FORMATTING_VALIDATION_DATA.unformattedTypeScriptContent);
    await writeFile(
      join(gitignoredDir, FORMATTING_VALIDATION_DATA.gitignoreFilename),
      `${FORMATTING_VALIDATION_DATA.typeScriptSourceFilename}\n`,
    );

    const unformattedDir = join(workspaceRoot, "unformatted");
    await initProductDir(unformattedDir, dprintConfig, FORMATTING_VALIDATION_DATA.unformattedTypeScriptContent);

    fixtures = { cleanDir, gitignoredDir, unformattedDir };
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

describe("dprint formatting validation real-boundary agreement", () => {
  it("reports no problems and exits 0 for formatted and gitignored-unformatted products", async () => {
    const [cleanResult, gitignoredResult] = await Promise.all([
      formattingCommand({ cwd: fixtures.cleanDir }),
      formattingCommand({ cwd: fixtures.gitignoredDir }),
    ]);

    expect(cleanResult.exitCode).toBe(FORMATTING_VALIDATION_DATA.passExitCode);
    expect(cleanResult.output).toBe(FORMATTING_COMMAND_OUTPUT.NO_ISSUES);
    expect(gitignoredResult.exitCode).toBe(FORMATTING_VALIDATION_DATA.passExitCode);
    expect(gitignoredResult.output).toBe(FORMATTING_COMMAND_OUTPUT.NO_ISSUES);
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
});

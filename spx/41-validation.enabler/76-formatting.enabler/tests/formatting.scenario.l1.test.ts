import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";

import { allCommand } from "@/commands/validation/all";
import { FORMATTING_COMMAND_OUTPUT, formattingCommand } from "@/commands/validation/formatting";
import { createValidationDomain } from "@/interfaces/cli/validation";
import { validationCliDefinition } from "@/interfaces/cli/validation-contract";
import { formattingValidationLanguage } from "@/validation/languages/formatting";
import {
  DPRINT_CHECK_SUBCOMMAND,
  DPRINT_CONFIG_FILENAME,
  type FormattingValidationContext,
  validateFormatting,
} from "@/validation/steps/formatting";
import { FORMATTING_VALIDATION_DATA } from "@testing/generators/validation/formatting";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import {
  createInMemoryCanonicalPathResolver,
  IN_MEMORY_VALIDATION_PRODUCT_DIR,
  runValidationInProcess,
} from "@testing/harnesses/validation/cli-in-memory";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";

async function createInMemoryFormattingProject(configYaml?: string) {
  const productDir = IN_MEMORY_VALIDATION_PRODUCT_DIR;
  const files = createInMemoryFileTree();
  files.writeDirectory(productDir);
  if (configYaml !== undefined) {
    await files.writeText(join(productDir, FORMATTING_VALIDATION_DATA.validationConfigFilename), configYaml);
  }
  const dprintConfigPath = join(productDir, DPRINT_CONFIG_FILENAME);
  return { productDir, files, dprintConfigPath };
}

describe("dprint formatting validation in-memory scenarios", () => {
  it("reports a problem identifying the unformatted file and exits non-zero", async () => {
    const { productDir, files, dprintConfigPath } = await createInMemoryFormattingProject();
    const runner = new RecordingSpawnOptionsRunner({
      script: {
        closeCode: FORMATTING_VALIDATION_DATA.failureExitCode,
        stdout: FORMATTING_VALIDATION_DATA.typeScriptSourceFilename,
      },
    });

    const result = await formattingCommand(
      { cwd: productDir },
      {
        files,
        pathExists: (candidate) => candidate === dprintConfigPath,
        isDirectory: () => false,
        validateFormatting: (context, _runner, outputStreams) => validateFormatting(context, runner, outputStreams),
      },
    );

    expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(result.output).toContain(FORMATTING_COMMAND_OUTPUT.FAILURE_SUMMARY);
    expect(result.output).toContain(FORMATTING_VALIDATION_DATA.typeScriptSourceFilename);
  });

  it("fails the full spx validation all pipeline when formatting fails", async () => {
    const { productDir, files, dprintConfigPath } = await createInMemoryFormattingProject();
    const runner = new RecordingSpawnOptionsRunner({
      script: {
        closeCode: FORMATTING_VALIDATION_DATA.failureExitCode,
        stdout: FORMATTING_VALIDATION_DATA.typeScriptSourceFilename,
      },
    });
    const formattingStage = formattingValidationLanguage.stages[0];

    const result = await allCommand({
      cwd: productDir,
      validationStages: [
        {
          ...formattingStage,
          run: (context) =>
            formattingCommand(
              { cwd: context.cwd, files: context.files, quiet: context.quiet },
              {
                files,
                pathExists: (candidate) => candidate === dprintConfigPath,
                isDirectory: () => false,
                validateFormatting: (validationContext, _runner, outputStreams) =>
                  validateFormatting(validationContext, runner, outputStreams),
              },
            ),
        },
      ],
    });

    expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(result.output).toContain(FORMATTING_COMMAND_OUTPUT.FAILURE_SUMMARY);
    expect(result.output).toContain(FORMATTING_VALIDATION_DATA.typeScriptSourceFilename);
  });

  it("expands a directory operand to a recursive glob before dprint dispatch", async () => {
    const { productDir, files, dprintConfigPath } = await createInMemoryFormattingProject();
    const contexts: FormattingValidationContext[] = [];
    const runner = new RecordingSpawnOptionsRunner({
      script: {
        closeCode: FORMATTING_VALIDATION_DATA.failureExitCode,
        stdout: FORMATTING_VALIDATION_DATA.typeScriptSourceFilename,
      },
    });
    const directoryPaths = new Set([
      productDir,
      join(productDir, "."),
      join(productDir, FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName),
    ]);

    const domain = createValidationDomain({
      resolveCanonicalPath: createInMemoryCanonicalPathResolver({ [productDir]: productDir }),
      commandHandlers: {
        format: (options) =>
          formattingCommand(options, {
            files,
            pathExists: (candidate) => candidate === dprintConfigPath,
            isDirectory: (candidate) => directoryPaths.has(candidate),
            validateFormatting: (context, _runner, outputStreams) => {
              contexts.push(context);
              return validateFormatting(context, runner, outputStreams);
            },
          }),
      },
    });

    const rootResult = await runValidationInProcess(
      [validationCliDefinition.subcommands.format.commandName, "."],
      {
        domain,
        processCwd: () => productDir,
        resolveProductDir: () => ({ productDir, isGitRepo: true }),
      },
    );

    expect(rootResult.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(rootResult.stderr).toContain(FORMATTING_VALIDATION_DATA.typeScriptSourceFilename);
    expect(contexts).toEqual([
      expect.objectContaining({ files: [FORMATTING_VALIDATION_DATA.recursiveDirectoryGlob] }),
    ]);
    expect(runner.args).toEqual([
      [
        DPRINT_CHECK_SUBCOMMAND,
        FORMATTING_VALIDATION_DATA.expectedDprintOptionsTerminator,
        FORMATTING_VALIDATION_DATA.recursiveDirectoryGlob,
      ],
    ]);
  });

  it("resolves a relative operand from an invocation subdirectory before product-relative dispatch", async () => {
    const { productDir, files, dprintConfigPath } = await createInMemoryFormattingProject();
    const invocationSubDir = join(productDir, FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName);
    const contexts: FormattingValidationContext[] = [];
    const runner = new RecordingSpawnOptionsRunner({
      script: {
        closeCode: FORMATTING_VALIDATION_DATA.failureExitCode,
        stdout: FORMATTING_VALIDATION_DATA.narrowedScopeTypeScriptSourcePath,
      },
    });

    const domain = createValidationDomain({
      resolveCanonicalPath: createInMemoryCanonicalPathResolver({
        [productDir]: productDir,
        [invocationSubDir]: invocationSubDir,
      }),
      commandHandlers: {
        format: (options) =>
          formattingCommand(options, {
            files,
            pathExists: (candidate) => candidate === dprintConfigPath,
            isDirectory: () => false,
            validateFormatting: (context, _runner, outputStreams) => {
              contexts.push(context);
              return validateFormatting(context, runner, outputStreams);
            },
          }),
      },
    });

    const result = await runValidationInProcess(
      [
        validationCliDefinition.subcommands.format.commandName,
        FORMATTING_VALIDATION_DATA.typeScriptSourceFilename,
      ],
      {
        domain,
        processCwd: () => invocationSubDir,
        resolveProductDir: () => ({ productDir, isGitRepo: true }),
      },
    );

    expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(result.stderr).toContain(FORMATTING_VALIDATION_DATA.narrowedScopeTypeScriptSourcePath);
    expect(contexts).toEqual([
      expect.objectContaining({
        productDir,
        files: [FORMATTING_VALIDATION_DATA.narrowedScopeTypeScriptSourcePath],
      }),
    ]);
    expect(runner.args).toEqual([
      [
        DPRINT_CHECK_SUBCOMMAND,
        FORMATTING_VALIDATION_DATA.expectedDprintOptionsTerminator,
        FORMATTING_VALIDATION_DATA.narrowedScopeTypeScriptSourcePath,
      ],
    ]);
  });

  it("bypasses wrapper include and exclude filters for explicit directory and excluded file operands", async () => {
    const { productDir, files, dprintConfigPath } = await createInMemoryFormattingProject(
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
    const directoryPaths = new Set([
      productDir,
      join(productDir, "."),
      join(productDir, FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName),
    ]);
    const contexts: FormattingValidationContext[] = [];
    const runner = new RecordingSpawnOptionsRunner({
      script: {
        closeCode: FORMATTING_VALIDATION_DATA.failureExitCode,
        stdout: FORMATTING_VALIDATION_DATA.excludedScopeTypeScriptSourcePath,
      },
    });

    const domain = createValidationDomain({
      resolveCanonicalPath: createInMemoryCanonicalPathResolver({ [productDir]: productDir }),
      commandHandlers: {
        format: (options) =>
          formattingCommand(options, {
            files,
            pathExists: (candidate) => candidate === dprintConfigPath,
            isDirectory: (candidate) => directoryPaths.has(candidate),
            validateFormatting: (context, _runner, outputStreams) => {
              contexts.push(context);
              return validateFormatting(context, runner, outputStreams);
            },
          }),
      },
    });

    const dirResult = await runValidationInProcess(
      [
        validationCliDefinition.subcommands.format.commandName,
        FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName,
      ],
      {
        domain,
        processCwd: () => productDir,
        resolveProductDir: () => ({ productDir, isGitRepo: true }),
      },
    );
    expect(dirResult.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);

    const excludedFileResult = await runValidationInProcess(
      [
        validationCliDefinition.subcommands.format.commandName,
        FORMATTING_VALIDATION_DATA.excludedScopeTypeScriptSourcePath,
      ],
      {
        domain,
        processCwd: () => productDir,
        resolveProductDir: () => ({ productDir, isGitRepo: true }),
      },
    );
    expect(excludedFileResult.exitCode).toBe(FORMATTING_VALIDATION_DATA.failureExitCode);
    expect(excludedFileResult.stderr).toContain(FORMATTING_VALIDATION_DATA.excludedScopeTypeScriptSourcePath);

    expect(contexts).toEqual([
      expect.objectContaining({
        files: [
          `${FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName}/${FORMATTING_VALIDATION_DATA.recursiveDirectoryGlob}`,
        ],
        excludes: [],
      }),
      expect.objectContaining({
        files: [FORMATTING_VALIDATION_DATA.excludedScopeTypeScriptSourcePath],
        excludes: [],
      }),
    ]);
  });
});

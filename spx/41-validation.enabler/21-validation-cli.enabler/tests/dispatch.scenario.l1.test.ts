import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  formatValidationStageSkipJsonOutput,
  formatValidationStageSkipOutput,
  VALIDATION_COMMAND_OUTPUT,
} from "@/commands/validation";
import { VALIDATION_SUMMARY_STATUS } from "@/commands/validation/format";
import { formatValidationNoProblemsMessage } from "@/commands/validation/messages";
import { ALL_VALIDATION_JSON_FIELD, type AllValidationJsonOutput } from "@/commands/validation/types";
import { SPX_PROGRAM_NAME } from "@/interfaces/cli/program";
import { createValidationDomain } from "@/interfaces/cli/validation";
import {
  literalValidationCliOptions,
  VALIDATION_EMPTY_CLI_OPERAND,
  validationCliDefinition,
  validationCommonCliOptions,
  validationLiteralProblemKinds,
} from "@/interfaces/cli/validation-contract";
import { sanitizeCliArgument, SENTINEL_EMPTY } from "@/lib/sanitize-cli-argument";
import type { ValidationStage } from "@/validation/languages/types";
import { validationPipelineStages } from "@/validation/registry";
import { VALIDATION_SCOPES } from "@/validation/types";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import {
  VALIDATION_CLI_GENERATOR,
  VALIDATION_PIPELINE_DATA,
  validationCliSuccessExitCodeUpperBound,
} from "@testing/generators/validation/validation";
import {
  createInMemoryCanonicalPathResolver,
  createInMemoryValidationDomain,
  expectedEscapedControlArgument,
  IN_MEMORY_VALIDATION_INVOCATION_DIR,
  IN_MEMORY_VALIDATION_OUTSIDE_DIR,
  IN_MEMORY_VALIDATION_PRODUCT_DIR,
  runValidationInProcess,
  validationCliEmptyOutput,
  validationCliOptionName,
} from "@testing/harnesses/validation/cli-in-memory";
import {
  controlledValidationStages,
  createValidationDeferred,
  extractStepLineMarkers,
  type ObservedValidationStageContext,
  validationParticipationPolicy,
} from "@testing/harnesses/validation/pipeline-in-memory";

const inMemoryProductContext = {
  processCwd: () => IN_MEMORY_VALIDATION_PRODUCT_DIR,
  resolveProductDir: () => ({ productDir: IN_MEMORY_VALIDATION_PRODUCT_DIR, isGitRepo: true }),
};

describe("spx validation dispatch — in-memory scenarios", () => {
  it("runs a registered subcommand handler on success, writes its output to stdout, and exits zero", async () => {
    const recorder = createInMemoryValidationDomain({ succeed: true });
    const result = await runValidationInProcess(
      [validationCliDefinition.subcommands.all.commandName],
      { domain: recorder.domain, ...inMemoryProductContext },
    );

    expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
    expect(result.stdout).toContain(VALIDATION_SUMMARY_STATUS.PASSED);
    expect(result.stderr).toBe(validationCliEmptyOutput());
    expect(recorder.calls).toHaveLength(1);
    expect(recorder.calls[0]?.commandName).toBe(validationCliDefinition.subcommands.all.commandName);
    expect(result.stderr).not.toContain(validationCliDefinition.diagnostics.unknownSubcommand.messageLabel);
  });

  it("runs a registered subcommand handler on failure, writes its output to stderr, and propagates non-zero exit", async () => {
    const recorder = createInMemoryValidationDomain({ succeed: false });
    const result = await runValidationInProcess(
      [validationCliDefinition.subcommands.format.commandName],
      { domain: recorder.domain, ...inMemoryProductContext },
    );

    expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.FAILURE);
    expect(result.stderr).toContain(VALIDATION_COMMAND_OUTPUT.FORMATTING_FAILURE_SUMMARY);
    expect(result.stdout).toBe(validationCliEmptyOutput());
    expect(recorder.calls).toHaveLength(1);
    expect(recorder.calls[0]?.commandName).toBe(validationCliDefinition.subcommands.format.commandName);
    expect(result.stderr).not.toContain(validationCliDefinition.diagnostics.unknownSubcommand.messageLabel);
  });

  it("keeps streamed progress on stdout and writes the failure summary to stderr when a later stage fails", async () => {
    const laterStageStarted = createValidationDeferred();
    const releaseLaterStage = createValidationDeferred();
    const streamedOutput: string[] = [];
    const stages: readonly ValidationStage[] = [
      {
        name: VALIDATION_PIPELINE_DATA.stageNames.ESLINT,
        failsPipeline: true,
        participation: validationParticipationPolicy(VALIDATION_PIPELINE_DATA.stageNames.ESLINT),
        run: async () => ({
          exitCode: VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
          output: formatValidationNoProblemsMessage(VALIDATION_PIPELINE_DATA.stageNames.ESLINT),
        }),
      },
      {
        name: VALIDATION_PIPELINE_DATA.stageNames.TYPESCRIPT,
        failsPipeline: true,
        participation: validationParticipationPolicy(VALIDATION_PIPELINE_DATA.stageNames.TYPESCRIPT),
        run: async () => {
          laterStageStarted.resolve();
          await releaseLaterStage.promise;
          return {
            exitCode: VALIDATION_PIPELINE_DATA.exitCodes.FAILURE,
            output: VALIDATION_COMMAND_OUTPUT.TYPESCRIPT_FAILURE,
          };
        },
      },
    ];
    const run = runValidationInProcess(
      [validationCliDefinition.subcommands.all.commandName],
      {
        domain: createValidationDomain({ validationStages: stages }),
        ...inMemoryProductContext,
        writeStdout: (output) => streamedOutput.push(output),
      },
    );
    await laterStageStarted.promise;
    expect(streamedOutput.join(VALIDATION_EMPTY_CLI_OPERAND)).toContain(VALIDATION_PIPELINE_DATA.stageNames.ESLINT);
    releaseLaterStage.resolve();

    const result = await run;

    expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.FAILURE);
    expect(result.stdout).toContain(VALIDATION_PIPELINE_DATA.stageNames.ESLINT);
    expect(result.stderr).toContain(VALIDATION_SUMMARY_STATUS.FAILED);
  });

  it("reports unknown subcommand with sanitized argument on stderr and runs no stage", async () => {
    const unknownStage = sampleLiteralTestValue(VALIDATION_CLI_GENERATOR.unknownSubcommand());
    const recorder = createInMemoryValidationDomain({ succeed: true });
    const result = await runValidationInProcess([unknownStage], {
      domain: recorder.domain,
      ...inMemoryProductContext,
    });

    expect(result.exitCode).toBe(validationCliDefinition.diagnostics.unknownSubcommand.exitCode);
    expect(recorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
    expect(result.stderr).toContain(validationCliDefinition.diagnostics.unknownSubcommand.messageLabel);
    expect(result.stderr).toContain(unknownStage);

    const emptyRecorder = createInMemoryValidationDomain({ succeed: true });
    const emptyResult = await runValidationInProcess([VALIDATION_EMPTY_CLI_OPERAND], {
      domain: emptyRecorder.domain,
      ...inMemoryProductContext,
    });
    expect(emptyResult.exitCode).toBe(validationCliDefinition.diagnostics.unknownSubcommand.exitCode);
    expect(emptyRecorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
    expect(emptyResult.stderr).toContain(SENTINEL_EMPTY);

    const overlengthArgument = sampleLiteralTestValue(VALIDATION_CLI_GENERATOR.overlengthPrintableSubcommand());
    const overlengthRecorder = createInMemoryValidationDomain({ succeed: true });
    const overlengthResult = await runValidationInProcess([overlengthArgument], {
      domain: overlengthRecorder.domain,
      ...inMemoryProductContext,
    });
    expect(overlengthResult.exitCode).toBe(validationCliDefinition.diagnostics.unknownSubcommand.exitCode);
    expect(overlengthRecorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
    expect(overlengthResult.stderr).toContain(sanitizeCliArgument(overlengthArgument));
    expect(overlengthResult.stderr).not.toContain(overlengthArgument);
  });

  it(String.raw`escapes ASCII control characters as \xNN on stderr and runs no stage`, async () => {
    const unsafeArgument = sampleLiteralTestValue(VALIDATION_CLI_GENERATOR.controlArgument());
    const recorder = createInMemoryValidationDomain({ succeed: true });
    const result = await runValidationInProcess([unsafeArgument], {
      domain: recorder.domain,
      ...inMemoryProductContext,
    });

    expect(result.exitCode).toBe(validationCliDefinition.diagnostics.unknownSubcommand.exitCode);
    expect(recorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
    expect(result.stderr.trimEnd()).toBe(
      `${SPX_PROGRAM_NAME} ${validationCliDefinition.domain.commandName}: ${validationCliDefinition.diagnostics.unknownSubcommand.messageLabel}: ${
        expectedEscapedControlArgument(unsafeArgument)
      }`,
    );
    expect(result.stderr).toContain(expectedEscapedControlArgument(unsafeArgument));
    expect(result.stderr).not.toContain(unsafeArgument);
  });

  it("preserves multi-byte Unicode code points unchanged on stderr and runs no stage", async () => {
    const unicodeArgument = sampleLiteralTestValue(VALIDATION_CLI_GENERATOR.unicodeArgument());
    const recorder = createInMemoryValidationDomain({ succeed: true });
    const result = await runValidationInProcess([unicodeArgument], {
      domain: recorder.domain,
      ...inMemoryProductContext,
    });

    expect(result.exitCode).toBe(validationCliDefinition.diagnostics.unknownSubcommand.exitCode);
    expect(recorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
    expect(result.stderr).toContain(unicodeArgument);
  });

  it("rejects escaping path operands and paths below escaping symlink ancestors before running a stage", async () => {
    const escapeRecorder = createInMemoryValidationDomain({ succeed: true });
    const escapeResult = await runValidationInProcess(
      [validationCliDefinition.subcommands.format.commandName, VALIDATION_PIPELINE_DATA.escapingPathOperand],
      { domain: escapeRecorder.domain, ...inMemoryProductContext },
    );

    expect(escapeResult.exitCode).toBe(validationCliDefinition.diagnostics.invalidPathOperand.exitCode);
    expect(escapeResult.stdout).toBe(validationCliEmptyOutput());
    expect(escapeResult.stderr).toContain(validationCliDefinition.diagnostics.invalidPathOperand.messageLabel);
    expect(escapeResult.stderr).toContain(sanitizeCliArgument(VALIDATION_PIPELINE_DATA.escapingPathOperand));
    expect(escapeResult.stderr).toContain(validationCliDefinition.diagnostics.invalidPathOperand.reason);
    expect(escapeResult.stderr).not.toContain(VALIDATION_COMMAND_OUTPUT.FORMATTING_NO_ISSUES);
    expect(escapeRecorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);

    const symlinkName = sampleLiteralTestValue(arbitraryPathSegment());
    const symlinkAncestor = join(IN_MEMORY_VALIDATION_PRODUCT_DIR, symlinkName);
    const escapingSymlinkOperand = join(symlinkName, sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath()));
    const symlinkRecorder = createInMemoryValidationDomain({
      succeed: true,
      resolveCanonicalPath: createInMemoryCanonicalPathResolver({
        [IN_MEMORY_VALIDATION_PRODUCT_DIR]: IN_MEMORY_VALIDATION_PRODUCT_DIR,
        [symlinkAncestor]: IN_MEMORY_VALIDATION_OUTSIDE_DIR,
      }),
    });
    const symlinkResult = await runValidationInProcess(
      [validationCliDefinition.subcommands.format.commandName, escapingSymlinkOperand],
      { domain: symlinkRecorder.domain, ...inMemoryProductContext },
    );

    expect(symlinkResult.exitCode).toBe(validationCliDefinition.diagnostics.invalidPathOperand.exitCode);
    expect(symlinkResult.stdout).toBe(validationCliEmptyOutput());
    expect(symlinkResult.stderr).toContain(validationCliDefinition.diagnostics.invalidPathOperand.messageLabel);
    expect(symlinkResult.stderr).toContain(sanitizeCliArgument(escapingSymlinkOperand));
    expect(symlinkResult.stderr).toContain(validationCliDefinition.diagnostics.invalidPathOperand.reason);
    expect(symlinkRecorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
  });

  it("resolves non-existent in-product operands when invocation directory reaches the product through a symlink", async () => {
    const symlinkRoot = join(IN_MEMORY_VALIDATION_INVOCATION_DIR, "linked-product");
    const operand = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
    const recorder = createInMemoryValidationDomain({
      succeed: true,
      resolveCanonicalPath: createInMemoryCanonicalPathResolver({
        [IN_MEMORY_VALIDATION_PRODUCT_DIR]: IN_MEMORY_VALIDATION_PRODUCT_DIR,
        [symlinkRoot]: IN_MEMORY_VALIDATION_PRODUCT_DIR,
      }),
    });

    const result = await runValidationInProcess(
      [validationCliDefinition.subcommands.format.commandName, operand],
      {
        domain: recorder.domain,
        processCwd: () => symlinkRoot,
        resolveProductDir: () => ({ productDir: IN_MEMORY_VALIDATION_PRODUCT_DIR, isGitRepo: true }),
      },
    );

    expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
    expect(result.stderr).not.toContain(validationCliDefinition.diagnostics.invalidPathOperand.messageLabel);
    expect(recorder.calls).toHaveLength(1);
    expect(recorder.calls[0]?.options.files).toEqual([operand]);
  });

  it("lists all literal flags, variadic paths, and valid --kind values in literal --help", async () => {
    const result = await runValidationInProcess([
      validationCliDefinition.subcommands.literal.commandName,
      validationCliDefinition.commanderHelpOperands.longFlag,
    ]);

    expect(result.exitCode).toBeLessThan(validationCliSuccessExitCodeUpperBound());
    expect(result.stderr).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
    expect(result.stdout).toContain(literalValidationCliOptions.allowlistExisting.flag);
    expect(result.stdout).toContain(literalValidationCliOptions.kind.flag);
    expect(result.stdout).toContain(literalValidationCliOptions.filesWithProblems.flag);
    expect(result.stdout).toContain(literalValidationCliOptions.literals.flag);
    expect(result.stdout).toContain(literalValidationCliOptions.verbose.flag);
    expect(result.stdout).toContain(validationCliDefinition.pathOperands.optionalVariadic);
    expect(result.stdout).not.toContain(VALIDATION_PIPELINE_DATA.skipCircularFlag);
    expect(result.stdout).not.toContain(VALIDATION_PIPELINE_DATA.skipLiteralFlag);
    for (const problemKind of validationLiteralProblemKinds) {
      expect(result.stdout).toContain(problemKind);
    }
  });

  it("exposes only supported common options on each subcommand's --help", async () => {
    for (const definition of Object.values(validationCliDefinition.subcommands)) {
      const result = await runValidationInProcess([
        definition.commandName,
        validationCliDefinition.commanderHelpOperands.longFlag,
      ]);

      expect(result.stdout).toContain(validationCommonCliOptions.quiet.flag);
      if (definition.options.scope) {
        expect(result.stdout).toContain(validationCommonCliOptions.scope.flag);
      } else {
        expect(result.stdout).not.toContain(validationCommonCliOptions.scope.flag);
      }
      if (definition.options.json) {
        expect(result.stdout).toContain(validationCommonCliOptions.json.flag);
      } else {
        expect(result.stdout).not.toContain(validationCommonCliOptions.json.flag);
      }
    }
  });

  it("rejects unknown literal problem kind with sanitized stderr and runs no literal detection", async () => {
    const unsafeKind = sampleLiteralTestValue(
      VALIDATION_CLI_GENERATOR.sanitizationSensitiveInvalidLiteralProblemKind(),
    );
    const recorder = createInMemoryValidationDomain({ succeed: true });
    const result = await runValidationInProcess(
      [
        validationCliDefinition.subcommands.literal.commandName,
        validationCliOptionName(literalValidationCliOptions.kind),
        unsafeKind,
      ],
      { domain: recorder.domain, ...inMemoryProductContext },
    );

    expect(result.exitCode).toBe(validationCliDefinition.diagnostics.unknownLiteralProblemKind.exitCode);
    expect(recorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
    expect(result.stderr).toContain(validationCliDefinition.diagnostics.unknownLiteralProblemKind.messageLabel);
    expect(result.stderr).toContain(expectedEscapedControlArgument(unsafeKind));
    expect(result.stderr).not.toContain(unsafeKind);
    expect(result.stderr).not.toContain(validationCliDefinition.diagnostics.unknownSubcommand.messageLabel);
  });

  it("lists every registered stage's full-pipeline override flag in validation all --help", async () => {
    const result = await runValidationInProcess([
      validationCliDefinition.subcommands.all.commandName,
      validationCliDefinition.commanderHelpOperands.longFlag,
    ]);

    expect(result.exitCode).toBeLessThan(validationCliSuccessExitCodeUpperBound());
    expect(result.stderr).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
    for (const stage of validationPipelineStages) {
      expect(result.stdout).toContain(stage.participation.override.flag);
    }
  });

  it("applies full-pipeline participation overrides with human skip output, quiet suppression, and other stages preserved", async () => {
    for (const targetStage of validationPipelineStages) {
      const observedContexts: ObservedValidationStageContext[] = [];
      const stages = controlledValidationStages(observedContexts);
      const override = targetStage.participation.override;

      const result = await runValidationInProcess(
        [validationCliDefinition.subcommands.all.commandName, override.flag],
        {
          domain: createValidationDomain({ validationStages: stages }),
          ...inMemoryProductContext,
        },
      );

      expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
      expect(extractStepLineMarkers(result.stdout).map((marker) => marker.stepNumber)).toEqual(
        VALIDATION_PIPELINE_DATA.expectedStepNumbers,
      );
      expect(result.stdout).toContain(formatValidationStageSkipOutput(targetStage.name, override.flag));
      expect(observedContexts.map(({ name }) => name)).toEqual(
        stages.filter((stage) => stage.name !== targetStage.name).map((stage) => stage.name),
      );
      for (const stage of stages.filter((candidate) => candidate.name !== targetStage.name)) {
        expect(result.stdout).toContain(formatValidationNoProblemsMessage(stage.name));
      }

      const quietResult = await runValidationInProcess(
        [validationCliDefinition.subcommands.all.commandName, override.flag, validationCommonCliOptions.quiet.flag],
        {
          domain: createValidationDomain({ validationStages: controlledValidationStages() }),
          ...inMemoryProductContext,
        },
      );
      expect(quietResult.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
      expect(quietResult.stdout).not.toContain(formatValidationStageSkipOutput(targetStage.name, override.flag));
      expect(quietResult.stdout.trim()).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
    }
  });

  it("emits a structured skipped sentinel in JSON mode with and without --quiet", async () => {
    for (
      const targetStage of [
        validationPipelineStages.find((stage) => stage.name === VALIDATION_PIPELINE_DATA.stageNames.CIRCULAR),
        validationPipelineStages.find((stage) => stage.name === VALIDATION_PIPELINE_DATA.stageNames.LITERAL),
      ]
    ) {
      expect(targetStage).toBeDefined();
      const stage = targetStage!;
      const override = stage.participation.override;

      for (const extraArgs of [[], [validationCommonCliOptions.quiet.flag]]) {
        const result = await runValidationInProcess(
          [
            validationCliDefinition.subcommands.all.commandName,
            override.flag,
            ...extraArgs,
            validationCommonCliOptions.json.flag,
          ],
          {
            domain: createValidationDomain({ validationStages: controlledValidationStages() }),
            ...inMemoryProductContext,
          },
        );
        const output = JSON.parse(result.stdout) as AllValidationJsonOutput;
        const skipped = output.steps.find((step) => step.name === stage.name);

        expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
        expect(result.stderr).toBe(validationCliEmptyOutput());
        expect(result.stdout).not.toContain(formatValidationStageSkipOutput(stage.name, override.flag));
        expect(skipped?.output).toEqual(
          JSON.parse(formatValidationStageSkipJsonOutput(stage.participation.skipReason, skipped?.durationMs ?? 0)),
        );
      }
    }
  });

  it("emits exactly one aggregate JSON document with ordered stages in --json and --quiet --json modes", async () => {
    for (
      const args of [
        [validationCliDefinition.subcommands.all.commandName, validationCommonCliOptions.json.flag],
        [
          validationCliDefinition.subcommands.all.commandName,
          validationCommonCliOptions.quiet.flag,
          validationCommonCliOptions.json.flag,
        ],
      ]
    ) {
      const result = await runValidationInProcess(args, {
        domain: createValidationDomain({ validationStages: controlledValidationStages() }),
        ...inMemoryProductContext,
      });
      const output = JSON.parse(result.stdout) as AllValidationJsonOutput;

      expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
      expect(result.stderr).toBe(validationCliEmptyOutput());
      expect(output).toEqual(expect.objectContaining({
        [ALL_VALIDATION_JSON_FIELD.SUCCESS]: true,
        [ALL_VALIDATION_JSON_FIELD.DURATION_MS]: expect.any(Number),
        [ALL_VALIDATION_JSON_FIELD.STEPS]: expect.any(Array),
      }));
      expect(output.steps).toHaveLength(validationPipelineStages.length);
      expect(output.steps.map((step) => step.name)).toEqual(validationPipelineStages.map((stage) => stage.name));
      for (const step of output.steps) {
        expect(step).toEqual(expect.objectContaining({
          [ALL_VALIDATION_JSON_FIELD.NAME]: expect.any(String),
          [ALL_VALIDATION_JSON_FIELD.EXIT_CODE]: VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
          [ALL_VALIDATION_JSON_FIELD.STDOUT]: expect.any(String),
          [ALL_VALIDATION_JSON_FIELD.STDERR]: expect.any(String),
        }));
        expect(Object.hasOwn(step, ALL_VALIDATION_JSON_FIELD.OUTPUT)).toBe(true);
      }
    }
  });

  it("preserves production scope for participating stages when one stage is overridden", async () => {
    const observedContexts: ObservedValidationStageContext[] = [];
    const stages = controlledValidationStages(observedContexts);
    const overriddenStage = stages[0];
    const override = overriddenStage.participation.override;

    const result = await runValidationInProcess(
      [
        validationCliDefinition.subcommands.all.commandName,
        validationCommonCliOptions.scope.flag,
        VALIDATION_SCOPES.PRODUCTION,
        override.flag,
      ],
      {
        domain: createValidationDomain({ validationStages: stages }),
        ...inMemoryProductContext,
      },
    );

    expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
    expect(observedContexts).toHaveLength(stages.length - 1);
    expect(observedContexts.map(({ name }) => name)).toEqual(
      stages.filter((stage) => stage.name !== overriddenStage.name).map((stage) => stage.name),
    );
    expect(observedContexts.every(({ context }) => context.scope === VALIDATION_SCOPES.PRODUCTION)).toBe(true);
  });
});

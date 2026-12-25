import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  deriveValidationAllOverrideCliOptions,
  validationAllOverrideCliOptions,
  validationOptionPropertyName,
} from "@/interfaces/cli/validation";
import {
  literalValidationCliOptions,
  VALIDATION_EMPTY_CLI_OPERAND,
  validationAllBuiltInCliOptions,
  validationCliDefinition,
  validationCommonCliOptions,
} from "@/interfaces/cli/validation-contract";
import { sanitizeCliArgument } from "@/lib/sanitize-cli-argument";
import { validationPipelineStages } from "@/validation/registry";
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
  IN_MEMORY_VALIDATION_OUTSIDE_DIR,
  IN_MEMORY_VALIDATION_PRODUCT_DIR,
  runValidationInProcess,
  validationCliEmptyOutput,
  validationCliOptionName,
} from "@testing/harnesses/validation/cli-in-memory";
import {
  COLLIDING_OVERRIDE_METADATA_TEST_FLAG,
  OVERRIDE_METADATA_TEST_FLAG,
  UNSUPPORTED_OVERRIDE_METADATA_FLAGS,
  validationOverrideMetadataTestStage,
} from "@testing/harnesses/validation/pipeline-in-memory";

const inMemoryProductContext = {
  processCwd: () => IN_MEMORY_VALIDATION_PRODUCT_DIR,
  resolveProductDir: () => ({ productDir: IN_MEMORY_VALIDATION_PRODUCT_DIR, isGitRepo: true }),
};

describe("spx validation dispatch compliance", () => {
  it("routes every registered subcommand and alias to its intended real handler", async () => {
    for (const definition of Object.values(validationCliDefinition.subcommands)) {
      const operands = definition.alias === undefined
        ? [definition.commandName]
        : [definition.commandName, definition.alias];
      for (const operand of operands) {
        const recorder = createInMemoryValidationDomain({ succeed: true });
        const result = await runValidationInProcess([operand], {
          domain: recorder.domain,
          ...inMemoryProductContext,
        });

        expect(result.exitCode).toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
        expect(recorder.calls).toHaveLength(1);
        expect(recorder.calls[0]?.commandName).toBe(definition.commandName);
      }
    }
  });

  it("emits unknown-subcommand diagnostics passed through sanitizeCliArgument on stderr with non-zero exit", async () => {
    const candidates = [
      sampleLiteralTestValue(VALIDATION_CLI_GENERATOR.unknownSubcommand()),
      sampleLiteralTestValue(VALIDATION_CLI_GENERATOR.controlArgument()),
      sampleLiteralTestValue(VALIDATION_CLI_GENERATOR.unicodeArgument()),
      sampleLiteralTestValue(VALIDATION_CLI_GENERATOR.overlengthPrintableSubcommand()),
    ];

    for (const candidate of candidates) {
      const recorder = createInMemoryValidationDomain({ succeed: true });
      const result = await runValidationInProcess([candidate], {
        domain: recorder.domain,
        ...inMemoryProductContext,
      });

      expect(result.exitCode).toBe(validationCliDefinition.diagnostics.unknownSubcommand.exitCode);
      expect(recorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
      expect(result.stderr).toContain(validationCliDefinition.diagnostics.unknownSubcommand.messageLabel);
      expect(result.stderr).toContain(sanitizeCliArgument(candidate));
    }
  });

  it("derives exactly one full-pipeline override flag per stage and scopes overrides exclusively to validation all", async () => {
    const descriptorOwnedOptions = validationPipelineStages.map((stage) => {
      const override = stage.participation.override;
      return {
        stageName: stage.name,
        flag: override.flag,
        description: override.description,
        reason: stage.participation.skipReason,
        optionPropertyName: validationOptionPropertyName(override.flag),
      };
    });
    expect(validationAllOverrideCliOptions).toEqual(descriptorOwnedOptions);

    for (const flag of UNSUPPORTED_OVERRIDE_METADATA_FLAGS) {
      expect(() => deriveValidationAllOverrideCliOptions([validationOverrideMetadataTestStage(flag)])).toThrow();
    }
    expect(() =>
      deriveValidationAllOverrideCliOptions([
        validationOverrideMetadataTestStage(OVERRIDE_METADATA_TEST_FLAG),
        validationOverrideMetadataTestStage(COLLIDING_OVERRIDE_METADATA_TEST_FLAG),
      ])
    ).toThrow();
    for (
      const flag of [
        validationAllBuiltInCliOptions.fix.flag,
        validationCommonCliOptions.scope.flag,
        validationCommonCliOptions.quiet.flag,
        validationCommonCliOptions.json.flag,
        validationCliDefinition.commanderHelpOperands.longFlag,
      ]
    ) {
      expect(() => deriveValidationAllOverrideCliOptions([validationOverrideMetadataTestStage(flag)])).toThrow();
    }

    const overrides = validationPipelineStages.map((stage) => stage.participation.override);
    for (const definition of Object.values(validationCliDefinition.subcommands)) {
      if (definition.commandName === validationCliDefinition.subcommands.all.commandName) continue;
      for (const override of overrides) {
        const recorder = createInMemoryValidationDomain({ succeed: true });
        const result = await runValidationInProcess([definition.commandName, override.flag], {
          domain: recorder.domain,
          ...inMemoryProductContext,
        });

        expect(result.exitCode).not.toBe(VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS);
        expect(result.stdout).toBe(validationCliEmptyOutput());
        expect(result.stderr).toContain(override.flag);
        expect(recorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
      }
    }
  });

  it("rejects invalid --kind values before literal detection with sanitized kind on stderr", async () => {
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
  });

  it("never invokes a stage handler during path-escape or symlink-escape dispatch failures", async () => {
    const escapeRecorder = createInMemoryValidationDomain({ succeed: true });
    const escapeResult = await runValidationInProcess(
      [validationCliDefinition.subcommands.format.commandName, VALIDATION_PIPELINE_DATA.escapingPathOperand],
      { domain: escapeRecorder.domain, ...inMemoryProductContext },
    );
    expect(escapeResult.exitCode).toBe(validationCliDefinition.diagnostics.invalidPathOperand.exitCode);
    expect(escapeRecorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);

    const symlinkName = sampleLiteralTestValue(arbitraryPathSegment());
    const symlinkAncestor = join(IN_MEMORY_VALIDATION_PRODUCT_DIR, symlinkName);
    const escapingOperand = join(symlinkName, sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath()));
    const symlinkRecorder = createInMemoryValidationDomain({
      succeed: true,
      resolveCanonicalPath: createInMemoryCanonicalPathResolver({
        [IN_MEMORY_VALIDATION_PRODUCT_DIR]: IN_MEMORY_VALIDATION_PRODUCT_DIR,
        [symlinkAncestor]: IN_MEMORY_VALIDATION_OUTSIDE_DIR,
      }),
    });
    const symlinkResult = await runValidationInProcess(
      [validationCliDefinition.subcommands.format.commandName, escapingOperand],
      { domain: symlinkRecorder.domain, ...inMemoryProductContext },
    );
    expect(symlinkResult.exitCode).toBe(validationCliDefinition.diagnostics.invalidPathOperand.exitCode);
    expect(symlinkRecorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
  });

  it("never invokes a stage handler when Commander rejects an unknown option", async () => {
    const unknownOption = sampleLiteralTestValue(VALIDATION_CLI_GENERATOR.unknownOption());
    const recorder = createInMemoryValidationDomain({ succeed: true });
    const result = await runValidationInProcess([unknownOption], {
      domain: recorder.domain,
      ...inMemoryProductContext,
    });

    expect(result.exitCode).not.toBeLessThan(validationCliSuccessExitCodeUpperBound());
    expect(result.stderr).toContain(unknownOption);
    expect(recorder.calls).toHaveLength(VALIDATION_EMPTY_CLI_OPERAND.length);
  });
});

/**
 * Pure in-memory Level 1 formatting validation harness: registry ordering,
 * dprint argument properties, and subprocess/config compliance over injected
 * runners and in-memory file trees.
 *
 * @module testing/harnesses/validation/formatting
 */

import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { join } from "node:path";

import { expect } from "vitest";
import { stringify } from "yaml";

import { FORMATTING_COMMAND_OUTPUT, formattingCommand } from "@/commands/validation/formatting";
import { formattingValidationLanguage } from "@/validation/languages/formatting";
import { markdownValidationLanguage } from "@/validation/languages/markdown";
import { typescriptValidationLanguage } from "@/validation/languages/typescript";
import { validationPipelineStages, validationRegistry } from "@/validation/registry";
import {
  buildDprintCheckArgs,
  DPRINT_CHECK_SUBCOMMAND,
  DPRINT_CONFIG_FILENAME,
  DPRINT_EXCLUDES_OPTION,
  DPRINT_EXECUTABLE_SPECIFIER,
  type FormattingValidationContext,
  validateFormatting,
} from "@/validation/steps/formatting";
import type { ValidationWritableStream } from "@/validation/steps/subprocess-output";
import { arbitraryDomainLiteral, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { arbitraryDprintFileArguments, FORMATTING_VALIDATION_DATA } from "@testing/generators/validation/formatting";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { RecordingSpawnOptionsRunner } from "@testing/harnesses/validation/subprocess";
import { describe, it } from "@testing/harnesses/vitest-registration";

// Independent oracle for the spawned dprint path: resolved here from the
// source-owned specifier rather than via the production resolveDprintCommand(),
// so a defect in that resolver is caught instead of mirrored.
const EXPECTED_DPRINT_COMMAND = createRequire(import.meta.url).resolve(DPRINT_EXECUTABLE_SPECIFIER);
const IN_MEMORY_FORMATTING_PRODUCT_DIR = "/in-memory-formatting-product";

class RecordingFormattingWritable extends EventEmitter implements ValidationWritableStream {
  readonly chunks: string[] = [];

  write(chunk: string | Uint8Array): boolean {
    this.chunks.push(Buffer.from(chunk).toString());
    return true;
  }
}

export function registerFormattingMappingEvidence(): void {
  describe("dprint maps registry order", () => {
    it("maps language descriptors to contiguous registry stage segments", () => {
      const stageNames = validationPipelineStages.map((stage) => stage.name);
      const typescriptNames = typescriptValidationLanguage.stages.map((stage) => stage.name);
      const markdownNames = markdownValidationLanguage.stages.map((stage) => stage.name);
      const formattingNames = formattingValidationLanguage.stages.map((stage) => stage.name);

      expect(validationRegistry.languages).toEqual([
        typescriptValidationLanguage,
        markdownValidationLanguage,
        formattingValidationLanguage,
      ]);
      expect(stageNames).toEqual([...typescriptNames, ...markdownNames, ...formattingNames]);
    });
  });
}

export function registerFormattingPropertyEvidence(): void {
  describe("dprint argument construction", () => {
    it("is deterministic and preserves file and exclude scopes", () => {
      assertProperty(
        arbitraryDprintFileArguments().chain((excludes) =>
          arbitraryDprintFileArguments().map((files) => ({ excludes, files }))
        ),
        ({ excludes, files }) => {
          const first = buildDprintCheckArgs({ excludes, files });
          const second = buildDprintCheckArgs({ excludes, files });
          expect(first).toEqual(second);
          expect(first[0]).toBe(FORMATTING_VALIDATION_DATA.expectedDprintCheckSubcommand);
          expect(first.slice(1, 1 + (excludes.length > 0 ? excludes.length + 1 : 0))).toEqual(
            excludes.length > 0
              ? [FORMATTING_VALIDATION_DATA.expectedDprintExcludesOption, ...excludes]
              : [],
          );
          const terminatorIndex = first.indexOf(FORMATTING_VALIDATION_DATA.expectedDprintOptionsTerminator);
          expect(files.length > 0 ? first.slice(terminatorIndex + 1) : []).toEqual(files);
          expect(first.includes(FORMATTING_VALIDATION_DATA.expectedDprintOptionsTerminator))
            .toBe(files.length > 0);
        },
        { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
      );
    });
  });
}

export function registerFormattingComplianceEvidence(): void {
  describe("formatting subprocess and configuration compliance", () => {
    it("captures and forwards subprocess streams once from the supplied product directory", async () => {
      const stdoutChunk = sampleLiteralTestValue(arbitraryDomainLiteral());
      const stderrChunk = sampleLiteralTestValue(arbitraryDomainLiteral());
      const runner = new RecordingSpawnOptionsRunner({
        script: { stdout: stdoutChunk, stderr: stderrChunk },
      });
      const stdout = new RecordingFormattingWritable();
      const stderr = new RecordingFormattingWritable();
      const productDir = IN_MEMORY_FORMATTING_PRODUCT_DIR;
      const result = await validateFormatting({ productDir }, runner, { stdout, stderr });

      expect(result.output).toBe(`${stdoutChunk}${stderrChunk}`);
      expect(stdout.chunks).toEqual([stdoutChunk]);
      expect(stderr.chunks).toEqual([stderrChunk]);
      expect(runner.commands).toEqual([EXPECTED_DPRINT_COMMAND]);
      expect(runner.args).toEqual([[DPRINT_CHECK_SUBCOMMAND]]);
      expect(runner.spawnOptions?.cwd).toBe(productDir);
    });

    it("forwards configured validation excludes additively", async () => {
      const productDir = IN_MEMORY_FORMATTING_PRODUCT_DIR;
      const files = createInMemoryFileTree();
      files.writeDirectory(productDir);
      await files.writeText(
        join(productDir, FORMATTING_VALIDATION_DATA.validationConfigFilename),
        stringify({
          validation: {
            paths: { exclude: [FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName] },
          },
        }),
      );
      const dprintConfigPath = join(productDir, DPRINT_CONFIG_FILENAME);
      const contexts: FormattingValidationContext[] = [];
      const runner = new RecordingSpawnOptionsRunner();
      const result = await formattingCommand(
        { cwd: productDir },
        {
          files,
          pathExists: (path) => path === dprintConfigPath,
          isDirectory: () => false,
          validateFormatting: async (context) => {
            contexts.push(context);
            return validateFormatting(context, runner);
          },
        },
      );

      expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.passExitCode);
      expect(contexts).toEqual([
        expect.objectContaining({
          productDir,
          excludes: [FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName],
        }),
      ]);
      expect(runner.args).toEqual([
        [
          DPRINT_CHECK_SUBCOMMAND,
          DPRINT_EXCLUDES_OPTION,
          FORMATTING_VALIDATION_DATA.narrowedScopeDirectoryName,
        ],
      ]);
    });

    it("skips when the product has no dprint config", async () => {
      const productDir = IN_MEMORY_FORMATTING_PRODUCT_DIR;
      const files = createInMemoryFileTree();
      files.writeDirectory(productDir);
      const contexts: FormattingValidationContext[] = [];
      const result = await formattingCommand(
        { cwd: productDir },
        {
          files,
          pathExists: () => false,
          isDirectory: () => false,
          validateFormatting: async (context) => {
            contexts.push(context);
            return { success: false, output: "" };
          },
        },
      );
      expect(result.exitCode).toBe(FORMATTING_VALIDATION_DATA.passExitCode);
      expect(result.output).toContain(FORMATTING_COMMAND_OUTPUT.NO_CONFIG_SKIP_REASON);
      expect(contexts).toHaveLength(0);
    });
  });
}

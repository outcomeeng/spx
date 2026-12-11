/**
 * Formatting validation command.
 *
 * Runs dprint in check mode for code formatting. Like markdown validation,
 * dprint is an always-present tool with no discovery or skip path. Participation
 * and automatic path scope derive from the resolved `spx.config.*` validation
 * configuration, while explicit caller scope bypasses wrapper path filters.
 */

import { existsSync, statSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";

import { resolveConfig } from "@/config/index";
import { normalizePathPrefix } from "@/config/primitives/path-filter";
import type { FileTree } from "@/lib/file-system/file-tree";
import {
  VALIDATION_PATH_TOOL_SUBSECTIONS,
  type ValidationConfig,
  validationConfigDescriptor,
} from "@/validation/config/descriptor";
import {
  pathPassesValidationFilter,
  validationPathFilterExcludes,
  validationPathFilterForTool,
  validationPathFilterHasNoMatchingIncludes,
} from "@/validation/config/path-filter";
import {
  DPRINT_CONFIG_FILENAME,
  type FormattingValidationContext,
  type FormattingValidationResult,
  validateFormatting,
} from "@/validation/steps/formatting";
import {
  discardValidationSubprocessOutputStreams,
  type ValidationSubprocessOutputStreams,
} from "@/validation/steps/subprocess-output";
import {
  formatValidationConfigProblemMessage,
  VALIDATION_COMMAND_OUTPUT,
  VALIDATION_STAGE_DISPLAY_NAMES,
} from "./messages";
import {
  type FormattingCommandOptions,
  VALIDATION_STREAMED_TERMINAL_OUTPUT,
  type ValidationCommandResult,
} from "./types";

export interface FormattingCommandDependencies {
  readonly validateFormatting: typeof validateFormatting;
  readonly files?: FileTree;
  readonly pathExists?: (path: string) => boolean;
  readonly isDirectory?: (path: string) => boolean;
}

const defaultFormattingCommandDependencies: FormattingCommandDependencies = {
  validateFormatting,
};

export const FORMATTING_COMMAND_OUTPUT = {
  NO_ISSUES: VALIDATION_COMMAND_OUTPUT.FORMATTING_NO_ISSUES,
  FAILURE_SUMMARY: VALIDATION_COMMAND_OUTPUT.FORMATTING_FAILURE_SUMMARY,
  EMPTY_SCOPE_REASON: "no files in scope",
  NO_CONFIG_SKIP_REASON: `no ${DPRINT_CONFIG_FILENAME} at product root`,
} as const;

const FORMATTING_CONFIG_ERROR_MESSAGE = formatValidationConfigProblemMessage(
  VALIDATION_STAGE_DISPLAY_NAMES.FORMATTING,
  "configuration error",
);
const DPRINT_RECURSIVE_DIRECTORY_GLOB_SUFFIX = "/**/*";

/**
 * Run formatting validation.
 *
 * @param options - Command options including cwd and optional file scoping
 * @returns Command result with exit code and output
 */
export async function formattingCommand(
  options: FormattingCommandOptions,
  dependencies: FormattingCommandDependencies = defaultFormattingCommandDependencies,
): Promise<ValidationCommandResult> {
  const { cwd, files, json, outputStreams, quiet, streamedPipelineOutput } = options;
  const startTime = Date.now();

  const loaded = await resolveConfig(cwd, [validationConfigDescriptor], dependencies.files);
  if (!loaded.ok) {
    return {
      exitCode: 1,
      output: `${FORMATTING_CONFIG_ERROR_MESSAGE} — ${loaded.error}`,
      durationMs: Date.now() - startTime,
    };
  }
  const validationConfig = loaded.value[validationConfigDescriptor.section] as ValidationConfig;

  // A product without a root dprint.jsonc has no formatting contract to enforce.
  // Skipping here keeps a personal global dprint config from deciding the
  // verdict — dprint's upward config discovery would otherwise reach it.
  const hasDprintConfig = dependencies.pathExists
    ? dependencies.pathExists(join(cwd, DPRINT_CONFIG_FILENAME))
    : existsSync(join(cwd, DPRINT_CONFIG_FILENAME));
  if (!hasDprintConfig) {
    const output = quiet
      ? ""
      : `${VALIDATION_STAGE_DISPLAY_NAMES.FORMATTING}: skipped (${FORMATTING_COMMAND_OUTPUT.NO_CONFIG_SKIP_REASON})`;
    return { exitCode: 0, output, durationMs: Date.now() - startTime };
  }

  const pathFilter = validationPathFilterForTool(
    validationConfig.paths,
    VALIDATION_PATH_TOOL_SUBSECTIONS.FORMATTING,
  );

  // dprint runs with cwd === productDir and resolves relative paths against it,
  // so a relative scope passes through unchanged while an absolute scope is
  // relativized to the product directory — an absolute path does not match dprint's
  // product-relative include globs.
  const hasExplicitScope = files !== undefined && files.length > 0;
  const contexts = formattingValidationContexts(cwd, files, pathFilter, dependencies.isDirectory);
  const scopedFiles = contexts.flatMap((context) => context.files ?? []);

  if ((hasExplicitScope && scopedFiles.length === 0) || contexts.length === 0) {
    const output = quiet
      ? ""
      : `${VALIDATION_STAGE_DISPLAY_NAMES.FORMATTING}: skipped (${FORMATTING_COMMAND_OUTPUT.EMPTY_SCOPE_REASON})`;
    return { exitCode: 0, output, durationMs: Date.now() - startTime };
  }

  const results: FormattingValidationResult[] = [];
  const subprocessOutputStreams = outputStreams ?? discardValidationSubprocessOutputStreams;
  for (const context of contexts) {
    results.push(await dependencies.validateFormatting(context, undefined, subprocessOutputStreams));
  }
  const durationMs = Date.now() - startTime;

  if (results.every((result) => result.success)) {
    return { exitCode: 0, output: quiet ? "" : FORMATTING_COMMAND_OUTPUT.NO_ISSUES, durationMs };
  }

  const detail = results
    .filter((result) => !result.success)
    .flatMap((result) => [result.output, result.error])
    .filter((output): output is string => output !== undefined)
    .filter((output) => output.length > 0)
    .join("\n");
  const output = [FORMATTING_COMMAND_OUTPUT.FAILURE_SUMMARY, detail].filter((line) => line.length > 0).join("\n");
  const terminalOutput = formattingTerminalOutput(results, outputStreams, json, streamedPipelineOutput);
  return { exitCode: 1, output, terminalOutput, durationMs };
}

function formattingValidationContexts(
  productDir: string,
  files: readonly string[] | undefined,
  pathFilter: Parameters<typeof pathPassesValidationFilter>[1],
  isDirectory?: (path: string) => boolean,
): FormattingValidationContext[] {
  if (files === undefined || files.length === 0) {
    if (validationPathFilterHasNoMatchingIncludes(pathFilter)) return [];
    const automaticFiles = pathFilter.include
      ?.map((path) => normalizeFormattingPathOperand(productDir, path, isDirectory));
    return [{
      productDir,
      files: automaticFiles !== undefined && automaticFiles.length > 0 ? automaticFiles : undefined,
      excludes: validationPathFilterExcludes(pathFilter),
    }];
  }
  const relativeFiles = files.map((filePath) => isAbsolute(filePath) ? relative(productDir, filePath) : filePath);
  return [{
    productDir,
    files: relativeFiles.map((filePath) => normalizeFormattingPathOperand(productDir, filePath, isDirectory)),
    excludes: [],
  }];
}

function formattingTerminalOutput(
  results: readonly FormattingValidationResult[],
  outputStreams: ValidationSubprocessOutputStreams | undefined,
  json: boolean | undefined,
  streamedPipelineOutput: boolean | undefined,
): string | undefined {
  if (json === true || outputStreams === undefined) {
    return undefined;
  }
  const errors = results.flatMap((result) => result.error === undefined ? [] : [result.error]);
  if (errors.length > 0) {
    return [FORMATTING_COMMAND_OUTPUT.FAILURE_SUMMARY, ...errors].join("\n");
  }
  return streamedPipelineOutput === true
    ? VALIDATION_STREAMED_TERMINAL_OUTPUT
    : FORMATTING_COMMAND_OUTPUT.FAILURE_SUMMARY;
}

function normalizeFormattingPathOperand(
  productDir: string,
  relativePath: string,
  isDirectory?: (path: string) => boolean,
): string {
  if (isFormattingFileOperand(productDir, relativePath, isDirectory)) {
    return relativePath;
  }
  const normalizedDirectory = normalizePathPrefix(relativePath);
  if (normalizedDirectory.length === 0) {
    return DPRINT_RECURSIVE_DIRECTORY_GLOB_SUFFIX.slice(1);
  }
  return `${normalizedDirectory}${DPRINT_RECURSIVE_DIRECTORY_GLOB_SUFFIX}`;
}

function isFormattingFileOperand(
  productDir: string,
  relativePath: string,
  isDirectory?: (path: string) => boolean,
): boolean {
  const absolutePath = join(productDir, relativePath);
  if (isDirectory !== undefined) {
    return !isDirectory(absolutePath);
  }
  return !existsSync(absolutePath) || !statSync(absolutePath).isDirectory();
}

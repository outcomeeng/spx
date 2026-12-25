import { CommanderError } from "commander";
import type { statSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  allCommand,
  circularCommand,
  formattingCommand,
  knipCommand,
  lintCommand,
  literalCommand,
  markdownCommand,
  typescriptCommand,
} from "@/commands/validation";
import { formatValidationNoProblemsMessage, VALIDATION_COMMAND_OUTPUT } from "@/commands/validation/messages";
import { resolveConfig } from "@/config/index";
import type { ResolvedProductDir } from "@/domains/config/root";
import type { Domain } from "@/interfaces/cli/domain";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { createValidationDomain, type ValidationCommandHandlers, validationDomain } from "@/interfaces/cli/validation";
import {
  VALIDATION_EMPTY_CLI_OPERAND,
  VALIDATION_OPTION_OPERAND_SEPARATOR,
  validationCliDefinition,
  validationCommonCliOptions,
} from "@/interfaces/cli/validation-contract";
import type { PathCanonicalizer } from "@/lib/file-system/pathContainment";
import type { ValidationStage } from "@/validation/languages/types";
import { validationPipelineStages } from "@/validation/registry";
import { DPRINT_CONFIG_FILENAME } from "@/validation/steps/formatting";
import { VALIDATION_SCOPES } from "@/validation/types";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { VALIDATION_PIPELINE_DATA } from "@testing/generators/validation/validation";
import { createInMemoryFileTree, type InMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

const HEX_RADIX = 16;
const HEX_ESCAPE_WIDTH = 2;
const LAST_ASCII_CONTROL_CODE_POINT = 0x1f;
const DELETE_CONTROL_CODE_POINT = 0x7f;
const CONTROL_ESCAPE_PREFIX = `${String.fromCodePoint(0x5c)}x`;

export const IN_MEMORY_VALIDATION_PRODUCT_DIR = "/in-memory-validation-product";
export const IN_MEMORY_VALIDATION_OUTSIDE_DIR = "/in-memory-validation-outside";
export const IN_MEMORY_VALIDATION_INVOCATION_DIR = "/in-memory-validation-invocation";

export interface ValidationCliResult {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

export interface ValidationInProcessOptions {
  readonly domain?: Domain;
  readonly processCwd?: () => string;
  readonly resolveProductDir?: (cwd: string) => ResolvedProductDir;
  readonly writeStdout?: (output: string) => void;
}

export interface ValidationHandlerCall {
  readonly commandName: string;
  readonly options: Readonly<Record<string, unknown>>;
}

export interface RecordingValidationDomain {
  readonly calls: readonly ValidationHandlerCall[];
  readonly domain: Domain;
}

export interface ValidationCliOptionDefinition {
  readonly flag: string;
}

export interface InMemoryValidationDomainOptions {
  readonly productDir?: string;
  readonly succeed?: boolean;
  readonly validationStages?: readonly ValidationStage[];
  readonly resolveCanonicalPath?: PathCanonicalizer;
  readonly files?: InMemoryFileTree;
  readonly commandHandlers?: Partial<ValidationCommandHandlers>;
}

export function validationCliOptionName(option: ValidationCliOptionDefinition): string {
  const name = option.flag.split(VALIDATION_OPTION_OPERAND_SEPARATOR).at(0);
  return name ?? option.flag;
}

export function validationCliEmptyOutput(): string {
  return validationCliDefinition.domain.commandName.slice(
    VALIDATION_EMPTY_CLI_OPERAND.length,
    VALIDATION_EMPTY_CLI_OPERAND.length,
  );
}

export function expectedEscapedControlArgument(value: string): string {
  return Array.from(value, (character) => {
    const codePoint = character.codePointAt(0);
    if (
      codePoint === undefined
      || (codePoint > LAST_ASCII_CONTROL_CODE_POINT && codePoint !== DELETE_CONTROL_CODE_POINT)
    ) {
      return character;
    }
    return CONTROL_ESCAPE_PREFIX + codePoint.toString(HEX_RADIX).padStart(HEX_ESCAPE_WIDTH, "0");
  }).join("");
}

/** The `--scope` operand pair selecting the production scope. */
export function validationProductionScopeOperands(): readonly string[] {
  return [validationCommonCliOptions.scope.flag, VALIDATION_SCOPES.PRODUCTION];
}

/** A sampled product-relative source file path for positional-operand dispatch. */
export function sampleValidationSourceFilePath(): string {
  return sampleLiteralTestValue(LITERAL_TEST_GENERATOR.sourceFilePath());
}

/** The directory containing a sampled product-relative source file path. */
export function sampleValidationSourceDirectoryPath(): string {
  return dirname(sampleValidationSourceFilePath());
}

/** Resolves canonical paths strictly from an in-memory map without touching the filesystem. */
export function createInMemoryCanonicalPathResolver(
  entries: Readonly<Record<string, string>>,
): PathCanonicalizer {
  return (candidate) => entries[candidate];
}

export async function runValidationInProcess(
  args: readonly string[],
  options: ValidationInProcessOptions = {},
): Promise<ValidationCliResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const program = createCliProgram({
    domains: [options.domain ?? validationDomain],
    processCwd: options.processCwd,
    resolveProductDir: options.resolveProductDir,
    writeStdout: (output) => {
      stdout.push(output);
      options.writeStdout?.(output);
    },
    writeStderr: (output) => stderr.push(output),
    setExitCode: () => undefined,
    exit: (exitCode) => {
      throw new CommanderError(
        exitCode,
        validationCliDefinition.domain.commandName,
        validationCliEmptyOutput(),
      );
    },
  });

  program.exitOverride();
  program.configureOutput({
    writeErr: (value) => stderr.push(value),
    writeOut: (value) => stdout.push(value),
  });

  try {
    await program.parseAsync(
      [validationCliDefinition.domain.commandName, ...args],
      { from: SPX_COMMANDER_PARSE_SOURCE },
    );
    return {
      exitCode: VALIDATION_EMPTY_CLI_OPERAND.length,
      stderr: stderr.join(validationCliEmptyOutput()),
      stdout: stdout.join(validationCliEmptyOutput()),
    };
  } catch (error) {
    const exitCode = commanderExitCode(error);
    if (exitCode !== undefined) {
      return {
        exitCode,
        stderr: stderr.join(validationCliEmptyOutput()),
        stdout: stdout.join(validationCliEmptyOutput()),
      };
    }
    throw error;
  }
}

function buildControlledStages(succeed: boolean): readonly ValidationStage[] {
  return validationPipelineStages.map((stage): ValidationStage => ({
    ...stage,
    failsPipeline: true,
    run: async () => ({
      exitCode: succeed ? VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS : VALIDATION_PIPELINE_DATA.exitCodes.FAILURE,
      output: succeed ? formatValidationNoProblemsMessage(stage.name) : `${stage.name} failed`,
    }),
  }));
}

/**
 * Builds a validation CLI domain wired to every real command handler with pure
 * in-memory collaborators (no filesystem, no subprocesses), recording every
 * dispatched handler call alongside its normalized options.
 */
export function createInMemoryValidationDomain(
  options: InMemoryValidationDomainOptions = {},
): RecordingValidationDomain {
  const productDir = options.productDir ?? IN_MEMORY_VALIDATION_PRODUCT_DIR;
  const succeed = options.succeed ?? true;
  const files = options.files ?? createInMemoryFileTree();
  files.writeDirectory(productDir);
  const calls: ValidationHandlerCall[] = [];
  const dprintConfigPath = join(productDir, DPRINT_CONFIG_FILENAME);
  const stages = options.validationStages ?? buildControlledStages(succeed);
  const resolveCanonicalPath = options.resolveCanonicalPath
    ?? createInMemoryCanonicalPathResolver({ [productDir]: productDir });
  const absentTypeScript = () => ({ present: false as const });
  const failingTypeScript = () => ({ present: true as const });

  const commandHandlers: ValidationCommandHandlers = {
    all: async (commandOptions) => {
      calls.push({ commandName: validationCliDefinition.subcommands.all.commandName, options: { ...commandOptions } });
      return allCommand(commandOptions, { stages });
    },
    circular: async (commandOptions) => {
      calls.push({
        commandName: validationCliDefinition.subcommands.circular.commandName,
        options: { ...commandOptions },
      });
      return circularCommand(commandOptions, {
        files,
        detectTypeScript: succeed ? absentTypeScript : failingTypeScript,
        validateCircularDependencies: async () => ({
          success: succeed,
          circularDependencies: succeed
            ? []
            : [
              [
                VALIDATION_PIPELINE_DATA.circularSkipASourceSegments.join("/"),
                VALIDATION_PIPELINE_DATA.circularSkipBSourceSegments.join("/"),
              ],
            ],
        }),
      });
    },
    format: async (commandOptions) => {
      calls.push({
        commandName: validationCliDefinition.subcommands.format.commandName,
        options: { ...commandOptions },
      });
      return formattingCommand(commandOptions, {
        files,
        pathExists: (candidate) => candidate === dprintConfigPath,
        isDirectory: () => false,
        validateFormatting: async () => ({
          success: succeed,
          output: succeed ? "" : VALIDATION_COMMAND_OUTPUT.FORMATTING_FAILURE_SUMMARY,
        }),
      });
    },
    knip: async (commandOptions) => {
      calls.push({
        commandName: validationCliDefinition.subcommands.knip.commandName,
        options: { ...commandOptions },
      });
      return knipCommand(commandOptions, {
        files,
        detectTypeScript: succeed ? absentTypeScript : failingTypeScript,
        discoverTool: async (tool) => ({
          found: true,
          location: { tool, path: "/in-memory/bin/knip", source: "bundled" },
        }),
        validateKnip: async () => ({
          success: succeed,
          output: succeed ? "" : VALIDATION_COMMAND_OUTPUT.KNIP_CONFIG_ERROR,
        }),
      });
    },
    lint: async (commandOptions) => {
      calls.push({
        commandName: validationCliDefinition.subcommands.lint.commandName,
        options: { ...commandOptions },
      });
      return lintCommand(commandOptions, {
        detectTypeScript: succeed ? absentTypeScript : failingTypeScript,
        discoverTool: async (tool) => ({
          found: true,
          location: { tool, path: "/in-memory/bin/eslint", source: "bundled" },
        }),
        resolveConfig: (dir, descriptors) => resolveConfig(dir, descriptors, files),
        validateESLint: async () => ({
          success: succeed,
          output: succeed ? "" : VALIDATION_COMMAND_OUTPUT.ESLINT_MISSING_CONFIG,
        }),
      });
    },
    literal: async (commandOptions) => {
      calls.push({
        commandName: validationCliDefinition.subcommands.literal.commandName,
        options: { ...commandOptions },
      });
      return literalCommand(commandOptions, {
        files,
        detectTypeScript: succeed ? absentTypeScript : failingTypeScript,
        validateLiteralReuse: async () => ({
          findings: { srcReuse: [], testDupe: [] },
          indexedOccurrencesByFile: new Map(),
        }),
      });
    },
    markdown: async (commandOptions) => {
      calls.push({
        commandName: validationCliDefinition.subcommands.markdown.commandName,
        options: { ...commandOptions },
      });
      return markdownCommand(commandOptions, {
        files,
        defaultDirectoriesDeps: { existsSync: () => false },
        targetDeps: {
          statSync: (() => {
            throw new Error("ENOENT");
          }) as unknown as typeof statSync,
        },
      });
    },
    typescript: async (commandOptions) => {
      calls.push({
        commandName: validationCliDefinition.subcommands.typescript.commandName,
        options: { ...commandOptions },
      });
      return typescriptCommand(commandOptions, {
        files,
        detectTypeScript: succeed ? absentTypeScript : failingTypeScript,
        discoverTool: async (tool) => ({
          found: true,
          location: { tool, path: "/in-memory/bin/tsc", source: "bundled" },
        }),
        validateTypeScript: async () => ({
          success: succeed,
          output: succeed ? "" : VALIDATION_COMMAND_OUTPUT.TYPESCRIPT_FAILURE,
        }),
      });
    },
    ...options.commandHandlers,
  };

  return {
    calls,
    domain: createValidationDomain({
      commandHandlers,
      validationStages: stages,
      resolveCanonicalPath,
      allowlistExisting: async (allowlistOptions) => {
        calls.push({
          commandName: validationCliDefinition.subcommands.literal.commandName,
          options: { ...allowlistOptions },
        });
        return {
          exitCode: succeed ? VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS : VALIDATION_PIPELINE_DATA.exitCodes.FAILURE,
          output: "",
        };
      },
    }),
  };
}

export function createRecordingValidationDomain(
  exitCode: number,
  _output: string = VALIDATION_COMMAND_OUTPUT.TYPESCRIPT_SUCCESS,
): RecordingValidationDomain {
  return createInMemoryValidationDomain({
    succeed: exitCode === VALIDATION_PIPELINE_DATA.exitCodes.SUCCESS,
  });
}

function commanderExitCode(error: unknown): number | undefined {
  if (error instanceof CommanderError) return error.exitCode;
  if (typeof error !== "object" || error === null) return undefined;
  if ("exitCode" in error && typeof error.exitCode === "number") return error.exitCode;
  if (!("message" in error) || typeof error.message !== "string") return undefined;

  const match = /^process\.exit unexpectedly called with "(\d+)"$/u.exec(error.message);
  if (match === null) return undefined;

  return Number(match[1]);
}

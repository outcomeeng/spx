import { CommanderError } from "commander";

import { VALIDATION_COMMAND_OUTPUT } from "@/commands/validation/messages";
import type { ResolvedProductDir } from "@/domains/config/root";
import type { Domain } from "@/interfaces/cli/domain";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { createValidationDomain, type ValidationCommandHandlers, validationDomain } from "@/interfaces/cli/validation";
import {
  VALIDATION_EMPTY_CLI_OPERAND,
  VALIDATION_OPTION_OPERAND_SEPARATOR,
  validationCliDefinition,
} from "@/interfaces/cli/validation-contract";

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

export function createRecordingValidationDomain(
  exitCode: number,
  output: string = VALIDATION_COMMAND_OUTPUT.TYPESCRIPT_SUCCESS,
): RecordingValidationDomain {
  const calls: ValidationHandlerCall[] = [];
  const record = (
    commandName: string,
    options: Readonly<Record<string, unknown>>,
  ) => {
    calls.push({ commandName, options });
    return Promise.resolve({ exitCode, output, durationMs: 0 });
  };
  const commandHandlers: ValidationCommandHandlers = {
    all: (options) => record(validationCliDefinition.subcommands.all.commandName, { ...options }),
    circular: (options) => record(validationCliDefinition.subcommands.circular.commandName, { ...options }),
    format: (options) => record(validationCliDefinition.subcommands.format.commandName, { ...options }),
    knip: (options) => record(validationCliDefinition.subcommands.knip.commandName, { ...options }),
    lint: (options) => record(validationCliDefinition.subcommands.lint.commandName, { ...options }),
    literal: (options) => record(validationCliDefinition.subcommands.literal.commandName, { ...options }),
    markdown: (options) => record(validationCliDefinition.subcommands.markdown.commandName, { ...options }),
    typescript: (options) => record(validationCliDefinition.subcommands.typescript.commandName, { ...options }),
  };
  return {
    calls,
    domain: createValidationDomain({
      commandHandlers,
      allowlistExisting: (options) => record(validationCliDefinition.subcommands.literal.commandName, { ...options }),
    }),
  };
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

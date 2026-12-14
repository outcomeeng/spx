import type { Command } from "commander";

import { renderSpecContextJson, renderSpecContextText, resolveContextManifest } from "@/commands/spec/context";
import {
  type ContextShowOptions,
  renderSpecContextEntriesJson,
  resolveContextShow,
} from "@/commands/spec/context-show";
import { nextCommand } from "@/commands/spec/next";
import { createNodeStatusResolvers, type NodeStatusResolvers } from "@/commands/spec/node-status-resolvers";
import {
  OUTPUT_FORMAT,
  type OutputFormat,
  SpecStatusCheckDifferencesError,
  statusCommand,
} from "@/commands/spec/status";
import { inferInvokingCodingAgent } from "@/interfaces/cli/coding-agent";
import type { Domain } from "@/interfaces/cli/domain";
import type { CliInvocation, CliIo } from "@/interfaces/cli/product-context";
import { SPEC_CONTEXT_TARGET_DIAGNOSTIC_PREFIX } from "@/interfaces/cli/spec-context-contract";
import { renderSpecContextEntries, type SpecContextTargetFailure } from "@/lib/spec-tree";
import {
  authoredText,
  externalToken,
  externalValue,
  joinTerminalText,
  terminal,
  type TerminalText,
} from "@/lib/terminal-text/terminal-text";
import { testingRegistry } from "@/test/registry";

export const SPEC_DOMAIN_CLI = {
  COMMAND: "spec",
  STATUS_COMMAND: "status",
  NEXT_COMMAND: "next",
  CONTEXT_COMMAND: "context",
  CONTEXT_SHOW_COMMAND: "show",
  CONTEXT_LIST_COMMAND: "list",
  JSON_OPTION: "--json",
  METHODOLOGY_OPTION: "--methodology",
  CODING_AGENT_OPTION: "--coding-agent",
  CODING_AGENT_OPTION_DEFINITION: "--coding-agent <name>",
  FORMAT_OPTION_FLAG: "--format",
  FORMAT_OPTION_DEFINITION: "--format <format>",
  UPDATE_OPTION: "--update",
  CHECK_OPTION: "--check",
} as const;

/** The command words that invoke each `spx spec context` subcommand, in invocation order. */
export const SPEC_CONTEXT_COMMAND_PATH = {
  LIST: [SPEC_DOMAIN_CLI.COMMAND, SPEC_DOMAIN_CLI.CONTEXT_COMMAND, SPEC_DOMAIN_CLI.CONTEXT_LIST_COMMAND],
  SHOW: [SPEC_DOMAIN_CLI.COMMAND, SPEC_DOMAIN_CLI.CONTEXT_COMMAND, SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND],
} as const;

export const SPEC_STATUS_FORMAT_MESSAGE = {
  ERROR_PREFIX: "Error",
  INVALID_PREFIX: "Invalid format",
  VALID_OPTIONS_PREFIX: "Must be one of",
} as const;

export const SPEC_STATUS_OUTPUT_FORMATS: readonly OutputFormat[] = [
  OUTPUT_FORMAT.TEXT,
  OUTPUT_FORMAT.JSON,
  OUTPUT_FORMAT.MARKDOWN,
  OUTPUT_FORMAT.TABLE,
];

const UNPRINTABLE_ERROR_MESSAGE = "unprintable error";

function writeOutput(io: CliIo, output: TerminalText): void {
  io.writeStdout(terminal`${output}\n`);
}

function writeInvocationWarning(io: CliIo, warning: string | undefined): void {
  if (warning !== undefined) {
    io.writeStderr(terminal`${externalValue(warning)}\n`);
  }
}

function handleCommandError(io: CliIo, error: unknown): never {
  if (error instanceof SpecStatusCheckDifferencesError) {
    io.writeStderr(terminal`${error.report}\n`);
    return io.exit(1);
  }
  let message: string;
  if (error instanceof Error) {
    message = error.message;
  } else if (typeof error === "string") {
    message = error;
  } else {
    try {
      message = JSON.stringify(error);
    } catch {
      message = UNPRINTABLE_ERROR_MESSAGE;
    }
  }
  io.writeStderr(terminal`${authoredText(SPEC_STATUS_FORMAT_MESSAGE.ERROR_PREFIX)}: ${externalValue(message)}\n`);
  return io.exit(1);
}

/** Formats a typed target-resolution failure for safe terminal presentation. */
export function formatSpecContextTargetFailure(failure: SpecContextTargetFailure): TerminalText {
  const prefix = SPEC_CONTEXT_TARGET_DIAGNOSTIC_PREFIX[failure.kind];
  const candidates = failure.candidates.length === 0
    ? authoredText("")
    : terminal`. Candidates: ${
      joinTerminalText(authoredText(", "), failure.candidates.map((path) => externalValue(path)))
    }`;
  return terminal`${authoredText(prefix)}: ${externalToken(failure.input)}${candidates}`;
}

function writeContextFailure(io: CliIo, failure: SpecContextTargetFailure): void {
  io.writeStderr(terminal`${formatSpecContextTargetFailure(failure)}\n`);
  io.setExitCode(1);
}

function resolveStatusFormat(options: { json?: boolean; format?: string }): OutputFormat {
  if (options.json === true) {
    return "json";
  }

  if (options.format === undefined) {
    return "text";
  }

  if (SPEC_STATUS_OUTPUT_FORMATS.includes(options.format as OutputFormat)) {
    return options.format as OutputFormat;
  }

  throw new Error(
    `${SPEC_STATUS_FORMAT_MESSAGE.INVALID_PREFIX} "${options.format}". ${SPEC_STATUS_FORMAT_MESSAGE.VALID_OPTIONS_PREFIX}: ${
      SPEC_STATUS_OUTPUT_FORMATS.join(", ")
    }`,
  );
}

/** Collaborators injectable into the spec CLI descriptor; production defaults apply when omitted. */
export interface SpecDomainDependencies {
  readonly env?: Readonly<Record<string, string | undefined>>;
}

function registerSpecCommands(specCmd: Command, invocation: CliInvocation, deps: SpecDomainDependencies): void {
  const productDir = (): string => invocation.resolveProductContext().productDir;
  const onWarning = (warning: string | undefined): void => writeInvocationWarning(invocation.io, warning);
  const { stateFiles, files, gitDependencies } = invocation.statusCollaborators ?? {};

  const contextCmd = specCmd
    .command(SPEC_DOMAIN_CLI.CONTEXT_COMMAND)
    .description("Discover and load deterministic spec-tree context");

  contextCmd
    .command(SPEC_DOMAIN_CLI.CONTEXT_LIST_COMMAND)
    .description("List the structural context manifest for accepted targets")
    .argument("<targets...>", "Product, node, spec, or decision paths")
    .option(SPEC_DOMAIN_CLI.JSON_OPTION, "Output as JSON")
    .action(async (targets: string[], options: { json?: boolean }) => {
      try {
        const result = await resolveContextManifest({
          ...invocation.contextCollaborators,
          targets,
          cwd: invocation.resolveEffectiveInvocationDir(),
          onWarning,
        });
        if (!result.ok) return writeContextFailure(invocation.io, result.failure);
        const output = options.json === true
          ? renderSpecContextJson(result.manifest)
          : renderSpecContextText(result.manifest);
        invocation.io.writeStdout(terminal`${output}\n`);
      } catch (error) {
        handleCommandError(invocation.io, error);
      }
    });

  contextCmd
    .command(SPEC_DOMAIN_CLI.CONTEXT_SHOW_COMMAND)
    .description("Show product discovery or the content selected for accepted targets")
    .argument("[targets...]", "Product, node, spec, or decision paths", [])
    .option(SPEC_DOMAIN_CLI.JSON_OPTION, "Output as JSON")
    .option(SPEC_DOMAIN_CLI.METHODOLOGY_OPTION, "Include the shipped methodology foundation")
    .option(
      SPEC_DOMAIN_CLI.CODING_AGENT_OPTION_DEFINITION,
      "Coding agent whose shipped methodology tree the payload reads; defaults to the invoking agent",
    )
    .action(
      async (
        targets: string[],
        options: Partial<ContextShowOptions> & { json?: boolean },
      ) => {
        try {
          const result = await resolveContextShow({
            ...invocation.contextCollaborators,
            targets,
            cwd: invocation.resolveEffectiveInvocationDir(),
            methodology: options.methodology === true,
            codingAgent: options.codingAgent ?? inferInvokingCodingAgent(deps.env ?? process.env),
            methodologyTreeRoot: invocation.methodologyTreeRoot,
            onWarning,
          });
          if (!result.ok) return writeContextFailure(invocation.io, result.failure);
          if (options.json === true) {
            invocation.io.writeStdout(terminal`${renderSpecContextEntriesJson(result.entries)}\n`);
          } else invocation.io.writePassThrough(renderSpecContextEntries(result.entries));
        } catch (error) {
          handleCommandError(invocation.io, error);
        }
      },
    );

  specCmd
    .command(SPEC_DOMAIN_CLI.STATUS_COMMAND)
    .description("Get product status")
    .option(SPEC_DOMAIN_CLI.JSON_OPTION, "Output as JSON")
    .option(SPEC_DOMAIN_CLI.FORMAT_OPTION_DEFINITION, "Output format (text|json|markdown|table)")
    .option(SPEC_DOMAIN_CLI.UPDATE_OPTION, "Refresh each node's spx.status.json before reporting")
    .option(
      SPEC_DOMAIN_CLI.CHECK_OPTION,
      "With --update, write nothing and fail when the committed claims differ from the projection",
    )
    .action(async (options: { json?: boolean; format?: string; update?: boolean; check?: boolean }) => {
      try {
        if (options.check === true && options.update !== true) {
          throw new Error(`${SPEC_DOMAIN_CLI.CHECK_OPTION} is valid only with ${SPEC_DOMAIN_CLI.UPDATE_OPTION}`);
        }
        const format = resolveStatusFormat(options);
        let statusResolvers: NodeStatusResolvers | undefined;
        const statusResolversFor = (
          productDir: string,
        ): NodeStatusResolvers => (statusResolvers ??= createNodeStatusResolvers({
          productDir,
          registry: testingRegistry,
          files,
          git: gitDependencies,
          fs: stateFiles,
          journalFs: stateFiles,
        }));
        const output = options.update === true
          ? await statusCommand({
            cwd: productDir(),
            format,
            files,
            gitDependencies,
            onWarning,
            update: true,
            ...(options.check === true ? { check: true as const } : {}),
            resolveOutcomeFor: (productDir) => statusResolversFor(productDir).resolveOutcome,
            resolveReadPathsFor: (productDir) => statusResolversFor(productDir).resolveReadPaths,
            resolveAttributedResultsFor: (productDir) => statusResolversFor(productDir).resolveAttributedResults,
            resolveProbeResultsFor: (productDir) => statusResolversFor(productDir).resolveProbeResults,
          })
          : await statusCommand({ cwd: productDir(), format, files, gitDependencies, onWarning });
        writeOutput(invocation.io, output);
      } catch (error) {
        handleCommandError(invocation.io, error);
      }
    });

  specCmd
    .command(SPEC_DOMAIN_CLI.NEXT_COMMAND)
    .description("Find next spec-tree node to work on")
    .action(async () => {
      try {
        const output = await nextCommand({ cwd: productDir(), files, gitDependencies, onWarning });
        writeOutput(invocation.io, output);
      } catch (error) {
        handleCommandError(invocation.io, error);
      }
    });
}

export function createSpecDomain(deps: SpecDomainDependencies = {}): Domain {
  return {
    name: "spec",
    description: "Manage spec workflow",
    register: (program: Command, invocation: CliInvocation) => {
      const specCmd = program
        .command(SPEC_DOMAIN_CLI.COMMAND)
        .description("Manage spec workflow");

      registerSpecCommands(specCmd, invocation, deps);
    },
  };
}

export const specDomain: Domain = createSpecDomain();

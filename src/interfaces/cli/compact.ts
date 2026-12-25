import type { Command } from "commander";

import { compactRetrieveCommand, compactStoreCommand } from "@/commands/compact";
import type { Domain } from "@/interfaces/cli/domain";
import type { CliInvocation } from "@/interfaces/cli/product-context";
import type { GitDependencies } from "@/lib/git/root";
import type { StateStoreFileSystem } from "@/lib/state-store";

export const COMPACT_CLI = {
  commandName: "compact",
  storeCommandName: "store",
  retrieveCommandName: "retrieve",
  description: "Store and retrieve compact resume state",
  transcriptFlag: "--transcript",
  transcriptOption: "--transcript <path>",
  sessionIdFlag: "--session-id",
  sessionIdOption: "--session-id <id>",
  sessionIdDescription: "Agent session identity (overrides the agent-session environment)",
} as const;

export interface CompactDomainDependencies {
  readonly fs?: StateStoreFileSystem;
  readonly gitDeps?: GitDependencies;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

interface CompactStoreCliOptions {
  readonly transcript: string;
  readonly sessionId?: string;
}

interface CompactRetrieveCliOptions {
  readonly sessionId?: string;
}

export function createCompactDomain(deps: CompactDomainDependencies = {}): Domain {
  return {
    name: COMPACT_CLI.commandName,
    description: COMPACT_CLI.description,
    register: (program: Command, invocation: CliInvocation) => {
      const effectiveInvocationDir = (): string => invocation.resolveEffectiveInvocationDir();
      const compactCmd = program.command(COMPACT_CLI.commandName).description(COMPACT_CLI.description);

      compactCmd
        .command(COMPACT_CLI.storeCommandName)
        .description("Store compact resume state")
        .requiredOption(COMPACT_CLI.transcriptOption, "Transcript JSONL path")
        .option(COMPACT_CLI.sessionIdOption, COMPACT_CLI.sessionIdDescription)
        .action(async (options: CompactStoreCliOptions) => {
          invocation.io.exit(
            await compactStoreCommand({
              transcript: options.transcript,
              sessionId: options.sessionId,
              cwd: effectiveInvocationDir(),
              env: deps.env ?? process.env,
              fs: deps.fs,
              gitDeps: deps.gitDeps,
            }),
          );
        });

      compactCmd
        .command(COMPACT_CLI.retrieveCommandName)
        .description("Retrieve compact resume state")
        .option(COMPACT_CLI.sessionIdOption, COMPACT_CLI.sessionIdDescription)
        .action(async (options: CompactRetrieveCliOptions) => {
          const result = await compactRetrieveCommand({
            sessionId: options.sessionId,
            cwd: effectiveInvocationDir(),
            env: deps.env ?? process.env,
            fs: deps.fs,
            gitDeps: deps.gitDeps,
          });
          if (result.output.length > 0) {
            invocation.io.writeStdout(result.output);
          }
          invocation.io.setExitCode(result.exitCode);
        });
    },
  };
}

export const compactDomain: Domain = createCompactDomain();

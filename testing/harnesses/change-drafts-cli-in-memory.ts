/**
 * Pure in-memory Level 1 harness for the `spx draft` CLI commands: runs Commander through
 * `createCliProgram` with injected in-memory draft dependencies, without touching the filesystem
 * or spawning subprocesses.
 *
 * @module testing/harnesses/change-drafts-cli-in-memory
 */

import { Command, CommanderError } from "commander";

import { createDraftDomain } from "@/interfaces/cli/draft";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import type { ChangeDraftDependencies } from "@/lib/change-drafts/contract";
import {
  type ChangeDraftEnv,
  withInMemoryChangeDraftEnv,
  withInMemoryChangeDraftEnvPair,
} from "@testing/harnesses/change-drafts";

export interface InMemoryDraftCliObservation {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface InMemoryChangeDraftCliEnv extends ChangeDraftEnv {
  runCli(args: readonly string[], cwd?: string): Promise<InMemoryDraftCliObservation>;
}

function captureCommandExits(command: Command): void {
  command.exitOverride();
  for (const child of command.commands) captureCommandExits(child);
}

async function runInMemoryDraftCli(
  args: readonly string[],
  cwd: string,
  dependencies: ChangeDraftDependencies,
): Promise<InMemoryDraftCliObservation> {
  let status = 0;
  let stdout = "";
  let stderr = "";
  const program = createCliProgram({
    domains: [createDraftDomain(dependencies)],
    processCwd: () => cwd,
    writeStdout: (text) => {
      stdout += text;
    },
    writeStderr: (text) => {
      stderr += text;
    },
    setExitCode: (code) => {
      status = code;
    },
  });
  captureCommandExits(program);
  try {
    await program.parseAsync([...args], { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (error) {
    if (!(error instanceof CommanderError)) throw error;
    status = error.exitCode;
  }
  return { status, stdout, stderr };
}

function attachCli(env: ChangeDraftEnv): InMemoryChangeDraftCliEnv {
  return {
    ...env,
    runCli: (args, cwd = env.productDir) => runInMemoryDraftCli(args, cwd, env.dependencies),
  };
}

/** Runs the callback over an in-memory repository with the in-memory `spx draft` CLI at hand. */
export function withInMemoryChangeDraftCliEnv<T>(
  callback: (env: InMemoryChangeDraftCliEnv) => Promise<T>,
): Promise<T> {
  return withInMemoryChangeDraftEnv((env) => callback(attachCli(env)));
}

/** Runs the callback over two distinct in-memory repositories sharing one file tree and git runner. */
export function withInMemoryChangeDraftCliPair<T>(
  callback: (primary: InMemoryChangeDraftCliEnv, ambient: InMemoryChangeDraftCliEnv) => Promise<T>,
): Promise<T> {
  return withInMemoryChangeDraftEnvPair((primary, ambient) => callback(attachCli(primary), attachCli(ambient)));
}

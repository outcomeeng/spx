import { execa } from "execa";

import { ReleasePublicationError } from "@/domains/release/publication";

export interface ReleasePublicationRunOptions {
  readonly cwd: string;
  readonly input?: string;
}

export interface ReleasePublicationRunResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export type ReleasePublicationRunner = (
  command: string,
  args: readonly string[],
  options: ReleasePublicationRunOptions,
) => Promise<ReleasePublicationRunResult>;

const INCOMPLETE_RUN_REASON = "the subprocess produced no exit code";

/** What a subprocess left behind; one that could not be spawned or was terminated by a signal has no exit code. */
export interface ReleasePublicationProcessOutcome {
  readonly exitCode?: number;
  readonly stdout?: unknown;
  readonly stderr?: unknown;
  readonly shortMessage?: unknown;
}

/**
 * The result of a command that completed, with its own exit code. A command that never completed
 * has none to report; that outcome fails the publication instead of resembling a successful run.
 */
export function completedReleasePublicationRun(
  command: string,
  outcome: ReleasePublicationProcessOutcome,
): ReleasePublicationRunResult {
  if (outcome.exitCode === undefined) {
    throw new ReleasePublicationError(
      `${command} did not complete: ${incompleteRunReason(outcome.shortMessage)}`,
    );
  }
  return {
    exitCode: outcome.exitCode,
    stdout: typeof outcome.stdout === "string" ? outcome.stdout : String(outcome.stdout),
    stderr: typeof outcome.stderr === "string" ? outcome.stderr : String(outcome.stderr),
  };
}

/** Runs one package-registry or repository-host command and reports its own exit code. */
export const runReleasePublicationCommand: ReleasePublicationRunner = async (
  command,
  args,
  options,
) => {
  const result = await execa(command, [...args], {
    cwd: options.cwd,
    reject: false,
    ...(options.input === undefined ? {} : { input: options.input }),
  });
  return completedReleasePublicationRun(command, result);
};

function incompleteRunReason(shortMessage: unknown): string {
  return typeof shortMessage === "string" && shortMessage.length > 0
    ? shortMessage
    : INCOMPLETE_RUN_REASON;
}

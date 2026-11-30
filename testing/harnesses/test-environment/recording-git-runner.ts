/**
 * A git runner that answers each git command from a scripted repository state, records every
 * command it receives, and starts no git process.
 *
 * @module harnesses/test-environment/recording-git-runner
 */

import { type ExecResult, GIT_ROOT_COMMAND, type GitDependencies, type SyncGitDependencies } from "@/lib/git/root";

/** One git command a repository state scripts, by its arguments, with the result it returns. */
export type ScriptedGitCommand = ExecResult & {
  readonly args: readonly string[];
};

/** The answers a repository state gives, one for each git command it scripts. */
export type GitRepositoryState = {
  readonly commands: readonly ScriptedGitCommand[];
};

/** One command the runner received, as the caller ran it. */
export type RecordedGitCommand = {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string | undefined;
};

export interface RecordingGitRunner extends GitDependencies, SyncGitDependencies {
  /** Every command received so far, in the order received. */
  readonly received: readonly RecordedGitCommand[];
}

/** The message of the error an unscripted command raises, naming the command and its arguments. */
export function unscriptedGitMessage(command: string, args: readonly string[]): string {
  return `The recording git runner's repository state scripts no command: ${[command, ...args].join(" ")}`;
}

function scriptKey(args: readonly string[]): string {
  return JSON.stringify(args);
}

/**
 * A runner over the repository state, awaited or synchronous; a command the state does not script
 * fails, naming the command.
 */
export function createRecordingGitRunner(state: GitRepositoryState): RecordingGitRunner {
  const answers = new Map(state.commands.map((entry) => [scriptKey(entry.args), entry]));
  const received: RecordedGitCommand[] = [];
  const answer = (command: string, args: readonly string[], cwd: string | undefined): ExecResult => {
    received.push({ command, args: [...args], cwd });
    const scripted = command === GIT_ROOT_COMMAND.EXECUTABLE ? answers.get(scriptKey(args)) : undefined;
    if (scripted === undefined) throw new Error(unscriptedGitMessage(command, args));
    return { exitCode: scripted.exitCode, stdout: scripted.stdout, stderr: scripted.stderr };
  };
  return {
    received,
    async execa(command, args, options) {
      return answer(command, args, options?.cwd);
    },
    execaSync(command, args, options) {
      return answer(command, args, options?.cwd);
    },
  };
}

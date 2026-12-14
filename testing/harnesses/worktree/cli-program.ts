/**
 * Shared in-memory Commander runner, git worktree-list doubles, and command wrappers for worktree CLI tests.
 *
 * @module testing/harnesses/worktree/cli-program
 */

import { type Command, CommanderError } from "commander";
import { isAbsolute, relative } from "node:path";

import {
  claimCommand,
  type ClaimCommandOptions,
  statusCommand,
  type StatusCommandOptions,
  WORKTREE_STATUS_FORMAT,
} from "@/commands/worktree/index";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { createWorktreeDomain, WORKTREE_CLI, type WorktreeDomainDependencies } from "@/interfaces/cli/worktree";
import {
  GIT_COMMON_DIR_ARGS,
  GIT_CORE_BARE_ARGS,
  GIT_CORE_BARE_TRUE,
  GIT_REMOTE_GET_URL_ORIGIN_ARGS,
  GIT_SHOW_TOPLEVEL_ARGS,
  GIT_WORKTREE_LIST_PORCELAIN_ARGS,
  GIT_WORKTREE_PORCELAIN_ROOT_PREFIX,
  type GitDependencies,
} from "@/lib/git/root";
import { gitArgsEqual } from "@testing/harnesses/git-test-vocabulary";
import type { InMemoryWorktreePoolEnv } from "@testing/harnesses/worktree/harness";

class ProgramExit extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

export interface WorktreeProgramResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export interface RunWorktreeProgramOptions {
  readonly overrides?: Partial<WorktreeDomainDependencies>;
  readonly exitOverride?: boolean;
}

function applyExitOverride(command: Command): void {
  command.exitOverride();
  for (const subcommand of command.commands) {
    applyExitOverride(subcommand);
  }
}

/** Runs `spx worktree ...` through {@link createCliProgram} against an in-memory pool environment. */
export async function runWorktreeProgram(
  env: InMemoryWorktreePoolEnv,
  args: readonly string[],
  cwd: string,
  options: RunWorktreeProgramOptions = {},
): Promise<WorktreeProgramResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode = 0;

  const program = createCliProgram({
    domains: [
      createWorktreeDomain({
        fs: env.fs,
        gitDeps: env.gitDeps,
        pathInfo: env.pathInfo,
        processTable: env.processTable,
        env: { [CONTROLLING_PID_ENV]: String(env.holder.pid) },
        selfPid: env.holder.pid,
        ...options.overrides,
      }),
    ],
    processCwd: () => cwd,
    writeStdout: (chunk) => stdout.push(chunk),
    writeStderr: (chunk) => stderr.push(chunk),
    setExitCode: (code) => {
      exitCode = code;
    },
    exit: (code) => {
      exitCode = code;
      throw new ProgramExit(code);
    },
  });
  if (options.exitOverride) {
    applyExitOverride(program);
  }

  try {
    await program.parseAsync(args, { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (error) {
    if (error instanceof ProgramExit) {
      // Captured in exitCode above.
    } else if (options.exitOverride && error instanceof CommanderError) {
      exitCode = error.exitCode;
    } else {
      throw error;
    }
  }

  return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
}

function isPathInsideOrEqual(root: string, candidate: string): boolean {
  const relativePath = relative(root, candidate);
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

export interface WorktreeListGitDepsOptions {
  readonly commonDir: string;
  readonly worktreeRoot?: string;
  readonly worktreeRoots?: readonly string[];
  readonly unresolvedGitPath?: string;
  readonly listUnavailable?: boolean;
}

/** Creates an in-memory {@link GitDependencies} double for worktree-list and toplevel queries. */
export function createWorktreeListGitDeps(options: WorktreeListGitDepsOptions): GitDependencies {
  const roots = options.worktreeRoots ?? [];
  return {
    execa: async (_command, args, commandOptions) => {
      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) {
        if (options.unresolvedGitPath !== undefined && commandOptions?.cwd === options.unresolvedGitPath) {
          return { exitCode: 1, stdout: "", stderr: "" };
        }
        if (options.worktreeRoot !== undefined) {
          return { exitCode: 0, stdout: options.worktreeRoot, stderr: "" };
        }
        const cwd = String(commandOptions?.cwd ?? roots[0]);
        const matched = roots.find((root) => isPathInsideOrEqual(root, cwd));
        return matched === undefined
          ? { exitCode: 1, stdout: "", stderr: "" }
          : { exitCode: 0, stdout: matched, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_COMMON_DIR_ARGS)) {
        return { exitCode: 0, stdout: options.commonDir, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_REMOTE_GET_URL_ORIGIN_ARGS)) {
        return { exitCode: 1, stdout: "", stderr: "" };
      }
      if (gitArgsEqual(args, GIT_WORKTREE_LIST_PORCELAIN_ARGS)) {
        if (options.listUnavailable) {
          return { exitCode: 1, stdout: "", stderr: "" };
        }
        return {
          exitCode: 0,
          stdout: roots.map((root) => `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${root}`).join("\n\n"),
          stderr: "",
        };
      }
      if (gitArgsEqual(args, GIT_CORE_BARE_ARGS)) {
        return { exitCode: 0, stdout: GIT_CORE_BARE_TRUE, stderr: "" };
      }
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
}

/** Builds `worktree claim --session-id <id> --worktrees-dir <dir>` arguments. */
export function worktreeClaimArgs(sessionId: string, worktreesDir: string): readonly string[] {
  return [
    WORKTREE_CLI.COMMAND,
    WORKTREE_CLI.CLAIM,
    WORKTREE_CLI.SESSION_ID_FLAG,
    sessionId,
    WORKTREE_CLI.WORKTREES_DIR_FLAG,
    worktreesDir,
  ];
}

/** Builds `worktree status --format json --worktrees-dir <dir> ...extra` arguments. */
export function worktreeJsonStatusArgs(
  worktreesDir: string,
  extraArgs: readonly string[] = [],
): readonly string[] {
  return [
    WORKTREE_CLI.COMMAND,
    WORKTREE_CLI.STATUS,
    WORKTREE_CLI.FORMAT_FLAG,
    WORKTREE_STATUS_FORMAT.JSON,
    WORKTREE_CLI.WORKTREES_DIR_FLAG,
    worktreesDir,
    ...extraArgs,
  ];
}

/** Runs {@link claimCommand} against an in-memory pool environment with optional overrides. */
export async function claimPoolWorktree(
  env: InMemoryWorktreePoolEnv,
  overrides: Partial<ClaimCommandOptions> & {
    readonly sessionId: string;
    readonly claimRandomBytes: NonNullable<ClaimCommandOptions["claimRandomBytes"]>;
  },
): ReturnType<typeof claimCommand> {
  return claimCommand({
    cwd: env.worktreePath,
    fs: env.fs,
    gitDeps: env.gitDeps,
    worktreesDir: env.worktreesDir,
    processTable: env.processTable,
    selfPid: env.holder.pid,
    env: { [CONTROLLING_PID_ENV]: String(env.holder.pid) },
    ...overrides,
  });
}

/** Runs {@link statusCommand} against an in-memory pool environment with optional overrides. */
export async function runPoolStatus(
  env: InMemoryWorktreePoolEnv,
  overrides: Partial<StatusCommandOptions> = {},
): ReturnType<typeof statusCommand> {
  return statusCommand({
    cwd: env.worktreePath,
    fs: env.fs,
    gitDeps: env.gitDeps,
    worktreesDir: env.worktreesDir,
    processTable: env.processTable,
    pathInfo: env.pathInfo,
    ...overrides,
  });
}

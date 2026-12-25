/**
 * Worktree CLI — Commander registration descriptor for the `spx worktree`
 * occupancy subcommands (claim, status, release).
 */
import { randomBytes as nodeRandomBytes } from "node:crypto";

import type { Command } from "commander";

import { claimCommand, releaseCommand, statusCommand, WORKTREE_STATUS_FORMAT } from "@/commands/worktree/index";
import type { OccupancyFileSystem } from "@/domains/worktree/occupancy-store";
import type { ProcessTable } from "@/domains/worktree/process-table";
import type { WorktreePathInfo } from "@/domains/worktree/resolve";
import type { Domain } from "@/interfaces/cli/domain";
import type { CliInvocation } from "@/interfaces/cli/product-context";
import { defaultGitDependencies, type GitDependencies } from "@/lib/git/root";
import { authoredText, renderTerminalText, terminal, type TerminalText } from "@/lib/terminal-text/terminal-text";
import { defaultOccupancyFileSystem } from "@/lib/worktree-occupancy-file-system";
import { defaultWorktreePathInfo } from "@/lib/worktree-path-info";
import { defaultProcessTable } from "@/lib/worktree-process-table";

/** Source-owned `spx worktree` command and flag vocabulary, shared with the CLI tests. */
export const WORKTREE_CLI = {
  COMMAND: "worktree",
  CLAIM: "claim",
  STATUS: "status",
  RELEASE: "release",
  WORKTREE_ARGUMENT: "[worktrees...]",
  SESSION_ID_FLAG: "--session-id",
  ALL_FLAG: "--all",
  FORMAT_FLAG: "--format",
  WORKTREES_DIR_FLAG: "--worktrees-dir",
} as const;

export interface WorktreeDomainDependencies {
  readonly fs?: OccupancyFileSystem;
  readonly gitDeps?: GitDependencies;
  readonly pathInfo?: WorktreePathInfo;
  readonly processTable?: ProcessTable;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly selfPid?: number;
}

const WORKTREE_DOMAIN_DESCRIPTION = "Coordinate worktree occupancy across a bare-repository pool";

// The report arrives composed by the command that produced it, so it is embedded as it stands
// and only the terminating newline is the descriptor's own.
function writeOutput(invocation: CliInvocation, output: TerminalText): void {
  invocation.io.writeStdout(renderTerminalText(terminal`${output}\n`));
}

function writeError(invocation: CliInvocation, output: TerminalText): void {
  invocation.io.writeStderr(renderTerminalText(terminal`${output}\n`));
}

// The warning arrives composed where the shared root was resolved, so it is embedded as it stands.
function writeInvocationWarning(invocation: CliInvocation, warning: TerminalText | undefined): void {
  if (warning !== undefined) {
    invocation.io.writeStderr(renderTerminalText(terminal`${warning}\n`));
  }
}

const WORKTREE_ERROR_PREFIX = "Error: ";

// Each producer composed its own diagnostic, so the prefix is all this boundary adds.
function handleError(invocation: CliInvocation, error: TerminalText): never {
  writeError(invocation, terminal`${authoredText(WORKTREE_ERROR_PREFIX)}${error}`);
  return invocation.io.exit(1);
}

function registerWorktreeCommands(
  worktreeCmd: Command,
  invocation: CliInvocation,
  deps: WorktreeDomainDependencies = {},
): void {
  const effectiveInvocationDir = (): string => invocation.resolveEffectiveInvocationDir();
  const fs = deps.fs ?? defaultOccupancyFileSystem;
  const gitDeps = deps.gitDeps ?? defaultGitDependencies;
  const pathInfo = deps.pathInfo ?? defaultWorktreePathInfo;
  const processTable = deps.processTable ?? defaultProcessTable;
  const resolveEnv = (): Readonly<Record<string, string | undefined>> => deps.env ?? process.env;
  const resolveSelfPid = (): number => deps.selfPid ?? process.pid;

  worktreeCmd
    .command(WORKTREE_CLI.CLAIM)
    .description("Record a worktree-occupancy claim for the running worktree")
    .requiredOption(`${WORKTREE_CLI.SESSION_ID_FLAG} <id>`, "Claiming agent session id")
    .option(`${WORKTREE_CLI.WORKTREES_DIR_FLAG} <path>`, "Explicit .spx/worktrees directory")
    .action(async (options: { sessionId: string; worktreesDir?: string }) => {
      const result = await claimCommand({
        cwd: effectiveInvocationDir(),
        env: resolveEnv(),
        fs,
        gitDeps,
        processTable,
        claimRandomBytes: nodeRandomBytes,
        selfPid: resolveSelfPid(),
        sessionId: options.sessionId,
        worktreesDir: options.worktreesDir,
        onWarning: (warning) => writeInvocationWarning(invocation, warning),
      });
      if (!result.ok) handleError(invocation, result.error);
      // A successful claim writes nothing to stdout so command callers can use it
      // from hook flows without adding model-visible context.
    });

  worktreeCmd
    .command(`${WORKTREE_CLI.STATUS} ${WORKTREE_CLI.WORKTREE_ARGUMENT}`)
    .description("Report a worktree's occupancy (running | free)")
    .option(WORKTREE_CLI.ALL_FLAG, "Report every git-observed worktree")
    .option(`${WORKTREE_CLI.FORMAT_FLAG} <format>`, "Output format (text|json)", WORKTREE_STATUS_FORMAT.TEXT)
    .option(`${WORKTREE_CLI.WORKTREES_DIR_FLAG} <path>`, "Explicit .spx/worktrees directory")
    .action(
      async (worktrees: string[] | undefined, options: { all?: boolean; format?: string; worktreesDir?: string }) => {
        const result = await statusCommand({
          cwd: effectiveInvocationDir(),
          fs,
          gitDeps,
          worktrees,
          all: options.all,
          format: options.format,
          pathInfo,
          processTable,
          worktreesDir: options.worktreesDir,
          onWarning: (warning) => writeInvocationWarning(invocation, warning),
        });
        if (!result.ok) handleError(invocation, result.error.text);
        writeOutput(invocation, result.value);
      },
    );

  worktreeCmd
    .command(WORKTREE_CLI.RELEASE)
    .description("Release the running worktree's occupancy claim")
    .option(`${WORKTREE_CLI.SESSION_ID_FLAG} <id>`, "Releasing agent session id")
    .option(`${WORKTREE_CLI.WORKTREES_DIR_FLAG} <path>`, "Explicit .spx/worktrees directory")
    .action(async (options: { sessionId?: string; worktreesDir?: string }) => {
      const result = await releaseCommand({
        cwd: effectiveInvocationDir(),
        env: resolveEnv(),
        fs,
        gitDeps,
        processTable,
        selfPid: resolveSelfPid(),
        sessionId: options.sessionId,
        worktreesDir: options.worktreesDir,
        onWarning: (warning) => writeInvocationWarning(invocation, warning),
      });
      if (!result.ok) handleError(invocation, result.error);
    });
}

/**
 * Builds the worktree CLI domain with optional injected dependencies for level-1 tests.
 */
export function createWorktreeDomain(deps: WorktreeDomainDependencies = {}): Domain {
  return {
    name: WORKTREE_CLI.COMMAND,
    description: WORKTREE_DOMAIN_DESCRIPTION,
    register: (program: Command, invocation: CliInvocation) => {
      const worktreeCmd = program
        .command(WORKTREE_CLI.COMMAND)
        .description(WORKTREE_DOMAIN_DESCRIPTION);

      registerWorktreeCommands(worktreeCmd, invocation, deps);
    },
  };
}

/**
 * Worktree CLI — Commander registration descriptor for the worktree subcommands.
 */
export const worktreeDomain: Domain = createWorktreeDomain();

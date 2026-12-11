import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import { type ExecResult, GIT_ROOT_COMMAND, GIT_SHOW_TOPLEVEL_ARGS, type SyncGitDependencies } from "@/lib/git/root";
import { authoredText, externalValue, terminal, type TerminalText } from "@/lib/terminal-text/terminal-text";

const GIT_NOT_REPO_MARKER = "not a git repository";
const GIT_FAILURE_EXIT_CODE = 1;

export type ResolvedProductDir = {
  readonly productDir: string;
  readonly warning?: TerminalText;
};

export type ProductDirResolverDeps = {
  readonly readGitToplevel: (cwd: string) => string | undefined;
};

export function resolveProductDir(
  cwd: string,
  deps: ProductDirResolverDeps = DEFAULT_PRODUCT_DIR_RESOLVER_DEPS,
): ResolvedProductDir {
  const resolvedCwd = resolve(cwd);
  const toplevel = deps.readGitToplevel(resolvedCwd);
  if (toplevel !== undefined && toplevel.length > 0) {
    return { productDir: resolve(toplevel) };
  }

  return {
    productDir: resolvedCwd,
    warning: terminal`warning: ${
      externalValue(resolvedCwd)
    } is not inside a git worktree — falling back to the current working directory. ${
      authoredText(GIT_NOT_REPO_MARKER)
    }.`,
  };
}

/** Reads the worktree root through `git rev-parse --show-toplevel`, or `undefined` when git reports none. */
export function gitToplevelReader(git: SyncGitDependencies): ProductDirResolverDeps["readGitToplevel"] {
  return (cwd) => {
    const result = git.execaSync(GIT_ROOT_COMMAND.EXECUTABLE, [...GIT_SHOW_TOPLEVEL_ARGS], { cwd });
    return result.exitCode === 0 ? result.stdout.trim() : undefined;
  };
}

type ExecFileSyncFailure = {
  readonly status?: number | null;
  readonly stdout?: string | Buffer;
  readonly stderr?: string | Buffer;
};

function failedExecResult(error: unknown): ExecResult {
  const failure = (typeof error === "object" && error !== null ? error : {}) as ExecFileSyncFailure;
  return {
    exitCode: typeof failure.status === "number" && failure.status !== 0 ? failure.status : GIT_FAILURE_EXIT_CODE,
    stdout: failure.stdout === undefined ? "" : String(failure.stdout),
    stderr: failure.stderr === undefined ? "" : String(failure.stderr),
  };
}

const DEFAULT_SYNC_GIT_DEPENDENCIES: SyncGitDependencies = {
  execaSync: (command, args, options) => {
    try {
      const stdout = execFileSync(command, args, { // NOSONAR - spx intentionally uses the caller's git executable.
        cwd: options?.cwd,
        stdio: ["ignore", "pipe", "pipe"],
        encoding: "utf8",
      });
      return { exitCode: 0, stdout, stderr: "" };
    } catch (error) {
      return failedExecResult(error);
    }
  },
};

const DEFAULT_PRODUCT_DIR_RESOLVER_DEPS: ProductDirResolverDeps = {
  readGitToplevel: gitToplevelReader(DEFAULT_SYNC_GIT_DEPENDENCIES),
};

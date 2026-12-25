import {
  GIT_COMMON_DIR_ARGS,
  GIT_CORE_BARE_ARGS,
  GIT_CURRENT_BRANCH_ARGS,
  GIT_HEAD_SHA_ARGS,
  GIT_ORIGIN_HEAD_REF_ARGS,
  GIT_REMOTE_GET_URL_ORIGIN_ARGS,
  GIT_ROOT_COMMAND,
  GIT_SHOW_TOPLEVEL_ARGS,
  GIT_STATUS_PORCELAIN_ARGS,
  type GitDependencies,
  REMOTE_ORIGIN_REF_PREFIX,
} from "@/lib/git/root";
import { gitArgsEqual } from "@testing/harnesses/git-test-vocabulary";

/** Worktree kind the handoff git-context double simulates. */
export const WORKTREE_KIND = {
  MAIN_CHECKOUT: "main-checkout",
  NON_MAIN: "non-main",
} as const;

export type WorktreeKind = (typeof WORKTREE_KIND)[keyof typeof WORKTREE_KIND];

export interface SessionGitDepsOverrides {
  readonly worktreeKind?: WorktreeKind;
  readonly branch?: string | null;
  readonly clean?: boolean;
  readonly defaultBranch?: string;
  readonly detachedAtDefaultTip?: boolean;
  readonly originWorkBranches?: readonly string[];
}

const MAIN_CHECKOUT_TOPLEVEL = "/repo";
const NON_MAIN_TOPLEVEL = "/repo/.worktrees/wt";
const SHARED_COMMON_DIR = "/repo/.git";
const NON_BARE_CORE_BARE = "false";
const SIMULATED_ORIGIN_URL = "https://github.com/example/repo.git";

export const SESSION_GIT_DEPS_PATHS = {
  MAIN_CHECKOUT_TOPLEVEL,
  NON_MAIN_TOPLEVEL,
  SHARED_COMMON_DIR,
} as const;

export const HEAD_SHA = "1111111111111111111111111111111111111111";
export const ORIGIN_DEFAULT_SHA = "2222222222222222222222222222222222222222";

export const DEFAULT_GIT_DEPS_BRANCH = "main";
const DEFAULT_GIT_DEPS_DEFAULT_BRANCH = "main";
const DIRTY_PORCELAIN_LINE = " M file.txt";
const DETACHED_HEAD_REF = "HEAD";

export function createSessionGitDeps(overrides: SessionGitDepsOverrides = {}): GitDependencies {
  const worktreeKind = overrides.worktreeKind ?? WORKTREE_KIND.MAIN_CHECKOUT;
  let branch: string | null = DEFAULT_GIT_DEPS_BRANCH;
  if (overrides.branch !== undefined) {
    branch = overrides.branch;
  }
  const clean = overrides.clean ?? true;
  const defaultBranch = overrides.defaultBranch ?? DEFAULT_GIT_DEPS_DEFAULT_BRANCH;
  const detachedAtDefaultTip = overrides.detachedAtDefaultTip ?? false;
  const originWorkRefs = new Set(
    (overrides.originWorkBranches ?? []).map((name) => `${REMOTE_ORIGIN_REF_PREFIX}${name}`),
  );

  const toplevel = worktreeKind === WORKTREE_KIND.MAIN_CHECKOUT ? MAIN_CHECKOUT_TOPLEVEL : NON_MAIN_TOPLEVEL;
  const headSha = branch === null && detachedAtDefaultTip ? ORIGIN_DEFAULT_SHA : HEAD_SHA;
  const originDefaultRef = `origin/${defaultBranch}`;

  return {
    execa: async (_command, args) => {
      const ok = (stdout: string): { exitCode: number; stdout: string; stderr: string } => ({
        exitCode: 0,
        stdout,
        stderr: "",
      });

      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) return ok(toplevel);
      if (gitArgsEqual(args, GIT_COMMON_DIR_ARGS)) return ok(SHARED_COMMON_DIR);
      if (gitArgsEqual(args, GIT_CURRENT_BRANCH_ARGS)) return ok(branch ?? DETACHED_HEAD_REF);
      if (gitArgsEqual(args, GIT_ORIGIN_HEAD_REF_ARGS)) return ok(originDefaultRef);
      if (gitArgsEqual(args, GIT_STATUS_PORCELAIN_ARGS)) return ok(clean ? "" : DIRTY_PORCELAIN_LINE);
      if (gitArgsEqual(args, [GIT_ROOT_COMMAND.REV_PARSE, originDefaultRef])) return ok(ORIGIN_DEFAULT_SHA);
      if (
        args.length === 4
        && args[0] === GIT_ROOT_COMMAND.SHOW_REF
        && args[1] === GIT_ROOT_COMMAND.VERIFY
        && args[2] === GIT_ROOT_COMMAND.QUIET
        && originWorkRefs.has(args[3])
      ) {
        return ok("");
      }
      if (gitArgsEqual(args, GIT_HEAD_SHA_ARGS)) return ok(headSha);
      if (gitArgsEqual(args, GIT_REMOTE_GET_URL_ORIGIN_ARGS)) return ok(SIMULATED_ORIGIN_URL);
      if (gitArgsEqual(args, GIT_CORE_BARE_ARGS)) return ok(NON_BARE_CORE_BARE);

      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
}

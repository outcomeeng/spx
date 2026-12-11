/**
 * Pure vocabulary and types for git worktree layouts, decoupled from git subprocess execution
 * so level-1 tests and generators import them without reaching outside memory.
 *
 * @module harnesses/worktree-layout/types
 */

/**
 * The source repository's initial branch, fixed so it does not depend on the
 * machine's `init.defaultBranch`. Generators that add branch-bearing worktrees
 * (`git worktree add -b`) must keep their generated branch names distinct from
 * this, or `-b` fails creating a branch that already exists.
 */
export const SEED_BRANCH = "trunk";

/** One worktree to provision under the layout's container. */
export type WorktreeSpec = {
  /** Directory basename of the worktree under the container. */
  readonly name: string;
  /** Branch to check out; omitted means detached at the base commit. */
  readonly branch?: string;
};

/**
 * A git worktree layout to provision for real against the filesystem, modeling
 * git directly: bareness, an optional `origin` URL, and the worktrees that exist.
 */
export type WorktreeLayoutSpec = {
  /** Bare-repository pool (`true`) or non-bare repository (`false`). */
  readonly bare: boolean;
  /** The bare repository's directory name (pool only); defaults to `repo`. */
  readonly bareName?: string;
  /** The `origin` remote URL set on the repository; omitted leaves `origin` unset. */
  readonly origin?: string;
  /** Worktrees to provision. For a non-bare repository the first entry is the main working tree. */
  readonly worktrees: readonly WorktreeSpec[];
};

import type { ExecResult, GitDependencies } from "@/lib/git/root";
import { MINIMAL_SPEC_TREE_CONFIG } from "@testing/generators/config/config";
import { withInMemoryStatusProduct } from "@testing/harnesses/node-status/status-product";

const STAGED_FILE_CONTENT = "";
const ANSWERED_STDERR = "";

/** One invocation the observing git runner received: the executable, its argument vector, and its working directory. */
export type GitInvocation = {
  readonly executable: string;
  readonly args: readonly string[];
  readonly cwd: string | undefined;
};

/** An in-memory git repository whose index holds exactly the staged files, and an observing runner over it. */
export type StagedRepository = {
  readonly productDir: string;
  /** Forwards every invocation to the repository's git and records it. */
  readonly git: {
    readonly deps: GitDependencies;
    readonly invocations: readonly GitInvocation[];
  };
};

/**
 * Wrap `inner` in a recording collaborator: every invocation is forwarded unchanged
 * to `inner`, and its executable, arguments, and working directory are appended to
 * `invocations` (spy at the injected git boundary), so a test observes both the
 * command the tracked-path query ran and the answer git gave it.
 */
export function createObservingGitDependencies(inner: GitDependencies): {
  readonly deps: GitDependencies;
  readonly invocations: readonly GitInvocation[];
} {
  const invocations: GitInvocation[] = [];
  return {
    deps: {
      execa: (executable, args, options) => {
        invocations.push({ executable, args: [...args], cwd: options?.cwd });
        return inner.execa(executable, args, options);
      },
    },
    invocations,
  };
}

/**
 * Write each of `files` (product-relative, `/`-separated) as an empty file of an in-memory
 * product, and stage exactly those in its git repository. The callback receives the
 * repository root and an observing runner over the repository's git.
 */
export async function withStagedRepository(
  files: ReadonlySet<string>,
  callback: (repository: StagedRepository) => Promise<void>,
): Promise<void> {
  await withInMemoryStatusProduct(MINIMAL_SPEC_TREE_CONFIG, async ({ env, git, track }) => {
    for (const file of files) await env.writeRaw(file, STAGED_FILE_CONTENT);
    await track([...files]);
    await callback({ productDir: env.productDir, git: createObservingGitDependencies(git) });
  });
}

/**
 * A git runner that answers every invocation with the chosen exit code and standard
 * output, and empty standard error, without running git — standing in for a git run
 * that exits with an arbitrary code (failure simulation at the injected git boundary:
 * a real git cannot be made to exit with an arbitrary code on demand).
 */
export function createAnsweringGitDependencies(
  answer: Omit<ExecResult, "stderr">,
): GitDependencies {
  return { execa: () => Promise.resolve({ ...answer, stderr: ANSWERED_STDERR }) };
}

/**
 * A git runner whose every invocation rejects with `cause`, standing in for an
 * unavailable git executable (failure simulation at the injected git boundary).
 */
export function createFailingGitDependencies(cause: Error): GitDependencies {
  return { execa: () => Promise.reject(cause) };
}

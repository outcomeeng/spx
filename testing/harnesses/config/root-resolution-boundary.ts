/**
 * Product-root resolution against a real git worktree in a temporary directory, the real boundary
 * the in-memory root-resolution harness stands in for at level 1.
 *
 * @module harnesses/config/root-resolution-boundary
 */

import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";

import { resolveProductDir } from "@/domains/config/root";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { GIT_TEST_FLAGS, GIT_TEST_SUBCOMMANDS, runGit } from "@testing/harnesses/git-test-constants";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

export type RealWorktreeRootObservation = {
  readonly resolvedProductDir: string;
  readonly worktreeRoot: string;
};

/**
 * Initializes a git worktree in a temporary directory, resolves the product directory from a
 * subdirectory two levels below its root through real git, and reports both paths with symbolic
 * links resolved.
 */
export async function observeRealWorktreeRoot(
  segments: readonly [string, string],
): Promise<RealWorktreeRootObservation> {
  return withTempDir(sampleConfigTestValue(CONFIG_TEST_GENERATOR.tempPrefix()), async (root) => {
    await runGit(root, [GIT_TEST_SUBCOMMANDS.INIT, GIT_TEST_FLAGS.QUIET]);
    const subdirectory = join(root, ...segments);
    await mkdir(subdirectory, { recursive: true });
    return {
      resolvedProductDir: await realpath(resolveProductDir(subdirectory).productDir),
      worktreeRoot: await realpath(root),
    };
  });
}

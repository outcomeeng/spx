/**
 * Level-2 harness that runs the git command helpers in one repository under an environment that
 * names another, and records which repository each command acted on.
 *
 * @module testing/harnesses/git-command-observations
 */

import { realpath } from "node:fs/promises";
import { join } from "node:path";

import { GIT_DIR_BASENAME, GIT_SHOW_TOPLEVEL_ARGS } from "@/lib/git/root";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { sampleGitWorktreeTestValue } from "@testing/generators/git-worktree/git-worktree";
import {
  GIT_TEST_CONFIG,
  GIT_TEST_ENVIRONMENT_KEYS,
  GIT_TEST_FLAGS,
  GIT_TEST_SUBCOMMANDS,
  readGit,
  runGit,
} from "@testing/harnesses/git-test-constants";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const REPOSITORY_PREFIX = "spx-git-command-";
const OTHER_REPOSITORY_PREFIX = "spx-git-command-other-";
const LOCAL_CONFIG_FLAG = "--local";
const LIST_CONFIG_FLAG = "--list";

/** What each git command run in one repository did, under an environment that names another. */
export interface ExplicitGitEnvironmentObservation {
  readonly repository: string;
  /** The repository `readGit` resolved. */
  readonly repositoryRead: string;
  /** The value `runGit` wrote, and the one the repository holds. */
  readonly writtenValue: string;
  readonly repositoryValue: string;
  /** The local configuration of the repository the environment names. */
  readonly otherRepositoryConfig: string;
}

/** Runs `runGit` and `readGit` in one repository with `GIT_DIR` and `GIT_WORK_TREE` naming another. */
export function observeExplicitGitEnvironment(): Promise<ExplicitGitEnvironmentObservation> {
  return withTempDir(REPOSITORY_PREFIX, (repository) =>
    withTempDir(OTHER_REPOSITORY_PREFIX, async (other) => {
      for (const directory of [repository, other]) {
        await runGit(directory, [GIT_TEST_SUBCOMMANDS.INIT, GIT_TEST_FLAGS.QUIET]);
      }
      const environment = {
        [GIT_TEST_ENVIRONMENT_KEYS.DIR]: join(other, GIT_DIR_BASENAME),
        [GIT_TEST_ENVIRONMENT_KEYS.WORK_TREE]: other,
      };
      const writtenValue = sampleGitWorktreeTestValue(arbitraryPathSegment());
      await runGit(
        repository,
        [GIT_TEST_SUBCOMMANDS.CONFIG, GIT_TEST_CONFIG.USER_NAME_KEY, writtenValue],
        environment,
      );
      return {
        repository: await realpath(repository),
        repositoryRead: await realpath(await readGit(repository, GIT_SHOW_TOPLEVEL_ARGS, environment)),
        writtenValue,
        repositoryValue: await readGit(
          repository,
          [GIT_TEST_SUBCOMMANDS.CONFIG, LOCAL_CONFIG_FLAG, GIT_TEST_CONFIG.USER_NAME_KEY],
        ),
        otherRepositoryConfig: await readGit(
          other,
          [GIT_TEST_SUBCOMMANDS.CONFIG, LOCAL_CONFIG_FLAG, LIST_CONFIG_FLAG],
        ),
      };
    }));
}

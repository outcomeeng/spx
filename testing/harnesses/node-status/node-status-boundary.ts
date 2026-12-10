/**
 * The node-status harnesses on the real file system: a temporary product directory that holds a real
 * git repository, for tests above level 1.
 *
 * @module testing/harnesses/node-status/node-status-boundary
 */

import { execa } from "execa";

import type { Config } from "@/config/types";
import { GIT_ROOT_COMMAND, type GitDependencies } from "@/lib/git/root";
import { defaultStateStoreFileSystem } from "@/lib/state-store";
import type { PinCurrencyCheckout, PinnedNodeFixture } from "@testing/generators/node-status/node-status";
import {
  buildGitTestEnvironment,
  GIT_TEST_CONFIG,
  GIT_TEST_FLAGS,
  GIT_TEST_SUBCOMMANDS,
} from "@testing/harnesses/git-test-vocabulary";
import {
  type PinnedNodeRepository,
  type PinnedSpecFixture,
  withPinCurrencyCheckout,
  withPinnedNodeRepository,
} from "@testing/harnesses/node-status/node-status";
import type { StatusProductProvider } from "@testing/harnesses/node-status/status-product";
import { withTestEnv } from "@testing/harnesses/spec-tree/spec-tree";

const FIXTURE_COMMIT_MESSAGE = "node-status fixture";

/**
 * A git runner conforming to the production `GitDependencies` interface whose every
 * run uses the isolated git test environment: inherited Git context stripped, the
 * developer's global git config neutralized, and the GitHub Actions reporter trigger
 * removed, with no ambient environment extended. A run that exits non-zero, or that
 * reports no exit code, rejects.
 */
export const isolatedFixtureGitDependencies: GitDependencies = {
  execa: async (command, args, options) => {
    const result = await execa(command, args, {
      ...options,
      env: buildGitTestEnvironment(),
      extendEnv: false,
    });
    if (result.exitCode === undefined) {
      throw new Error(`${command} ${args.join(" ")} reported no exit code`);
    }
    return {
      exitCode: result.exitCode,
      stdout: typeof result.stdout === "string" ? result.stdout : String(result.stdout),
      stderr: typeof result.stderr === "string" ? result.stderr : String(result.stderr),
    };
  },
};

/**
 * Run git in `productDir` through the isolated fixture git runner, taking the
 * executable from its production owner; a non-zero exit rejects.
 */
export async function runFixtureGit(productDir: string, args: readonly string[]): Promise<string> {
  const result = await isolatedFixtureGitDependencies.execa(GIT_ROOT_COMMAND.EXECUTABLE, [...args], {
    cwd: productDir,
  });
  return result.stdout;
}

/** Make `productDir` a git repository whose index holds `paths`. */
async function trackPaths(productDir: string, paths: readonly string[]): Promise<void> {
  await runFixtureGit(productDir, [GIT_TEST_SUBCOMMANDS.INIT]);
  await runFixtureGit(productDir, [GIT_TEST_SUBCOMMANDS.ADD, ...paths]);
}

/** Make `productDir` a git repository, record `paths` in a commit under a fixed test identity, and return its id. */
export async function commitPaths(productDir: string, paths: readonly string[]): Promise<string> {
  await trackPaths(productDir, paths);
  await runFixtureGit(productDir, [
    GIT_TEST_FLAGS.CONFIG_OVERRIDE,
    `${GIT_TEST_CONFIG.USER_NAME_KEY}=${GIT_TEST_CONFIG.USER_NAME}`,
    GIT_TEST_FLAGS.CONFIG_OVERRIDE,
    `${GIT_TEST_CONFIG.EMAIL_KEY}=${GIT_TEST_CONFIG.EMAIL}`,
    GIT_TEST_SUBCOMMANDS.COMMIT,
    GIT_ROOT_COMMAND.QUIET,
    GIT_TEST_FLAGS.COMMIT_MESSAGE,
    FIXTURE_COMMIT_MESSAGE,
  ]);
  return runFixtureGit(productDir, [GIT_ROOT_COMMAND.REV_PARSE, GIT_ROOT_COMMAND.HEAD]);
}

/** Provides a product in a temporary directory, removed when the callback returns or throws. */
export const withRealStatusProduct: StatusProductProvider = (config, callback) =>
  withTestEnv(config, (env) =>
    callback({
      env,
      git: isolatedFixtureGitDependencies,
      stateFiles: defaultStateStoreFileSystem,
      track: (paths) => trackPaths(env.productDir, paths),
      commit: (paths) => commitPaths(env.productDir, paths),
    }));

/** The pinned node repository as a real git repository in a temporary directory. */
export function withRealPinnedNodeRepository(
  fixture: PinnedNodeFixture,
  config: Config,
  callback: (repository: PinnedNodeRepository) => Promise<void>,
  specFixture?: PinnedSpecFixture,
): Promise<void> {
  return withPinnedNodeRepository(fixture, config, callback, specFixture, withRealStatusProduct);
}

/** The pin-currency checkout as a real git repository in a temporary directory. */
export function withRealPinCurrencyCheckout(
  checkout: PinCurrencyCheckout,
  callback: (repository: PinnedNodeRepository) => Promise<void>,
): Promise<void> {
  return withPinCurrencyCheckout(checkout, callback, withRealStatusProduct);
}

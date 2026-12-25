/**
 * In-memory journal test harness — an in-memory product directory, state-store
 * file system, and scripted git runner for journal command-runtime tests, plus
 * a recording streaming sink that captures the events the runtime emits.
 *
 * @module journal/testing/harness
 */

import { join } from "node:path";

import type { JournalStreamSink } from "@/commands/journal/runtime";
import type { JournalEvent } from "@/lib/agent-run-journal";
import { GIT_COMMON_DIR_ARGS, GIT_DIR_BASENAME, GIT_SHOW_TOPLEVEL_ARGS, type GitDependencies } from "@/lib/git/root";
import type { StateStoreFileSystem } from "@/lib/state-store";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import {
  GIT_TEST_FLAGS,
  GIT_TEST_OUTPUT,
  GIT_TEST_REF,
  GIT_TEST_SUBCOMMANDS,
} from "@testing/harnesses/git-test-vocabulary";
import {
  createDelegatingStateStoreFileSystem,
  createInMemoryStateStoreFileSystem,
} from "@testing/harnesses/state/in-memory-file-system";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

const GIT_UNAVAILABLE_MESSAGE = "git not found";
const DEFAULT_JOURNAL_BRANCH = "main";
const DEFAULT_JOURNAL_HEAD_SHA = "0123456789abcdef0123456789abcdef01234567";
const SYMLINK_DEVICE_ID = 1;
const SYMLINK_INODE = 999_999;

/**
 * A {@link GitDependencies} double whose git invocation always rejects, standing in for
 * git not being installed. The journal verbs' scope resolution then falls back to cwd and
 * the fixed branch identity, so a test exercises the git-unavailable path deterministically.
 */
export function failingGitDependencies(): GitDependencies {
  return { execa: () => Promise.reject(new Error(GIT_UNAVAILABLE_MESSAGE)) };
}

/**
 * A scripted {@link GitDependencies} double for an in-memory repository at `productDir`
 * on branch `branch`, answering the repository-root and branch-identity git queries.
 */
export function scriptedJournalGitDependencies(
  productDir: string,
  branch: string = DEFAULT_JOURNAL_BRANCH,
): GitDependencies {
  const succeed = (args: readonly string[], stdout: string) => ({
    args,
    exitCode: 0,
    stdout,
    stderr: "",
  });
  return createRecordingGitRunner({
    commands: [
      succeed(GIT_SHOW_TOPLEVEL_ARGS, productDir),
      succeed(GIT_COMMON_DIR_ARGS, join(productDir, GIT_DIR_BASENAME)),
      succeed(
        [GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_FLAGS.IS_INSIDE_WORK_TREE],
        GIT_TEST_OUTPUT.IS_INSIDE_WORK_TREE_TRUE,
      ),
      succeed(
        [GIT_TEST_SUBCOMMANDS.REV_PARSE, "--abbrev-ref", GIT_TEST_REF.HEAD_NAME],
        branch,
      ),
      succeed([GIT_TEST_SUBCOMMANDS.REV_PARSE, GIT_TEST_REF.HEAD_NAME], DEFAULT_JOURNAL_HEAD_SHA),
      succeed(
        [GIT_TEST_SUBCOMMANDS.SYMBOLIC_REF, "--short", GIT_TEST_REF.HEAD_NAME],
        branch,
      ),
    ],
  });
}

/**
 * Wraps `delegate` so `lstat(symlinkPath)` reports a symbolic link (`isFile() === false`,
 * `isSymbolicLink() === true`), letting level-1 tests verify symlink rejection in memory.
 */
export function withSymlinkPath(
  delegate: StateStoreFileSystem,
  symlinkPath: string,
): StateStoreFileSystem {
  return createDelegatingStateStoreFileSystem(delegate, {
    lstat: (path) => {
      if (path === symlinkPath) {
        return Promise.resolve({
          birthtimeMs: 0,
          dev: SYMLINK_DEVICE_ID,
          ino: SYMLINK_INODE,
          isDirectory: () => false,
          isFile: () => false,
          isSymbolicLink: () => true,
        });
      }
      return delegate.lstat(path);
    },
  });
}

export interface JournalHarness {
  /** Absolute path to the in-memory product directory. */
  readonly productDir: string;
  /** In-memory state-store filesystem rooted at `productDir`. */
  readonly fs: StateStoreFileSystem;
  /** Scripted git dependencies for `productDir`. */
  readonly git: GitDependencies;
  /** No-op cleanup hook preserved for symmetric lifecycle callers. */
  cleanup(): Promise<void>;
}

/** Creates an in-memory journal test harness. */
export async function createJournalHarness(): Promise<JournalHarness> {
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const fs = createInMemoryStateStoreFileSystem();
  await fs.mkdir(productDir, { recursive: true });
  return {
    productDir,
    fs,
    git: scriptedJournalGitDependencies(productDir),
    cleanup: async () => {},
  };
}

/** Runs `callback` with a fresh in-memory product directory, filesystem, and scripted git runner. */
export async function withJournalHarness(
  callback: (productDir: string, fs: StateStoreFileSystem, git: GitDependencies) => Promise<void>,
): Promise<void> {
  const harness = await createJournalHarness();
  try {
    await callback(harness.productDir, harness.fs, harness.git);
  } finally {
    await harness.cleanup();
  }
}

/** A streaming sink that records every event the runtime emits, exercised through DI. */
export class RecordingJournalStreamSink implements JournalStreamSink {
  readonly emitted: JournalEvent[] = [];

  emit(event: JournalEvent): Promise<void> {
    this.emitted.push(event);
    return Promise.resolve();
  }
}

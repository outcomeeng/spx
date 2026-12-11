/**
 * Session records whose references are resolved in memory and against a real repository, so a level-2
 * test shows that both give each reference the same verdict and that neither changes a file.
 *
 * @module harnesses/session/reconcile-boundary
 */

import { realpath } from "node:fs/promises";
import { join } from "node:path";

import { defaultSessionFileSystem } from "@/commands/session/file-system";
import { type ReconcileDependencies, resolveReferences } from "@/commands/session/reconcile";
import { DEFAULT_SESSION_METADATA } from "@/domains/session/list";
import type { ReconcileFinding } from "@/domains/session/reconcile";
import { type FileTree, nodeFileTree } from "@/lib/file-system/file-tree";
import {
  defaultGitDependencies,
  GIT_DIR_BASENAME,
  GIT_ROOT_COMMAND,
  GIT_SHOW_REF_MISSING_REF_EXIT_CODE,
  REMOTE_ORIGIN_REF_PREFIX,
} from "@/lib/git/root";
import { GIT_SUCCESS_EXIT_CODE } from "@/lib/git/tracked-paths";
import type { ReconcileBoundaryScenario } from "@testing/generators/session/reconcile";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { GIT_TEST_FLAGS, GIT_TEST_REF, GIT_TEST_SUBCOMMANDS } from "@testing/harnesses/git-test-constants";
import { withGitWorktreeEnv } from "@testing/harnesses/git-worktree/git-worktree";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { createRecordingGitRunner } from "@testing/harnesses/test-environment/recording-git-runner";

/** What resolving the references of each record observed, without any verdict of its own. */
export interface ReconcileBoundaryObservation {
  /** The findings of each record, in the scenario's order. */
  readonly findings: readonly (readonly ReconcileFinding[])[];
  readonly filesBefore: ReadonlyMap<string, string>;
  readonly filesAfter: ReadonlyMap<string, string>;
}

/** Every file below `directory` of `tree` with its content, the Git directory left out. */
async function filesBelow(tree: FileTree, directory: string): Promise<ReadonlyMap<string, string>> {
  const files = new Map<string, string>();
  for (const entry of await tree.readDirectory(directory)) {
    const path = join(directory, entry.name);
    if (entry.isFile) files.set(path, await tree.readText(path));
    else if (entry.isDirectory && entry.name !== GIT_DIR_BASENAME) {
      for (const [below, content] of await filesBelow(tree, path)) files.set(below, content);
    }
  }
  return files;
}

async function observeReconciliation(
  scenario: ReconcileBoundaryScenario,
  tree: FileTree,
  cwd: string,
  deps: ReconcileDependencies,
): Promise<ReconcileBoundaryObservation> {
  const filesBefore = await filesBelow(tree, cwd);
  const findings: (readonly ReconcileFinding[])[] = [];
  for (const record of scenario.records) {
    findings.push(await resolveReferences({ ...DEFAULT_SESSION_METADATA, ...record }, cwd, deps));
  }
  return { findings, filesBefore, filesAfter: await filesBelow(tree, cwd) };
}

/** The observation over files held in memory and scripted git answers. */
export async function observeInMemoryReconciliation(
  scenario: ReconcileBoundaryScenario,
): Promise<ReconcileBoundaryObservation> {
  const cwd = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const tree = createInMemoryFileTree();
  await tree.writeText(join(cwd, scenario.existingPath), scenario.existingPath);
  const git = createRecordingGitRunner({
    commands: [
      { branch: scenario.heldBranch, exitCode: GIT_SUCCESS_EXIT_CODE },
      { branch: scenario.goneBranch, exitCode: GIT_SHOW_REF_MISSING_REF_EXIT_CODE },
    ].map(({ branch, exitCode }) => ({
      args: [
        GIT_ROOT_COMMAND.SHOW_REF,
        GIT_ROOT_COMMAND.VERIFY,
        GIT_ROOT_COMMAND.QUIET,
        `${REMOTE_ORIGIN_REF_PREFIX}${branch}`,
      ],
      exitCode,
      stdout: "",
      stderr: "",
    })),
  });
  return observeReconciliation(scenario, tree, cwd, { git, readFile: async (path) => tree.readText(path) });
}

/** Hand the callback the observation over a temporary git repository. */
export async function withRealReconciliation(
  scenario: ReconcileBoundaryScenario,
  callback: (observed: ReconcileBoundaryObservation) => void,
): Promise<void> {
  await withGitWorktreeEnv(async (env) => {
    await env.writeTracked(scenario.existingPath, scenario.existingPath);
    await env.commit(scenario.existingPath);
    const goneRef = `${GIT_TEST_REF.REMOTE_ORIGIN_PREFIX}${scenario.goneBranch}`;
    for (const ref of [`${GIT_TEST_REF.REMOTE_ORIGIN_PREFIX}${scenario.heldBranch}`, goneRef]) {
      await env.runGit([GIT_TEST_SUBCOMMANDS.UPDATE_REF, ref, GIT_TEST_REF.HEAD_NAME]);
    }
    await env.runGit([GIT_TEST_SUBCOMMANDS.UPDATE_REF, GIT_TEST_FLAGS.DELETE, goneRef]);
    callback(
      await observeReconciliation(scenario, nodeFileTree, await realpath(env.productDir), {
        git: defaultGitDependencies,
        readFile: async (path, encoding) => defaultSessionFileSystem.readFile(path, encoding),
      }),
    );
  });
}

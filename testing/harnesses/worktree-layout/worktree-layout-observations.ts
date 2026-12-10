/**
 * Level-2 harness that provisions a worktree layout once with a returning callback and once with a
 * throwing one, under a caller that holds `GIT_*` variables, and records what a test of the layout
 * reads.
 *
 * @module testing/harnesses/worktree-layout/worktree-layout-observations
 */

import { realpath } from "node:fs/promises";

import { detectWorktreeProductRoot } from "@/lib/git/root";
import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import { GIT_WORKTREE_TEST_GENERATOR, sampleGitWorktreeTestValue } from "@testing/generators/git-worktree/git-worktree";
import { GIT_TEST_ENVIRONMENT_KEYS } from "@testing/harnesses/git-test-vocabulary";
import { withProcessEnv } from "@testing/harnesses/process-env/process-env";
import { withWorktreeLayoutEnv } from "@testing/harnesses/worktree-layout/worktree-layout";

/** The caller's variables during one run of the layout, and after it. */
export interface LayoutEnvironmentObservation {
  readonly callerDir: string;
  readonly callerCeiling: string;
  readonly dirInside: string | undefined;
  readonly ceilingInside: string | undefined;
  readonly dirAfter: string | undefined;
  readonly ceilingAfter: string | undefined;
}

/** What resolving a worktree by name returned. */
export interface WorktreeLocationObservation {
  /** The path the layout returned for a provisioned worktree, and the worktree root git reports there. */
  readonly worktreePath: string;
  readonly canonicalPath: string;
  readonly canonicalRoot: string;
  readonly isGitRepo: boolean;
  /** Whether resolving a name that was not provisioned threw. */
  readonly missingNameThrew: boolean;
}

export interface WorktreeLayoutObservations extends WorktreeLocationObservation {
  /** Whether provisioning a non-bare layout with no worktree threw. */
  readonly emptyLayoutThrew: boolean;
  readonly returned: LayoutEnvironmentObservation;
  readonly thrown: LayoutEnvironmentObservation & { readonly error: Error; readonly received: unknown };
}

const DIR_KEY = GIT_TEST_ENVIRONMENT_KEYS.DIR;
const CEILING_KEY = GIT_TEST_ENVIRONMENT_KEYS.CEILING_DIRECTORIES;

function throws(action: () => unknown): boolean {
  try {
    action();
    return false;
  } catch {
    return true;
  }
}

/** Provisions the layouts and records what each run did. */
export async function observeWorktreeLayout(): Promise<WorktreeLayoutObservations> {
  const name = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
  // The generator's keys start with a lowercase letter, so the uppercased name was never provisioned.
  const missingName = name.toUpperCase();
  const layout = { bare: false, worktrees: [{ name }] };
  const [callerDir, callerCeiling] = [
    sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.bogusGitDir()),
    sampleGitWorktreeTestValue(GIT_WORKTREE_TEST_GENERATOR.ceilingDirectory()),
  ];
  const inside = () => ({ dirInside: process.env[DIR_KEY], ceilingInside: process.env[CEILING_KEY] });
  const after = () => ({ dirAfter: process.env[DIR_KEY], ceilingAfter: process.env[CEILING_KEY] });
  const observations: WorktreeLayoutObservations[] = [];

  await withProcessEnv({ [DIR_KEY]: callerDir, [CEILING_KEY]: callerCeiling }, async () => {
    const seen: ReturnType<typeof inside>[] = [];
    const located: WorktreeLocationObservation[] = [];
    await withWorktreeLayoutEnv(layout, async (env) => {
      seen.push(inside());
      const worktreePath = env.worktree(name);
      const root = await detectWorktreeProductRoot(worktreePath);
      located.push({
        worktreePath,
        canonicalPath: await realpath(worktreePath),
        canonicalRoot: await realpath(root.productDir),
        isGitRepo: root.isGitRepo,
        missingNameThrew: throws(() => env.worktree(missingName)),
      });
    });
    const returnedAfter = after();

    const error = new Error(name);
    const received: unknown = await withWorktreeLayoutEnv(layout, async () => {
      seen.push(inside());
      throw error;
    }).catch((caught: unknown) => caught);
    const thrownAfter = after();

    const emptyLayoutThrew = await withWorktreeLayoutEnv({ bare: false, worktrees: [] }, async () => undefined)
      .then(() => false, () => true);

    const returnedInside = seen.at(0);
    const thrownInside = seen.at(1);
    const location = located.at(0);
    if (location === undefined || returnedInside === undefined || thrownInside === undefined) {
      throw new Error("the worktree layout ran no callback");
    }
    observations.push({
      ...location,
      emptyLayoutThrew,
      returned: { callerDir, callerCeiling, ...returnedInside, ...returnedAfter },
      thrown: { callerDir, callerCeiling, ...thrownInside, ...thrownAfter, error, received },
    });
  });

  const observation = observations.at(0);
  if (observation === undefined) throw new Error("the worktree layout was not observed");
  return observation;
}

/**
 * Checkouts of one repository that share a run store and stand on branches of their own, so a test
 * can start a run in one checkout and address it from another.
 *
 * @module harnesses/verify/run-lookup
 */

import { dirname } from "node:path";

import * as fc from "fast-check";

import { VERIFY_CLI_ENV, type VerifyCliDeps } from "@/commands/verify/cli";
import { journalRunFilePath } from "@/domains/journal/run-scope";
import { VERIFY_VERIFICATION_TYPE, verifyInputRecordPath } from "@/domains/verify/verify";
import type { JournalEvent } from "@/lib/agent-run-journal";
import { slugBranchIdentity, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";

import {
  createDelegatingStateStoreFileSystem,
  createInMemoryStateStoreFileSystem,
} from "@testing/harnesses/state/in-memory-file-system";

import {
  createRecordingStreamSink,
  createVerifyRunContextScenario,
  readVerifyRunEvents,
  startedRunToken,
  verifyAppendDeps,
  type VerifyRunContextScenario,
  withVerificationType,
} from "./harness";

const CHECKOUT_COUNT = 3;

/** What a refused lookup has to say of the checkouts it searched, written out apart from the source. */
export const NO_CHECKOUT_HOLDS_THE_RUN = "no checkout of the repository holds the run token";

/** The reason a store that cannot be read gives. */
export const UNREADABLE_STORE_REASON = "the run store refuses to be read";

/** The dependencies of `checkout` over its store, whose directories cannot be listed. */
export function unreadableStoreDeps(checkout: LookupCheckout): VerifyCliDeps {
  const { fs } = checkout.deps;
  if (fs === undefined) throw new Error("run lookup harness: the checkout has no store");
  return {
    ...checkout.deps,
    fs: createDelegatingStateStoreFileSystem(fs, {
      readdir: async () => {
        throw new Error(UNREADABLE_STORE_REASON);
      },
    }),
  };
}

/** One checkout: its scenario and dependencies, and the branch key its commands use on their own. */
export interface LookupCheckout {
  readonly scenario: VerifyRunContextScenario;
  readonly deps: VerifyCliDeps;
  readonly branchKey: string;
}

export interface LookupRepository {
  /** The checkout the run is started in. */
  readonly holder: LookupCheckout;
  /** A checkout on another branch. */
  readonly other: LookupCheckout;
  /** A further checkout on a third branch. */
  readonly third: LookupCheckout;
  /** The other checkout with `SPX_VERIFY_BRANCH` naming the holder's branch. */
  readonly otherNamingHolder: LookupCheckout;
  readonly runToken: string;
  /** Hold the run under the branch key of `checkout` as well. */
  readonly copyRunTo: (checkout: LookupCheckout) => Promise<void>;
  /** The run's events as its holder reads them. */
  readonly holderEvents: () => Promise<readonly JournalEvent[]>;
}

/** A repository of three checkouts whose first one has started a review run. */
export async function createLookupRepository(): Promise<LookupRepository> {
  const store = createInMemoryStateStoreFileSystem();
  const scenario = withVerificationType(createVerifyRunContextScenario(), VERIFY_VERIFICATION_TYPE.REVIEW);
  const [holderBranch, otherBranch, thirdBranch] = sampleGeneratedValue(
    fc.uniqueArray(STATE_STORE_TEST_GENERATOR.branchIdentity(), {
      minLength: CHECKOUT_COUNT,
      maxLength: CHECKOUT_COUNT,
    }),
  );
  const checkoutOn = (branchIdentity: string): LookupCheckout => {
    const own = { ...scenario, branchIdentity };
    return {
      scenario: own,
      deps: verifyAppendDeps(own, store, createRecordingStreamSink().sink),
      branchKey: slugBranchIdentity(branchIdentity),
    };
  };
  const holder = checkoutOn(holderBranch);
  const other = checkoutOn(otherBranch);
  const runToken = await startedRunToken(holder.scenario, holder.deps);
  const runFiles = (branchSlug: string): readonly string[] =>
    [journalRunFilePath, verifyInputRecordPath].map((pathOf) => {
      const path = pathOf({
        productDir: scenario.productDir,
        branchSlug,
        type: VERIFY_VERIFICATION_TYPE.REVIEW,
        runToken,
      });
      if (!path.ok) throw new Error(`run lookup harness: ${path.error}`);
      return path.value;
    });
  return {
    holder,
    other,
    third: checkoutOn(thirdBranch),
    otherNamingHolder: {
      ...other,
      deps: { ...other.deps, processEnv: { [VERIFY_CLI_ENV.BRANCH]: holderBranch } },
    },
    runToken,
    copyRunTo: async (checkout) => {
      const targets = runFiles(checkout.branchKey);
      for (const [index, source] of runFiles(holder.branchKey).entries()) {
        await store.mkdir(dirname(targets[index]), { recursive: true });
        await store.writeFile(targets[index], await store.readFile(source, STATE_STORE_TEXT_ENCODING));
      }
    },
    holderEvents: async () => readVerifyRunEvents(holder.scenario, runToken, store),
  };
}

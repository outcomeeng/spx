import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import {
  VERIFY_CHANGE_INVENTORY_ENTRY_FIELD,
  VERIFY_CHANGE_KIND,
  VERIFY_RUN_CONTEXT_EVENT_FIELD,
} from "@/domains/verify/verify";
import { GIT_SUCCESS_EXIT_CODE } from "@/lib/git/tracked-paths";
import { compareAsciiStrings } from "@/lib/state-store";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { withVerifyCommitlessDirectory } from "@testing/harnesses/verify/real-run-repositories";
import { observeInMemoryRunContext, observeRealRunContext } from "@testing/harnesses/verify/run-context-boundary";
import { VERIFY_COMMITLESS_DIRECTORY } from "@testing/harnesses/verify/run-repositories";

describe("Scenario: run context at the real boundary", () => {
  it("records the same change inventory, creates the new run's payload directory, and removes the sealed run's, in memory and in a real repository", async () => {
    const paths = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.mixedChangesetPaths());

    const inMemory = await observeInMemoryRunContext(paths);
    const real = await observeRealRunContext(paths);

    for (const observed of [inMemory, real]) {
      expect(observed.sealed.exitCode, observed.sealed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(observed.started.exitCode, observed.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(observed.sealedDirectoryBefore).toBe(true);
      expect(observed.sealedDirectoryAfter).toBe(false);
      expect(observed.startedDirectory).toBe(true);
    }
    expect(real.changeInventory).toEqual(inMemory.changeInventory);
    expect(real.changeInventory).toEqual(
      [
        { path: paths.added, changeKind: VERIFY_CHANGE_KIND.ADDED },
        { path: paths.renamedFrom, changeKind: VERIFY_CHANGE_KIND.DELETED },
        { path: paths.renamedTo, changeKind: VERIFY_CHANGE_KIND.ADDED },
        { path: paths.deleted, changeKind: VERIFY_CHANGE_KIND.DELETED },
      ]
        .sort((left, right) => compareAsciiStrings(left.path, right.path))
        .map(({ path, changeKind }) => ({
          [VERIFY_CHANGE_INVENTORY_ENTRY_FIELD.PATH]: path,
          [VERIFY_CHANGE_INVENTORY_ENTRY_FIELD.CHANGE_KIND]: changeKind,
        })),
    );
  });

  it.each(Object.values(VERIFY_COMMITLESS_DIRECTORY))(
    "starts a file-scope run %s and records no head commit, with real git",
    async (kind) => {
      await withVerifyCommitlessDirectory(kind, async (directory) => {
        const run = await directory.startFileRun();

        expect(directory.gitExitCode).not.toBe(GIT_SUCCESS_EXIT_CODE);
        expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(run.runContextData).toHaveLength(1);
        expect(run.runContextData[0]).not.toHaveProperty(VERIFY_RUN_CONTEXT_EVENT_FIELD.HEAD_COMMIT);
      });
    },
  );
});

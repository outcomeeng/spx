import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_RECONCILIATION_RESULT_FIELD } from "@/domains/verify/reconciliation";
import { VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { RECONCILIATION_TEST_GENERATOR } from "@testing/generators/verify/reconciliation";
import {
  sampleVerifyTestValue,
  VERIFY_CHANGE_OPERATION,
  VERIFY_TEST_GENERATOR,
} from "@testing/generators/verify/verify";
import { withInMemoryVerifyChangeInventoryRepository } from "@testing/harnesses/verify/in-memory-run-repositories";
import { withVerifyChangeInventoryRepository } from "@testing/harnesses/verify/real-run-repositories";
import type { VerifyChangeInventoryRepository } from "@testing/harnesses/verify/run-repositories";

/**
 * Start a run of a changeset that renames one path, judge the path it deletes and not the path it adds,
 * and reconcile the run twice: with the checkout as it stands, and with every way of dirtying it applied.
 */
async function reconcileLeavingAddedPath(repository: VerifyChangeInventoryRepository) {
  const run = await repository.startChangesetRun(VERIFY_VERIFICATION_TYPE.REVIEW);
  expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const { appended } = await repository.appendScope(
    run,
    sampleVerifyTestValue(
      VERIFY_TEST_GENERATOR.judgedDeletionsScopeUnit(VERIFY_VERIFICATION_TYPE.REVIEW, run.scope, [
        repository.sourcePath,
      ]),
    ),
  );
  expect(appended.exitCode, appended.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const clean = await repository.reconcile(run);
  await repository.dirtyWorkingTree(sampleGeneratedValue(RECONCILIATION_TEST_GENERATOR.everyWorkingTreeDirtying()));
  const before = await repository.observe(run);
  const dirtied = await repository.reconcile(run);
  const after = await repository.observe(run);
  return { unjudgedPath: repository.targetPath, clean, dirtied, before, after };
}

describe("Scenario: scope reconciliation at the real boundary", () => {
  it("reports the one path no evidence judges and changes no journal, working tree, index, or ref, in memory and in a real repository", async () => {
    const inMemory = await withInMemoryVerifyChangeInventoryRepository(
      VERIFY_CHANGE_OPERATION.RENAME,
      reconcileLeavingAddedPath,
    );
    const real = await withVerifyChangeInventoryRepository(VERIFY_CHANGE_OPERATION.RENAME, reconcileLeavingAddedPath);

    for (const observed of [inMemory, real]) {
      expect(observed.clean.exitCode, observed.clean.output).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(JSON.parse(observed.clean.output)).toMatchObject({
        [VERIFY_RECONCILIATION_RESULT_FIELD.RECONCILED]: false,
        [VERIFY_RECONCILIATION_RESULT_FIELD.UNACCOUNTED]: [observed.unjudgedPath],
      });
      expect(observed.dirtied).toEqual(observed.clean);
      expect(observed.after).toEqual(observed.before);
    }
  });
});

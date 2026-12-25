import { describe, expect, it } from "vitest";

import { VERIFY_CLI_ERROR, VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_RECONCILIATION_RESULT_FIELD } from "@/domains/verify/reconciliation";
import { VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { RECONCILIATION_TEST_GENERATOR } from "@testing/generators/verify/reconciliation";
import {
  sampleVerifyTestValue,
  VERIFY_CHANGE_OPERATION,
  VERIFY_CHANGESET_EVIDENCE_TYPES,
  VERIFY_TEST_GENERATOR,
} from "@testing/generators/verify/verify";
import { withInMemoryVerifyChangeInventoryRepository } from "@testing/harnesses/verify/in-memory-run-repositories";

describe("verify scope reconciliation read-only", () => {
  it.each(VERIFY_CHANGESET_EVIDENCE_TYPES)(
    "appends no journal event and changes no ref or working tree while reconciling a %s run to a reconciled result",
    async (verificationType) => {
      await withInMemoryVerifyChangeInventoryRepository(VERIFY_CHANGE_OPERATION.DELETE, async (repository) => {
        const run = await repository.startChangesetRun(verificationType);
        expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        const payload = sampleVerifyTestValue(
          VERIFY_TEST_GENERATOR.judgedDeletionsScopeUnit(verificationType, run.scope, [repository.sourcePath]),
        );
        const appended = await repository.appendScope(run, payload);
        expect(appended.appended.exitCode, appended.appended.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        await repository.dirtyWorkingTree(sampleGeneratedValue(RECONCILIATION_TEST_GENERATOR.workingTreeDirtying()));
        const before = await repository.observe(run);

        const reconciled = await repository.reconcile(run);

        expect(reconciled.exitCode, reconciled.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(await repository.observe(run)).toEqual(before);
      });
    },
  );

  it.each(Object.values(VERIFY_VERIFICATION_TYPE))(
    "appends no journal event and changes no ref or working tree while reconciling a %s run to an unreconciled result",
    async (verificationType) => {
      await withInMemoryVerifyChangeInventoryRepository(VERIFY_CHANGE_OPERATION.DELETE, async (repository) => {
        const run = await repository.startChangesetRun(verificationType);
        expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        await repository.dirtyWorkingTree(sampleGeneratedValue(RECONCILIATION_TEST_GENERATOR.workingTreeDirtying()));
        const before = await repository.observe(run);

        const reconciled = await repository.reconcile(run);

        expect(reconciled.exitCode, reconciled.output).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
        expect(JSON.parse(reconciled.output)[VERIFY_RECONCILIATION_RESULT_FIELD.RECONCILED]).toBe(false);
        expect(await repository.observe(run)).toEqual(before);
      });
    },
  );

  it.each(Object.values(VERIFY_VERIFICATION_TYPE))(
    "appends no journal event and changes no ref or working tree while rejecting a %s run whose selector no longer resolves",
    async (verificationType) => {
      await withInMemoryVerifyChangeInventoryRepository(VERIFY_CHANGE_OPERATION.DELETE, async (repository) => {
        const run = await repository.startChangesetRun(verificationType);
        expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        await repository.removeHeadBranch();
        await repository.dirtyWorkingTree(sampleGeneratedValue(RECONCILIATION_TEST_GENERATOR.workingTreeDirtying()));
        const before = await repository.observe(run);

        const reconciled = await repository.reconcile(run);

        expect(reconciled.exitCode, reconciled.output).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
        expect(reconciled.output).toContain(VERIFY_CLI_ERROR.RECONCILE_REJECTED);
        expect(await repository.observe(run)).toEqual(before);
      });
    },
  );
});

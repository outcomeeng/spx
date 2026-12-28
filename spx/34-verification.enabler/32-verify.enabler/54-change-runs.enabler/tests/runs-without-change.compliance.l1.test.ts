import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_SCOPE_TYPE, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import {
  jsonNodes,
  parseRunsWithoutChangeReport,
  type StartedChangeRun,
  withInMemoryChangeRunsRepository,
} from "@testing/harnesses/verify/change-runs";

describe("Runs without a Change listing compliance", () => {
  it("only-runs-without-change: lists every type's runs that name no Change from every branch scope, grouped by type, and none that names one", async () => {
    const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
    await withInMemoryChangeRunsRepository(scenario, async (repository) => {
      const verificationTypes = Object.values(VERIFY_VERIFICATION_TYPE);
      const without: StartedChangeRun[] = [];
      const startOfEveryType = async (cwd?: string) => {
        for (const verificationType of verificationTypes) {
          const request = {
            verificationType,
            scopeType: VERIFY_SCOPE_TYPE.FILE,
            ...(cwd === undefined ? {} : { cwd }),
          };
          without.push(await repository.startRun(request));
          await repository.startRun({ ...request, change: scenario.change });
        }
      };
      await repository.checkoutNewBranch(scenario.firstBranch);
      await startOfEveryType();
      await repository.detachHead();
      await repository.renameBranch(scenario.firstBranch, scenario.renamedBranch);
      await startOfEveryType();
      const worktreeDir = await repository.addWorktree(scenario.worktreeDirectory, scenario.worktreeBranch);
      await startOfEveryType(worktreeDir);
      expect(new Set(without.map((run) => run.branchSlug)).size).toBe(3);

      for (const cwd of [repository.productDir, worktreeDir]) {
        const listed = await repository.listRunsWithoutChange(without.length, cwd);

        expect(listed.exitCode, listed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        const { runs, total } = parseRunsWithoutChangeReport(listed.output);
        expect(total).toBe(without.length);
        expect(Object.keys(runs)).toEqual(verificationTypes);
        for (const verificationType of verificationTypes) {
          const expected = without.filter((run) => run.verificationType === verificationType);
          expect(runs[verificationType]).toHaveLength(expected.length);
          expect(new Set(runs[verificationType].map((run) => run.runToken))).toEqual(
            new Set(expected.map((run) => run.runToken)),
          );
        }
      }
    });
  });

  it("no-finding-payloads: never carries a finding payload of a run that names no Change", async () => {
    const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
    const { defects, filedOrStale } = sampleVerifyTestValue(
      VERIFY_TEST_GENERATOR.mixedDispositionReviewFindingBatches(),
    );
    const findings = [...defects, ...filedOrStale];
    await withInMemoryChangeRunsRepository(scenario, async (repository) => {
      await repository.checkoutNewBranch(scenario.firstBranch);
      const run = await repository.startRun({
        verificationType: VERIFY_VERIFICATION_TYPE.REVIEW,
        scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
      });
      await repository.appendFindings(run, findings);

      const listed = await repository.listRunsWithoutChange();

      expect(listed.exitCode, listed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(
        parseRunsWithoutChangeReport(listed.output).runs[VERIFY_VERIFICATION_TYPE.REVIEW].map((listedRun) =>
          listedRun.findingCount
        ),
      ).toEqual([findings.length]);
      const nodes = jsonNodes(JSON.parse(listed.output));
      for (const entry of findings) {
        expect(nodes).not.toContainEqual(entry.finding);
        expect(nodes).not.toContainEqual(entry.finding.finding);
      }
    });
  });

  it("newest-within-limit: lists the runs started last over all types, the last first in each type, and counts every run that names no Change", async () => {
    const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
    const { minutes, order, limit } = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.startOrder());
    await withInMemoryChangeRunsRepository(scenario, async (repository) => {
      const branches = [scenario.firstBranch, scenario.secondBranch];
      const types = [VERIFY_VERIFICATION_TYPE.AUDIT, VERIFY_VERIFICATION_TYPE.REVIEW];
      const started: { readonly run: StartedChangeRun; readonly at: number }[] = [];
      for (const [half, branch] of branches.entries()) {
        await repository.checkoutNewBranch(branch);
        for (const position of order.filter((candidate) => candidate % branches.length === half)) {
          const startedAt = minutes[position];
          started.push({
            run: await repository.startRun({
              verificationType: types[Math.floor(position / types.length) % types.length],
              scopeType: VERIFY_SCOPE_TYPE.FILE,
              startedAt,
            }),
            at: startedAt.getTime(),
          });
        }
      }
      await repository.startRun({
        verificationType: VERIFY_VERIFICATION_TYPE.AUDIT,
        scopeType: VERIFY_SCOPE_TYPE.FILE,
        change: scenario.change,
      });

      const listed = await repository.listRunsWithoutChange(limit);

      expect(listed.exitCode, listed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const { runs, total } = parseRunsWithoutChangeReport(listed.output);
      expect(total).toBe(started.length);
      const newest = [...started].sort((left, right) => right.at - left.at).slice(0, limit);
      expect(Object.values(runs).flat()).toHaveLength(limit);
      for (const verificationType of types) {
        expect(runs[verificationType].map((run) => run.runToken)).toEqual(
          newest.filter(({ run }) => run.verificationType === verificationType).map(({ run }) => run.runToken),
        );
      }
    });
  });
});

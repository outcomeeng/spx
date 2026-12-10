import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE, VERIFY_WRITE_DIRECTORY_ROLE, type VerifyPathsReport } from "@/commands/verify/cli";
import { VERIFY_SCOPE_TYPE, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import { compareAsciiStrings, STATE_STORE_SCOPE_PATH } from "@/lib/state-store";
import { withInMemoryVerifyHeadCommitRepository } from "@testing/harnesses/verify/in-memory-run-repositories";
import { withVerifyHeadCommitRepository } from "@testing/harnesses/verify/real-run-repositories";
import type { VerifyHeadCommitRepository } from "@testing/harnesses/verify/run-repositories";

/**
 * Link the checkout's state store to another location and report the write paths of a run; returns each
 * reported directory below the branch directory of that location, and the checkout before and after.
 */
async function reportThroughLinkedStore(repository: VerifyHeadCommitRepository) {
  const store = await repository.linkStateStore();
  const before = await repository.snapshotState();
  const reported = await repository.reportWritePaths(VERIFY_SCOPE_TYPE.FILE, VERIFY_VERIFICATION_TYPE.REVIEW);
  const after = await repository.snapshotState();
  expect(reported.exitCode, reported.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const report = JSON.parse(reported.output) as VerifyPathsReport;
  const branchDirectory = join(store, STATE_STORE_SCOPE_PATH.BRANCH_SCOPE, report.branchSlug);
  return {
    before,
    after,
    directories: report.writeDirectories.map(({ role, path, exists }) => ({
      role,
      exists,
      belowBranchDirectory: relative(branchDirectory, path),
      path,
      branchDirectory,
    })),
  };
}

describe("Scenario: write-path report at the real boundary", () => {
  it("reports the resolved path of every directory below a linked state store and creates none, in memory and on the real file system", async () => {
    const inMemory = await withInMemoryVerifyHeadCommitRepository(reportThroughLinkedStore);
    const real = await withVerifyHeadCommitRepository(reportThroughLinkedStore);

    for (const observed of [inMemory, real]) {
      expect(observed.directories.map(({ role }) => role).sort(compareAsciiStrings)).toEqual(
        Object.values(VERIFY_WRITE_DIRECTORY_ROLE).sort(compareAsciiStrings),
      );
      for (const { branchDirectory, exists, path } of observed.directories) {
        expect(path.startsWith(branchDirectory)).toBe(true);
        expect(exists).toBe(false);
      }
      expect(observed.after).toEqual(observed.before);
    }
    expect(real.directories.map(({ role, belowBranchDirectory }) => ({ role, belowBranchDirectory }))).toEqual(
      inMemory.directories.map(({ role, belowBranchDirectory }) => ({ role, belowBranchDirectory })),
    );
  });
});

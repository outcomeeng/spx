import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFY_RUN_CONTEXT_EVENT_FIELD, VERIFY_SCOPE_TYPE } from "@/domains/verify/verify";
import { GIT_SUCCESS_EXIT_CODE } from "@/lib/git/tracked-paths";
import {
  withInMemoryVerifyCommitlessDirectory,
  withInMemoryVerifyHeadCommitRepository,
} from "@testing/harnesses/verify/in-memory-run-repositories";
import { VERIFY_COMMITLESS_DIRECTORY } from "@testing/harnesses/verify/run-repositories";

// Inside a Git repository, the repository's checkout is detached at the base commit while its
// changeset ranges end at a branch naming the head commit. A changeset run judges the commit its range
// head names; every other scope judges the checkout's HEAD when `start` runs. Outside any Git
// repository, and in a repository whose HEAD is unborn because it holds no commit, there is no commit
// to judge, so a run starts and records no head commit.
describe("verify start head commit", () => {
  it.each(Object.values(VERIFY_SCOPE_TYPE))(
    "records on the run-context event the commit the %s scope judges",
    async (scopeType) => {
      await withInMemoryVerifyHeadCommitRepository(async (repository) => {
        await repository.startRun(scopeType).then((run) => {
          expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
          expect(run.runContextData).toHaveLength(1);
          expect(run.runContextData[0]?.[VERIFY_RUN_CONTEXT_EVENT_FIELD.HEAD_COMMIT]).toBe(
            scopeType === VERIFY_SCOPE_TYPE.CHANGESET ? repository.headCommit : repository.baseCommit,
          );
        });
      });
    },
  );

  it.each(Object.values(VERIFY_COMMITLESS_DIRECTORY))(
    "starts a file-scope run %s and records no head commit on its run-context event",
    async (kind) => {
      await withInMemoryVerifyCommitlessDirectory(kind, async (directory) => {
        expect(directory.gitExitCode).not.toBe(GIT_SUCCESS_EXIT_CODE);
        await directory.startFileRun().then((run) => {
          expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
          expect(run.runContextData).toHaveLength(1);
          expect(run.runContextData[0]).not.toHaveProperty(VERIFY_RUN_CONTEXT_EVENT_FIELD.HEAD_COMMIT);
        });
      });
    },
  );
});

import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { WORKTREE_STATUS_FORMAT } from "@/commands/worktree/index";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { OCCUPANCY_CLAIM, OCCUPANCY_STATUS } from "@/domains/worktree/occupancy-store";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { WORKTREE_CLI } from "@/interfaces/cli/worktree";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import {
  createWorktreeLayoutEnv,
  type DisposableWorktreeLayoutEnv,
} from "@testing/harnesses/worktree-layout/worktree-layout";
import { runWorktreeCli } from "@testing/harnesses/worktree/boundary-harness";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("worktree CLI real boundary", () => {
  let layout: DisposableWorktreeLayoutEnv | undefined;
  let claimsRoot: string | undefined;
  let firstWorktreePath = "";
  let secondWorktreePath = "";
  let scopeCounter = 0;

  async function nextWorktreesScope(): Promise<string> {
    if (claimsRoot === undefined) throw new Error("Shared claims root not initialized");
    scopeCounter += 1;
    const scopeDir = join(claimsRoot, `scope-${scopeCounter}`);
    await mkdir(scopeDir, { recursive: true });
    return scopeDir;
  }

  beforeAll(async () => {
    const [firstName, secondName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const createdLayout = await createWorktreeLayoutEnv({
      bare: true,
      worktrees: [{ name: firstName }, { name: secondName }],
    });
    try {
      const createdClaimsRoot = await createTempDir(prefix);
      layout = createdLayout;
      claimsRoot = createdClaimsRoot;
      firstWorktreePath = createdLayout.worktree(firstName);
      secondWorktreePath = createdLayout.worktree(secondName);
    } catch (error) {
      await createdLayout.cleanup();
      throw error;
    }
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    if (claimsRoot !== undefined) await removeTempDir(claimsRoot).catch(() => {});
    if (layout !== undefined) await layout.cleanup();
  });

  it("ALWAYS: a successful claim writes nothing to stdout and exits 0", async () => {
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const worktreesDir = await nextWorktreesScope();

    const result = await runWorktreeCli(
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.CLAIM,
        WORKTREE_CLI.SESSION_ID_FLAG,
        sessionId,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        worktreesDir,
      ],
      { [CONTROLLING_PID_ENV]: String(process.pid) },
      firstWorktreePath,
    );

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toHaveLength(0);
    const files = await readdir(worktreesDir);
    expect(files.some((file) => file.endsWith(OCCUPANCY_CLAIM.FILE_EXTENSION))).toBe(true);
  });

  it("ALWAYS: status [worktree...] --format json reports running and free occupancy across timezones and exits 0", async () => {
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const [claimTimeZone, statusTimeZone] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctTimeZones());
    const worktreesDir = await nextWorktreesScope();

    const claim = await runWorktreeCli(
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.CLAIM,
        WORKTREE_CLI.SESSION_ID_FLAG,
        sessionId,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        worktreesDir,
      ],
      { [CONTROLLING_PID_ENV]: String(process.pid), TZ: claimTimeZone },
      firstWorktreePath,
    );
    expect(claim.exitCode).toBe(0);

    const status = await runWorktreeCli(
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        firstWorktreePath,
        secondWorktreePath,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        worktreesDir,
      ],
      { [CONTROLLING_PID_ENV]: String(process.pid), TZ: statusTimeZone },
      firstWorktreePath,
    );

    expect(status.exitCode).toBe(0);
    expect(JSON.parse(status.stdout)).toEqual([
      {
        status: OCCUPANCY_STATUS.RUNNING,
        worktree: worktreeClaimName(firstWorktreePath),
        pid: process.pid,
        session: sessionId,
        host: expect.any(String),
      },
      {
        status: OCCUPANCY_STATUS.FREE,
        worktree: worktreeClaimName(secondWorktreePath),
      },
    ]);
  });
});

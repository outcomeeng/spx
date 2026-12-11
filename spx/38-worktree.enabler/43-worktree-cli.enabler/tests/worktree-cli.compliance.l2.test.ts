import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { WORKTREE_STATUS_FORMAT } from "@/commands/worktree/index";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { OCCUPANCY_CLAIM, OCCUPANCY_ERROR, OCCUPANCY_STATUS, readClaim } from "@/domains/worktree/occupancy-store";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { WORKTREE_CLI } from "@/interfaces/cli/worktree";
import {
  GIT_WORKTREE_LIST_PORCELAIN_ARGS,
  GIT_WORKTREE_PORCELAIN_BARE_LINE,
  GIT_WORKTREE_PORCELAIN_PRUNABLE_LINE,
  GIT_WORKTREE_PORCELAIN_PRUNABLE_PREFIX,
  GIT_WORKTREE_PORCELAIN_ROOT_PREFIX,
} from "@/lib/git/root";
import { defaultOccupancyFileSystem } from "@/lib/worktree-occupancy-file-system";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { readGit } from "@testing/harnesses/git-test-constants";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import {
  createWorktreeLayoutEnv,
  type DisposableWorktreeLayoutEnv,
} from "@testing/harnesses/worktree-layout/worktree-layout";
import { runWorktreeCli } from "@testing/harnesses/worktree/boundary-harness";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

type JsonStatusEntry = {
  readonly status: string;
  readonly worktree: string;
};

function trimTrailingPathSeparators(value: string): string {
  return value.replace(/[\\/]+$/u, "");
}

function normalizeGitWorktreeRoot(value: string): string {
  return trimTrailingPathSeparators(value.trim());
}

async function expectedFreeStatusEntriesFromGitWorktreeList(cwd: string): Promise<readonly JsonStatusEntry[]> {
  const output = await readGit(cwd, GIT_WORKTREE_LIST_PORCELAIN_ARGS);
  const entries: JsonStatusEntry[] = [];
  const seenRoots = new Set<string>();
  for (const record of output.split("\n\n")) {
    const lines = record.split("\n");
    if (
      lines.includes(GIT_WORKTREE_PORCELAIN_BARE_LINE)
      || lines.some((line) =>
        line === GIT_WORKTREE_PORCELAIN_PRUNABLE_LINE
        || line.startsWith(GIT_WORKTREE_PORCELAIN_PRUNABLE_PREFIX)
      )
    ) {
      continue;
    }
    const worktreeLine = lines.find((line) => line.startsWith(GIT_WORKTREE_PORCELAIN_ROOT_PREFIX));
    if (worktreeLine === undefined) continue;
    const worktreeRoot = normalizeGitWorktreeRoot(worktreeLine.slice(GIT_WORKTREE_PORCELAIN_ROOT_PREFIX.length));
    if (worktreeRoot.length === 0 || seenRoots.has(worktreeRoot)) continue;
    seenRoots.add(worktreeRoot);
    entries.push({ status: OCCUPANCY_STATUS.FREE, worktree: worktreeClaimName(worktreeRoot) });
  }
  return entries;
}

describe("worktree CLI real boundary", () => {
  let layout: DisposableWorktreeLayoutEnv | undefined;
  let claimsRoot: string | undefined;
  let firstWorktreePath = "";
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

  it("ALWAYS: claim exits non-zero and preserves the live holder when the worktree is already claimed", async () => {
    const [firstSessionId, secondSessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
    const worktreesDir = await nextWorktreesScope();

    const first = await runWorktreeCli(
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.CLAIM,
        WORKTREE_CLI.SESSION_ID_FLAG,
        firstSessionId,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        worktreesDir,
      ],
      { [CONTROLLING_PID_ENV]: String(process.pid) },
      firstWorktreePath,
    );
    expect(first.exitCode).toBe(0);

    const second = await runWorktreeCli(
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.CLAIM,
        WORKTREE_CLI.SESSION_ID_FLAG,
        secondSessionId,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        worktreesDir,
      ],
      { [CONTROLLING_PID_ENV]: String(process.pid) },
      firstWorktreePath,
    );

    expect(second.exitCode).not.toBe(0);
    expect(second.stdout).toHaveLength(0);
    expect(second.stderr).toContain(OCCUPANCY_ERROR.CLAIM_HELD);
    const claim = await readClaim(worktreesDir, worktreeClaimName(firstWorktreePath), {
      fs: defaultOccupancyFileSystem,
    });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);
    expect(claim.value?.sessionId).toBe(firstSessionId);
  });

  it("ALWAYS: status --format json and status --all --format json write parseable records matching git worktrees and exit 0", async () => {
    const worktreesDir = await nextWorktreesScope();

    const single = await runWorktreeCli(
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        ".",
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        worktreesDir,
      ],
      {},
      firstWorktreePath,
    );
    expect(single.exitCode).toBe(0);
    const expectedFree = { status: OCCUPANCY_STATUS.FREE, worktree: worktreeClaimName(firstWorktreePath) };
    expect(JSON.parse(single.stdout)).toEqual(expectedFree);

    const all = await runWorktreeCli(
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        WORKTREE_CLI.ALL_FLAG,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        worktreesDir,
      ],
      {},
      firstWorktreePath,
    );
    expect(all.exitCode).toBe(0);
    const expected = await expectedFreeStatusEntriesFromGitWorktreeList(firstWorktreePath);
    expect(JSON.parse(all.stdout)).toEqual(expected);
  });

  it("ALWAYS: a live holder reads running when claim and status run under different timezones", async () => {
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
        ".",
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        worktreesDir,
      ],
      { [CONTROLLING_PID_ENV]: String(process.pid), TZ: statusTimeZone },
      firstWorktreePath,
    );

    expect(status.exitCode).toBe(0);
    const worktree = worktreeClaimName(firstWorktreePath);
    expect(JSON.parse(status.stdout)).toEqual({
      status: OCCUPANCY_STATUS.RUNNING,
      worktree,
      pid: process.pid,
      session: sessionId,
      host: expect.any(String),
    });
  });

  it("ALWAYS: a subcommand exits non-zero with a stderr diagnostic when its operation fails", async () => {
    const worktreesDir = await nextWorktreesScope();

    const result = await runWorktreeCli(
      [WORKTREE_CLI.COMMAND, WORKTREE_CLI.CLAIM, WORKTREE_CLI.WORKTREES_DIR_FLAG, worktreesDir],
      {},
      worktreesDir,
    );

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.length).toBeGreaterThan(0);
  });
});

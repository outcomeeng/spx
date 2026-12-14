import { join, resolve as resolvePath } from "node:path";

import { describe, expect, it } from "vitest";

import { statusCommand, WORKTREE_STATUS_RENDER } from "@/commands/worktree/index";
import { resolveWorktreesDir, WORKTREE_RESOLVE_ERROR, type WorktreePathInfo } from "@/domains/worktree/resolve";
import type { GitDependencies } from "@/lib/git/root";
import { renderTerminalText } from "@/lib/terminal-text/terminal-text";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";
import { claimPoolWorktree, createWorktreeListGitDeps, runPoolStatus } from "@testing/harnesses/worktree/cli-program";
import { createInMemoryWorktreePoolEnv } from "@testing/harnesses/worktree/harness";
import { createProcessTable } from "@testing/harnesses/worktree/process-table";

const absentPathInfo: WorktreePathInfo = {
  isExistingNonDirectory: async () => false,
};

const unusedGitDeps: GitDependencies = {
  execa: async () => ({ exitCode: 1, stdout: "", stderr: "" }),
};

async function runAmbiguousBasenameStatus(includeResolvedTarget: boolean): Promise<{
  readonly duplicateBasename: string;
  readonly status: Awaited<ReturnType<typeof statusCommand>>;
}> {
  const [firstParent, secondParent] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
  const duplicateBasename = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
  const commonDir = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.writeToken());
  const container = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const firstRoot = join(container, firstParent, duplicateBasename);
  const secondRoot = join(container, secondParent, duplicateBasename);
  const ambiguousTargetPath = join(firstRoot, duplicateBasename);
  const worktrees = includeResolvedTarget ? [duplicateBasename, firstRoot] : [duplicateBasename];

  const status = await statusCommand({
    worktrees,
    cwd: firstRoot,
    fs: createInMemoryHookFileSystem().claims,
    gitDeps: createWorktreeListGitDeps({
      worktreeRoot: firstRoot,
      unresolvedGitPath: ambiguousTargetPath,
      commonDir: join(container, commonDir),
      worktreeRoots: [firstRoot, secondRoot],
    }),
    worktreesDir: container,
    processTable: createProcessTable({
      host: includeResolvedTarget ? secondParent : firstParent,
      processes: new Map(),
    }),
    pathInfo: absentPathInfo,
  });

  return { duplicateBasename, status };
}

describe("worktree status path-form resolution", () => {
  it("resolves an explicit relative worktrees-dir override from the command cwd", async () => {
    const [cwdName, worktreesName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const container = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const cwd = join(container, cwdName);

    const resolved = await resolveWorktreesDir({
      cwd,
      gitDeps: unusedGitDeps,
      worktreesDir: worktreesName,
    });

    expect(resolved).toBe(resolvePath(cwd, worktreesName));
  });

  it("maps every path that denotes the claimed worktree to its occupancy", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const claimRandomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const [subdir, fileName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });

    const claim = await claimPoolWorktree(env, { claimRandomBytes, sessionId });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);

    const subdirPath = join(env.worktreePath, subdir);
    await env.files.writeDirectory(subdirPath);

    const filePath = join(env.worktreePath, fileName);
    await env.files.writeFile(filePath, fileName);

    const forms = [env.worktreePath, ".", "./", subdirPath, filePath];
    for (const form of forms) {
      const status = await runPoolStatus(env, { worktrees: [form] });
      expect(status.ok, `form ${form}`).toBe(true);
      if (!status.ok) throw new Error(`form ${form}: ${renderTerminalText(status.error.text)}`);
      expect(renderTerminalText(status.value), `form ${form}`).toContain(
        `${WORKTREE_STATUS_RENDER.RUNNING_FALLBACK_RUNTIME} ${WORKTREE_STATUS_RENDER.RUNNING_WORD} [${holder.pid}]`,
      );
    }
  });

  it("maps a bare pool worktree basename to the matching git-observed worktree", async () => {
    const [claimedName, callerName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const claimRandomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const env = await createInMemoryWorktreePoolEnv({
      worktreeName: claimedName,
      extraWorktreeNames: [callerName],
      holder,
    });

    const claim = await claimPoolWorktree(env, { claimRandomBytes, sessionId, cwd: env.worktree(claimedName) });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);

    const status = await runPoolStatus(env, { worktrees: [claimedName], cwd: env.worktree(callerName) });

    expect(status.ok).toBe(true);
    if (!status.ok) throw new Error(renderTerminalText(status.error.text));
    expect(renderTerminalText(status.value)).toContain(`${claimedName}:`);
    expect(renderTerminalText(status.value)).toContain(
      `${WORKTREE_STATUS_RENDER.RUNNING_FALLBACK_RUNTIME} ${WORKTREE_STATUS_RENDER.RUNNING_WORD} [${holder.pid}]`,
    );
  });

  it("refuses an ambiguous bare basename that matches multiple git-observed worktrees", async () => {
    const { duplicateBasename, status } = await runAmbiguousBasenameStatus(false);

    expect(status.ok).toBe(false);
    if (status.ok) throw new Error(`expected ambiguous basename refusal, got status "${status.value}"`);
    expect(renderTerminalText(status.error.text)).toBe(
      `${WORKTREE_RESOLVE_ERROR.AMBIGUOUS_WORKTREE_BASENAME}: ${duplicateBasename}`,
    );
  });

  it("refuses an ambiguous bare basename even when another target resolves", async () => {
    const { duplicateBasename, status } = await runAmbiguousBasenameStatus(true);

    expect(status.ok).toBe(false);
    if (status.ok) throw new Error(`expected mixed-target ambiguity refusal, got status "${status.value}"`);
    expect(renderTerminalText(status.error.text)).toBe(
      `${WORKTREE_RESOLVE_ERROR.AMBIGUOUS_WORKTREE_BASENAME}: ${duplicateBasename}`,
    );
  });
});

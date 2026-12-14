import { join, resolve as resolvePath } from "node:path";

import { describe, expect, it } from "vitest";

import { claimCommand, statusCommand, WORKTREE_STATUS_RENDER } from "@/commands/worktree/index";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { resolveWorktreesDir, WORKTREE_RESOLVE_ERROR, type WorktreePathInfo } from "@/domains/worktree/resolve";
import {
  GIT_COMMON_DIR_ARGS,
  GIT_CORE_BARE_ARGS,
  GIT_CORE_BARE_TRUE,
  GIT_REMOTE_GET_URL_ORIGIN_ARGS,
  GIT_SHOW_TOPLEVEL_ARGS,
  GIT_WORKTREE_LIST_PORCELAIN_ARGS,
  GIT_WORKTREE_PORCELAIN_ROOT_PREFIX,
  type GitDependencies,
} from "@/lib/git/root";
import { renderTerminalText } from "@/lib/terminal-text/terminal-text";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { gitArgsEqual } from "@testing/harnesses/git-test-vocabulary";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";
import { createInMemoryWorktreePoolEnv } from "@testing/harnesses/worktree/harness";
import { createProcessTable } from "@testing/harnesses/worktree/process-table";

function duplicateBasenameGitDeps(options: {
  readonly currentWorktreeRoot: string;
  readonly ambiguousTargetPath: string;
  readonly commonDir: string;
  readonly worktreeRoots: readonly string[];
}): GitDependencies {
  return {
    execa: async (_command, args, commandOptions) => {
      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) {
        return commandOptions?.cwd === options.ambiguousTargetPath
          ? { exitCode: 1, stdout: "", stderr: "" }
          : { exitCode: 0, stdout: options.currentWorktreeRoot, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_COMMON_DIR_ARGS)) {
        return { exitCode: 0, stdout: options.commonDir, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_REMOTE_GET_URL_ORIGIN_ARGS)) {
        return { exitCode: 1, stdout: "", stderr: "" };
      }
      if (gitArgsEqual(args, GIT_WORKTREE_LIST_PORCELAIN_ARGS)) {
        return {
          exitCode: 0,
          stdout: options.worktreeRoots.map((root) => `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${root}`).join("\n\n"),
          stderr: "",
        };
      }
      if (gitArgsEqual(args, GIT_CORE_BARE_ARGS)) {
        return { exitCode: 0, stdout: GIT_CORE_BARE_TRUE, stderr: "" };
      }
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
}

const absentPathInfo: WorktreePathInfo = {
  isExistingNonDirectory: async () => false,
};

const unusedGitDeps: GitDependencies = {
  execa: async () => ({ exitCode: 1, stdout: "", stderr: "" }),
};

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

    const claim = await claimCommand({
      claimRandomBytes,
      sessionId,
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      selfPid: holder.pid,
      env: { [CONTROLLING_PID_ENV]: String(holder.pid) },
    });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);

    const subdirPath = join(env.worktreePath, subdir);
    await env.files.writeDirectory(subdirPath);

    const filePath = join(env.worktreePath, fileName);
    await env.files.writeFile(filePath, fileName);

    const forms = [env.worktreePath, ".", "./", subdirPath, filePath];
    for (const form of forms) {
      const status = await statusCommand({
        worktrees: [form],
        cwd: env.worktreePath,
        fs: env.fs,
        gitDeps: env.gitDeps,
        worktreesDir: env.worktreesDir,
        processTable: env.processTable,
        pathInfo: env.pathInfo,
      });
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

    const claim = await claimCommand({
      claimRandomBytes,
      sessionId,
      cwd: env.worktree(claimedName),
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      selfPid: holder.pid,
      env: { [CONTROLLING_PID_ENV]: String(holder.pid) },
    });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);

    const status = await statusCommand({
      worktrees: [claimedName],
      cwd: env.worktree(callerName),
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      pathInfo: env.pathInfo,
    });

    expect(status.ok).toBe(true);
    if (!status.ok) throw new Error(renderTerminalText(status.error.text));
    expect(renderTerminalText(status.value)).toContain(`${claimedName}:`);
    expect(renderTerminalText(status.value)).toContain(
      `${WORKTREE_STATUS_RENDER.RUNNING_FALLBACK_RUNTIME} ${WORKTREE_STATUS_RENDER.RUNNING_WORD} [${holder.pid}]`,
    );
  });

  it("refuses an ambiguous bare basename that matches multiple git-observed worktrees", async () => {
    const [firstParent, secondParent] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const duplicateBasename = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const commonDir = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.writeToken());
    const container = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const firstRoot = join(container, firstParent, duplicateBasename);
    const secondRoot = join(container, secondParent, duplicateBasename);
    const ambiguousTargetPath = join(firstRoot, duplicateBasename);

    const status = await statusCommand({
      worktrees: [duplicateBasename],
      cwd: firstRoot,
      fs: createInMemoryHookFileSystem().claims,
      gitDeps: duplicateBasenameGitDeps({
        currentWorktreeRoot: firstRoot,
        ambiguousTargetPath,
        commonDir: join(container, commonDir),
        worktreeRoots: [firstRoot, secondRoot],
      }),
      worktreesDir: container,
      processTable: createProcessTable({ host: firstParent, processes: new Map() }),
      pathInfo: absentPathInfo,
    });

    expect(status.ok).toBe(false);
    if (status.ok) throw new Error(`expected ambiguous basename refusal, got status "${status.value}"`);
    expect(renderTerminalText(status.error.text)).toBe(
      `${WORKTREE_RESOLVE_ERROR.AMBIGUOUS_WORKTREE_BASENAME}: ${duplicateBasename}`,
    );
  });

  it("refuses an ambiguous bare basename even when another target resolves", async () => {
    const [firstParent, secondParent] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const duplicateBasename = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const commonDir = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.writeToken());
    const container = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const firstRoot = join(container, firstParent, duplicateBasename);
    const secondRoot = join(container, secondParent, duplicateBasename);
    const ambiguousTargetPath = join(firstRoot, duplicateBasename);

    const status = await statusCommand({
      worktrees: [duplicateBasename, firstRoot],
      cwd: firstRoot,
      fs: createInMemoryHookFileSystem().claims,
      gitDeps: duplicateBasenameGitDeps({
        currentWorktreeRoot: firstRoot,
        ambiguousTargetPath,
        commonDir: join(container, commonDir),
        worktreeRoots: [firstRoot, secondRoot],
      }),
      worktreesDir: container,
      processTable: createProcessTable({ host: secondParent, processes: new Map() }),
      pathInfo: absentPathInfo,
    });

    expect(status.ok).toBe(false);
    if (status.ok) throw new Error(`expected mixed-target ambiguity refusal, got status "${status.value}"`);
    expect(renderTerminalText(status.error.text)).toBe(
      `${WORKTREE_RESOLVE_ERROR.AMBIGUOUS_WORKTREE_BASENAME}: ${duplicateBasename}`,
    );
  });
});

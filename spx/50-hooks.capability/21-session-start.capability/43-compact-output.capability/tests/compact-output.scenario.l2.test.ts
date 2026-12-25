import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { HOOK_SESSION_START_ENV, HOOK_SESSION_START_SOURCE } from "@/domains/hooks/session-start";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { FOUNDATION_MANIFEST_FIELDS, METHODOLOGY_CODING_AGENT } from "@/lib/methodology";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { type HookCliWorktreeEnv } from "@testing/harnesses/hook-cli";
import { runCompactSessionStartCli, writeMethodologyOnlyConfig } from "@testing/harnesses/hooks/compact-output-cli";
import {
  shippedCompactRecoveryText,
  shippedMethodologyVersion,
  shippedTreeRelativeDir,
} from "@testing/harnesses/methodology/shipped-tree";
import { createTempDir, removeTempDir } from "@testing/harnesses/with-temp-dir";
import {
  createWorktreeLayoutEnv,
  type DisposableWorktreeLayoutEnv,
} from "@testing/harnesses/worktree-layout/worktree-layout";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("hook CLI compact stdout boundary", () => {
  let layout: DisposableWorktreeLayoutEnv | undefined;
  let worktreesDir: string | undefined;
  let env: HookCliWorktreeEnv | undefined;

  beforeAll(async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const envFileName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName());
    const createdLayout = await createWorktreeLayoutEnv({ bare: true, worktrees: [{ name: worktreeName }] });
    try {
      const createdWorktreesDir = await createTempDir(prefix);
      layout = createdLayout;
      worktreesDir = createdWorktreesDir;
      env = {
        envFile: join(createdWorktreesDir, envFileName),
        worktreePath: createdLayout.worktree(worktreeName),
        worktreesDir: createdWorktreesDir,
      };
    } catch (error) {
      await createdLayout.cleanup();
      throw error;
    }
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    if (worktreesDir !== undefined) await removeTempDir(worktreesDir).catch(() => {});
    if (layout !== undefined) await layout.cleanup();
  });

  function requireEnv(): HookCliWorktreeEnv {
    if (env === undefined) throw new Error("Shared hook CLI worktree env was not initialized");
    return env;
  }

  it("keeps process stdout empty for Codex compact source under the default agent policy", async () => {
    const sharedEnv = requireEnv();
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());

    const result = await runCompactSessionStartCli(sharedEnv, HOOK_SESSION_START_SOURCE.COMPACT, {
      env: {
        [CONTROLLING_PID_ENV]: String(process.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: sessionId,
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toHaveLength(0);
  });

  it("resolves the Claude Code compact directive against spx's shipped tree for the product's declared version", async () => {
    const sharedEnv = requireEnv();
    const version = await shippedMethodologyVersion();
    await writeMethodologyOnlyConfig(sharedEnv.worktreePath, version.text);

    const result = await runCompactSessionStartCli(sharedEnv, HOOK_SESSION_START_SOURCE.COMPACT, {
      env: {
        [CONTROLLING_PID_ENV]: String(process.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: "",
        [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: sharedEnv.envFile,
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const directive = await shippedCompactRecoveryText(version.line, METHODOLOGY_CODING_AGENT.CLAUDE);
    if (directive === undefined) {
      expect(result.stdout).toHaveLength(0);
      expect(result.stderr).toContain(FOUNDATION_MANIFEST_FIELDS.COMPACT_RECOVERY);
      expect(result.stderr).toContain(shippedTreeRelativeDir(version.line, METHODOLOGY_CODING_AGENT.CLAUDE));
    } else {
      expect(result.stdout).toBe(directive);
    }
  });
});

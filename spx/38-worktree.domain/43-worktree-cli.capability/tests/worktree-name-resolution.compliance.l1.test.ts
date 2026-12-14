import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { statusCommand } from "@/commands/worktree/index";
import { OCCUPANCY_STATUS } from "@/domains/worktree/occupancy-store";
import { renderTerminalText } from "@/lib/terminal-text/terminal-text";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { createInMemoryWorktreePoolEnv } from "@testing/harnesses/worktree/harness";

describe("worktree status non-worktree path compliance", () => {
  it("NEVER reports a path outside every worktree as an unclaimed worktree", async () => {
    const [worktreeName, absentName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });

    // A sibling path under the pool container that was never provisioned as a
    // worktree — the `spx worktree status ~/…/spx-non-existent` case.
    const nonWorktreePath = join(env.container, absentName);

    const status = await statusCommand({
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktrees: [nonWorktreePath],
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      pathInfo: env.pathInfo,
    });

    // A path that resolves to no worktree must be refused, never rendered as a
    // free worktree.
    expect(status.ok).toBe(false);
    if (status.ok) {
      throw new Error(`expected refusal, got status "${status.value}"`);
    }
    expect(renderTerminalText(status.error.text)).not.toContain(OCCUPANCY_STATUS.FREE);
  });

  it("NEVER reports an unresolved sibling of a resolved target as a free worktree", async () => {
    const [worktreeName, absentName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });

    // Shell expansion supplies both a real pool worktree and a sibling path that was
    // never provisioned, so the report is produced rather than refused and the
    // unresolved path has to be excluded from it.
    const nonWorktreePath = join(env.container, absentName);

    const status = await statusCommand({
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktrees: [env.worktreePath, nonWorktreePath],
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      pathInfo: env.pathInfo,
    });

    expect(status.ok).toBe(true);
    if (!status.ok) {
      throw new Error(`expected a report, got refusal "${renderTerminalText(status.error.text)}"`);
    }
    const report = renderTerminalText(status.value);
    expect(report).toContain(worktreeName);
    expect(report).not.toContain(absentName);
  });

  it("NEVER reports an existing non-directory path as a free worktree", async () => {
    const [worktreeName, fileName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });

    const nonWorktreeFilePath = join(env.container, fileName);
    await env.files.writeFile(nonWorktreeFilePath, fileName);

    const status = await statusCommand({
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktrees: [nonWorktreeFilePath],
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      pathInfo: env.pathInfo,
    });

    expect(status.ok).toBe(false);
    if (status.ok) {
      throw new Error(`expected refusal, got status "${status.value}"`);
    }
    expect(renderTerminalText(status.error.text)).not.toContain(OCCUPANCY_STATUS.FREE);
  });
});

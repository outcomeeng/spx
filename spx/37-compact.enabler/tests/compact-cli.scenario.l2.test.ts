import { execa } from "execa";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { COMPACT_MARKER, COMPACT_RECORD_FIELDS, COMPACT_STORE_PATH } from "@/domains/compact";
import { AGENT_SESSION_ENV } from "@/domains/session/agent-session";
import { COMPACT_CLI } from "@/interfaces/cli/compact";
import { STATE_STORE_DOMAIN, STATE_STORE_SCOPE_PATH } from "@/lib/state-store";
import { COMPACT_TEST_GENERATOR, sampleCompactTestValue } from "@testing/generators/compact/compact";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { CLI_PATH, NODE_EXECUTABLE } from "@testing/harnesses/constants";
import {
  createWorktreeLayoutEnv,
  type DisposableWorktreeLayoutEnv,
} from "@testing/harnesses/worktree-layout/worktree-layout";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

async function runSpx(
  args: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string>> = {},
): Promise<{ readonly stdout: string; readonly stderr: string; readonly exitCode: number }> {
  const result = await execa(NODE_EXECUTABLE, [CLI_PATH, ...args], { cwd, env, reject: false });
  return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode ?? 1 };
}

function emptyAgentSessionEnv(): Readonly<Record<string, string>> {
  return {
    [AGENT_SESSION_ENV.CLAUDE_SESSION_ID]: "",
    [AGENT_SESSION_ENV.CODEX_THREAD_ID]: "",
  };
}

function compactStashPath(productDir: string, sessionToken: string): string {
  return join(
    productDir,
    STATE_STORE_SCOPE_PATH.SPX_DIR,
    STATE_STORE_SCOPE_PATH.WORKTREE_SCOPE,
    sessionToken,
    STATE_STORE_DOMAIN.COMPACT,
    COMPACT_STORE_PATH.STASH_FILE,
  );
}

function escapedMarker(nodePath: string): string {
  return `${COMPACT_MARKER.CONTEXT} ${COMPACT_MARKER.TARGET_ATTRIBUTE}=${COMPACT_MARKER.ESCAPED_TARGET_QUOTE}${nodePath}${COMPACT_MARKER.ESCAPED_TARGET_QUOTE}`;
}

function transcriptJsonl(lines: readonly string[]): string {
  return lines.map((content) => JSON.stringify({ content })).join("\n");
}

describe("compact CLI real boundary", () => {
  let layout: DisposableWorktreeLayoutEnv | undefined;
  let productDir = "";

  beforeAll(async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    layout = await createWorktreeLayoutEnv({ bare: false, worktrees: [{ name: worktreeName }] });
    productDir = layout.worktree(worktreeName);
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    if (layout !== undefined) await layout.cleanup();
  });

  it("stores and retrieves the latest record through the packaged CLI", async () => {
    const [sessionToken] = sampleCompactTestValue(COMPACT_TEST_GENERATOR.distinctSessionTokens());
    const [firstNode, latestNode] = sampleCompactTestValue(COMPACT_TEST_GENERATOR.distinctNodePaths());
    const transcriptFileName = sampleCompactTestValue(COMPACT_TEST_GENERATOR.transcriptFileName());
    const transcriptPath = join(productDir, transcriptFileName);

    await writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(firstNode)]));
    const firstStored = await runSpx(
      [
        COMPACT_CLI.commandName,
        COMPACT_CLI.storeCommandName,
        COMPACT_CLI.sessionIdFlag,
        sessionToken,
        COMPACT_CLI.transcriptFlag,
        transcriptPath,
      ],
      productDir,
      emptyAgentSessionEnv(),
    );
    expect(firstStored.exitCode).toBe(0);
    expect(firstStored.stdout).toHaveLength(0);
    expect(firstStored.stderr).toHaveLength(0);

    await writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(latestNode)]));
    const latestStored = await runSpx(
      [
        COMPACT_CLI.commandName,
        COMPACT_CLI.storeCommandName,
        COMPACT_CLI.sessionIdFlag,
        sessionToken,
        COMPACT_CLI.transcriptFlag,
        transcriptPath,
      ],
      productDir,
      emptyAgentSessionEnv(),
    );
    expect(latestStored.exitCode).toBe(0);
    expect(latestStored.stdout).toHaveLength(0);
    expect(latestStored.stderr).toHaveLength(0);

    const retrieved = await runSpx(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName, COMPACT_CLI.sessionIdFlag, sessionToken],
      productDir,
      emptyAgentSessionEnv(),
    );
    expect(retrieved.exitCode).toBe(0);
    expect(retrieved.stderr).toHaveLength(0);
    expect(JSON.parse(retrieved.stdout)).toEqual({
      [COMPACT_RECORD_FIELDS.ACTIVE_NODE]: latestNode,
      [COMPACT_RECORD_FIELDS.HAS_FOUNDATION]: true,
    });
    const stash = await readFile(compactStashPath(productDir, sessionToken));
    expect(stash.toString().trim().split(/\r?\n/u)).toHaveLength(2);
  });

  it("returns no output and exits non-zero when no compact record exists", async () => {
    const [, absentSessionToken] = sampleCompactTestValue(COMPACT_TEST_GENERATOR.distinctSessionTokens());

    const retrieved = await runSpx(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName, COMPACT_CLI.sessionIdFlag, absentSessionToken],
      productDir,
      emptyAgentSessionEnv(),
    );

    expect(retrieved.exitCode).toBe(1);
    expect(retrieved.stdout).toHaveLength(0);
    expect(retrieved.stderr).toHaveLength(0);
  });
});

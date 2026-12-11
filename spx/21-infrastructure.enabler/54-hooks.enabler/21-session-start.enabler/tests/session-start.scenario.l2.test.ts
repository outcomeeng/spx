import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  HOOK_ENV_FILE,
  HOOK_SESSION_START_ENV,
  PI_SESSION_START_REJECTION_REGISTRY,
} from "@/domains/hooks/session-start";
import { OCCUPANCY_STATUS } from "@/domains/worktree/occupancy-store";
import { HOOK_ERROR } from "@/interfaces/hooks/registry";
import {
  createSharedSessionStartCliWorkspace,
  observeLinkedPiTranscriptCliRejection,
  observePiSessionStartCliClaim,
  observeSessionStartCliAcceptance,
  observeSessionStartCliClaim,
  type SharedSessionStartCliWorkspace,
} from "@testing/harnesses/hooks/session-start";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

let workspace: SharedSessionStartCliWorkspace | undefined;

beforeAll(async () => {
  workspace = await createSharedSessionStartCliWorkspace();
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  if (workspace !== undefined) {
    await workspace.dispose();
  }
});

function requireWorkspace(): SharedSessionStartCliWorkspace {
  if (workspace === undefined) throw new Error("Shared session-start workspace was not initialized");
  return workspace;
}

describe("hook CLI session-start boundary", () => {
  it("writes the worktree claim and exports SPX_WORKTREE_CLAIM_PATH", async () => {
    const evidence = await observeSessionStartCliClaim(requireWorkspace());

    expect(evidence.result.exitCode, evidence.result.stderr).toBe(0);
    expect(evidence.result.stdout).toHaveLength(0);
    expect(evidence.claim?.sessionId).toBe(evidence.sessionId);
    expect(evidence.claim?.pid).toBe(evidence.pid);
    expect(evidence.claim?.host).toBe(evidence.host);
    expect(evidence.claim?.startedAt).toBe(evidence.startedAt);
    expect(evidence.envContent.startsWith(evidence.originalEnvLine)).toBe(true);
    expect(evidence.envContent).toContain(
      `${HOOK_ENV_FILE.EXPORT_PREFIX}${HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID}=${evidence.sessionId}`,
    );
    expect(evidence.envContent).toContain(
      `${HOOK_ENV_FILE.EXPORT_PREFIX}${HOOK_SESSION_START_ENV.CLAUDE_PROJECT_DIR}=`,
    );
    expect(evidence.envContent).toContain(evidence.productDir);
    expect(evidence.envContent).toContain(
      `${HOOK_ENV_FILE.EXPORT_PREFIX}${HOOK_SESSION_START_ENV.PROJECT_DIR}=`,
    );
    expect(evidence.envContent).toContain(
      `${HOOK_ENV_FILE.EXPORT_PREFIX}${HOOK_SESSION_START_ENV.SPX_WORKTREE_CLAIM_PATH}=`,
    );
    expect(evidence.envContent).toContain(evidence.claimPath);
  });

  it("claims the linked worktree under the Pi native session identity", async () => {
    const evidence = await observePiSessionStartCliClaim(requireWorkspace());

    expect(evidence.hookResult.exitCode, evidence.hookResult.stderr).toBe(0);
    expect(evidence.hookResult.stdout).toHaveLength(0);
    expect(evidence.statusResult.exitCode, evidence.statusResult.stderr).toBe(0);
    expect(JSON.parse(evidence.statusResult.stdout)).toEqual(
      expect.objectContaining({
        status: OCCUPANCY_STATUS.RUNNING,
        session: evidence.sessionId,
      }),
    );
    expect(JSON.parse(evidence.statusResult.stdout)).not.toEqual(
      expect.objectContaining({ session: evidence.decoySessionId }),
    );
  });

  it("linked-pi-transcript: rejects a symbolic link inside the Pi session store pointing outside it", async () => {
    const evidence = await observeLinkedPiTranscriptCliRejection(requireWorkspace());

    expect(evidence.hookResult.exitCode, evidence.hookResult.stderr).toBe(0);
    expect(evidence.hookResult.stdout).toHaveLength(0);
    expect(evidence.hookResult.stderr).toContain(PI_SESSION_START_REJECTION_REGISTRY.pathUntrusted.diagnostic);
    expect(evidence.envContent).not.toContain(
      `${HOOK_ENV_FILE.EXPORT_PREFIX}${HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID}=`,
    );
    expect(evidence.statusResult.exitCode, evidence.statusResult.stderr).toBe(0);
    expect(JSON.parse(evidence.statusResult.stdout)).toEqual(
      expect.objectContaining({ status: OCCUPANCY_STATUS.FREE }),
    );
  });

  it("ALWAYS: hook run accepts session-start as the first required event operand", async () => {
    const evidence = await observeSessionStartCliAcceptance(requireWorkspace());

    expect(evidence.acceptedResult.exitCode, evidence.acceptedResult.stderr).toBe(0);
    expect(evidence.rejectedResult.exitCode).not.toBe(0);
    expect(evidence.rejectedResult.stderr).toContain(HOOK_ERROR.UNKNOWN_EVENT);
  });
});

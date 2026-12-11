import { isAbsolute } from "node:path";

import { describe, expect, it } from "vitest";

import { HOOK_ENV_FILE, HOOK_SESSION_START_ENV } from "@/domains/hooks/session-start";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import {
  observeInMemoryWorktreeClaim,
  observeRealWorktreeClaim,
} from "@testing/harnesses/hooks/worktree-claim-boundary";

describe("hook session-start worktree claim over a real worktree", () => {
  it("holds one claim and exports its absolute path, as the in-memory claim store does", async () => {
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const inMemory = await observeInMemoryWorktreeClaim(sessionId);
    const real = await observeRealWorktreeClaim(sessionId);

    for (const observation of [inMemory, real]) {
      expect(observation.claim).toEqual({ sessionId, ...observation.holder });
      expect(observation.claimPaths).toHaveLength(1);
      for (const claimPath of observation.claimPaths) {
        expect(isAbsolute(claimPath)).toBe(true);
        expect(observation.envContent).toContain(
          `${HOOK_ENV_FILE.EXPORT_PREFIX}${HOOK_SESSION_START_ENV.SPX_WORKTREE_CLAIM_PATH}='${claimPath}'`,
        );
      }
    }
  });
});

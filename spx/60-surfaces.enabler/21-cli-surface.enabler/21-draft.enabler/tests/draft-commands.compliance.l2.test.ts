import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DRAFT_COMMAND } from "@/commands/draft/contract";
import { arbitraryDraftKind, retiredChangeInvocations } from "@testing/generators/change-drafts";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { type ChangeDraftCliEnv, withChangeDraftEnv } from "@testing/harnesses/change-drafts-cli";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("packaged draft commands", () => {
  const { name, operations, kindOption } = DRAFT_COMMAND;
  let env: ChangeDraftCliEnv;
  let releaseEnv: (() => void) | undefined;
  let envDone: Promise<void> | undefined;

  beforeAll(async () => {
    await new Promise<void>((resolveReady, rejectReady) => {
      envDone = withChangeDraftEnv(async (created) => {
        env = created;
        resolveReady();
        await new Promise<void>((resolveRelease) => {
          releaseEnv = resolveRelease;
        });
      }).catch(rejectReady);
    });
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    releaseEnv?.();
    await envDone;
  });

  it("no-standard-input: create, list, and delete finish while standard input stays open", async () => {
    const kind = sampleGeneratedValue(arbitraryDraftKind());
    const created = await env.runPackagedCliWithOpenStdin([name, operations.create, kindOption, kind]);
    expect(created.timedOut).toBe(false);
    expect(created.status, created.stderr).toBe(0);
    const draftId = JSON.parse(created.stdout).draftId as string;
    const listed = await env.runPackagedCliWithOpenStdin([name, operations.list]);
    expect(listed.timedOut).toBe(false);
    expect(listed.status, listed.stderr).toBe(0);
    const deleted = await env.runPackagedCliWithOpenStdin([name, operations.delete, kindOption, kind, draftId]);
    expect(deleted.timedOut).toBe(false);
    expect(deleted.status, deleted.stderr).toBe(0);
  });

  it("change-group-retired: spx change and spx change draft fail as unknown commands", () => {
    for (const args of retiredChangeInvocations()) {
      const result = env.runPackagedCli(args);
      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/unknown command/u);
    }
  });
});

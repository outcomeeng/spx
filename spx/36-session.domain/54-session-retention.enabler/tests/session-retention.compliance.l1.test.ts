import { beforeEach, describe, expect, it } from "vitest";

import { archiveCommand } from "@/commands/session/archive";
import { SESSION_STATUSES } from "@/domains/session/types";
import { sampleSessionContent, sampleSessionId } from "@testing/generators/session/session";
import { createInMemorySessionHarness, type InMemorySessionHarness } from "@testing/harnesses/session/harness";

const [TODO, , ARCHIVE] = SESSION_STATUSES;

describe("session retention compliance", () => {
  let harness: InMemorySessionHarness;

  beforeEach(async () => {
    harness = await createInMemorySessionHarness();
  });

  it("ALWAYS: archive moves a session to archive/ regardless of its frontmatter shape", async () => {
    const sessionId = sampleSessionId();
    await harness.writeRawSession(TODO, sessionId, sampleSessionContent());

    await archiveCommand({ sessionIds: [sessionId], sessionsDir: harness.sessionsDir, fs: harness.fs });

    expect(await harness.isInStatus(ARCHIVE, sessionId)).toBe(true);
    expect(await harness.isInStatus(TODO, sessionId)).toBe(false);
  });

  it("NEVER: archive rejects a session for a missing or empty frontmatter field", async () => {
    const sessionId = sampleSessionId();
    await harness.writeSession(TODO, sessionId, { goal: "", next_step: "" });

    await archiveCommand({ sessionIds: [sessionId], sessionsDir: harness.sessionsDir, fs: harness.fs });

    expect(await harness.isInStatus(ARCHIVE, sessionId)).toBe(true);
    expect(await harness.isInStatus(TODO, sessionId)).toBe(false);
  });
});

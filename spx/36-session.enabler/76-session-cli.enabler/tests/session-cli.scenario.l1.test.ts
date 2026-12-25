import { archiveCommand, SESSION_ARCHIVE_OUTPUT } from "@/commands/session/archive";
import { deleteCommand, SESSION_DELETE_OUTPUT } from "@/commands/session/delete";
import { pickupCommand } from "@/commands/session/pickup";
import { releaseCommand, SESSION_RELEASE_OUTPUT } from "@/commands/session/release";
import { showCommand } from "@/commands/session/show";
import { BatchError } from "@/domains/session/batch";
import { SESSION_SHOW_LABEL } from "@/domains/session/show";
import {
  formatSessionOutputMarker,
  SESSION_OUTPUT_MARKER,
  SESSION_PRIORITY,
  SESSION_STATUSES,
} from "@/domains/session/types";
import { sampleDistinctSessionIds, sampleSessionContent, sampleSessionId } from "@testing/generators/session/session";
import {
  ABSENT_SESSION_ID,
  createInMemorySessionHarness,
  type InMemorySessionHarness,
} from "@testing/harnesses/session/harness";
import { beforeEach, describe, expect, it } from "vitest";
const [TODO, DOING, ARCHIVE] = SESSION_STATUSES;
// Each batch test takes a fresh harness; the lifecycle is file-scoped so no describe repeats it.
let harness: InMemorySessionHarness;
beforeEach(async () => {
  harness = await createInMemorySessionHarness();
});
describe("batch archive", () => {
  it("S1: GIVEN 3 sessions in todo WHEN archive with 3 IDs THEN all 3 move to archive", async () => {
    const ids = [...sampleDistinctSessionIds(3)];
    for (const id of ids) {
      await harness.writeSession(TODO, id);
    }
    const output = await archiveCommand({ sessionIds: ids, sessionsDir: harness.sessionsDir, fs: harness.fs });
    for (const id of ids) {
      expect(await harness.isInStatus(ARCHIVE, id)).toBe(true);
      expect(await harness.isInStatus(TODO, id)).toBe(false);
    }
    expect(output).toContain(SESSION_ARCHIVE_OUTPUT.ARCHIVED);
  });
  it("S4: GIVEN 1 valid + 1 invalid ID WHEN archive THEN valid succeeds, invalid errors", async () => {
    const validId = sampleSessionId();
    await harness.writeSession(TODO, validId);
    await expect(
      archiveCommand({ sessionIds: [validId, ABSENT_SESSION_ID], sessionsDir: harness.sessionsDir, fs: harness.fs }),
    ).rejects.toThrow();
    // Valid one was still archived
    expect(await harness.isInStatus(ARCHIVE, validId)).toBe(true);
  });
  it("S5: GIVEN single ID WHEN archive THEN identical to single-ID behavior", async () => {
    const id = sampleSessionId();
    await harness.writeSession(TODO, id);
    const output = await archiveCommand({ sessionIds: [id], sessionsDir: harness.sessionsDir, fs: harness.fs });
    expect(await harness.isInStatus(ARCHIVE, id)).toBe(true);
    expect(output).toContain(SESSION_ARCHIVE_OUTPUT.ARCHIVED);
    expect(output).toContain(id);
  });
  it("GIVEN a session of any frontmatter shape WHEN archive THEN moves", async () => {
    const id = sampleSessionId();
    await harness.writeRawSession(TODO, id, sampleSessionContent());
    await archiveCommand({ sessionIds: [id], sessionsDir: harness.sessionsDir, fs: harness.fs });
    expect(await harness.isInStatus(ARCHIVE, id)).toBe(true);
    expect(await harness.isInStatus(TODO, id)).toBe(false);
  });
});
describe("batch delete", () => {
  it("S2: GIVEN 3 sessions WHEN delete with 3 IDs THEN all 3 removed", async () => {
    const ids = [...sampleDistinctSessionIds(3)];
    for (const id of ids) {
      await harness.writeSession(TODO, id);
    }
    const output = await deleteCommand({ sessionIds: ids, sessionsDir: harness.sessionsDir, fs: harness.fs });
    for (const id of ids) {
      expect(await harness.isInStatus(TODO, id)).toBe(false);
    }
    expect(output).toContain(SESSION_DELETE_OUTPUT.DELETED);
  });
  it("S4: GIVEN 1 valid + 1 invalid WHEN delete THEN valid deleted, invalid errors", async () => {
    const validId = sampleSessionId();
    await harness.writeSession(TODO, validId);
    await expect(
      deleteCommand({ sessionIds: [validId, ABSENT_SESSION_ID], sessionsDir: harness.sessionsDir, fs: harness.fs }),
    ).rejects.toThrow();
    // Valid one was still deleted
    expect(await harness.isInStatus(TODO, validId)).toBe(false);
  });
  it("GIVEN single ID WHEN delete THEN one session is deleted and reported", async () => {
    const id = sampleSessionId();
    await harness.writeSession(TODO, id);

    const output = await deleteCommand({ sessionIds: [id], sessionsDir: harness.sessionsDir, fs: harness.fs });

    expect(await harness.isInStatus(TODO, id)).toBe(false);
    expect(output).toContain(SESSION_DELETE_OUTPUT.DELETED);
    expect(output).toContain(id);
  });
});
describe("batch release", () => {
  it("S6: GIVEN 2 sessions in doing WHEN release with 2 IDs THEN both move to todo", async () => {
    const ids = [...sampleDistinctSessionIds(2)];
    for (const id of ids) {
      await harness.writeSession(DOING, id);
    }
    const output = await releaseCommand({ sessionIds: ids, sessionsDir: harness.sessionsDir, fs: harness.fs });
    for (const id of ids) {
      expect(await harness.isInStatus(TODO, id)).toBe(true);
      expect(await harness.isInStatus(DOING, id)).toBe(false);
    }
    expect(output).toContain(SESSION_RELEASE_OUTPUT.RELEASED);
  });
  it("S7: GIVEN 1 valid in doing + 1 invalid ID WHEN release THEN valid released, invalid errors", async () => {
    const validId = sampleSessionId();
    await harness.writeSession(DOING, validId);
    await expect(
      releaseCommand({ sessionIds: [validId, ABSENT_SESSION_ID], sessionsDir: harness.sessionsDir, fs: harness.fs }),
    ).rejects.toThrow();
    expect(await harness.isInStatus(TODO, validId)).toBe(true);
    expect(await harness.isInStatus(DOING, validId)).toBe(false);
  });
  it("GIVEN single ID WHEN release THEN one session is released and reported", async () => {
    const id = sampleSessionId();
    await harness.writeSession(DOING, id);

    const output = await releaseCommand({ sessionIds: [id], sessionsDir: harness.sessionsDir, fs: harness.fs });

    expect(await harness.isInStatus(TODO, id)).toBe(true);
    expect(await harness.isInStatus(DOING, id)).toBe(false);
    expect(output).toContain(SESSION_RELEASE_OUTPUT.RELEASED);
    expect(output).toContain(id);
  });
});
describe("batch pickup", () => {
  it("GIVEN 2 sessions in todo WHEN pickup with 2 IDs THEN both move to doing", async () => {
    const ids = [...sampleDistinctSessionIds(2)];
    for (const id of ids) {
      await harness.writeSession(TODO, id);
    }
    const output = await pickupCommand({ sessionIds: ids, sessionsDir: harness.sessionsDir, fs: harness.fs });
    for (const id of ids) {
      expect(await harness.isInStatus(DOING, id)).toBe(true);
      expect(await harness.isInStatus(TODO, id)).toBe(false);
      expect(output).toContain(formatSessionOutputMarker(SESSION_OUTPUT_MARKER.PICKUP_ID, id));
    }
  });
  it("GIVEN 1 valid in todo + 1 invalid ID WHEN pickup THEN valid claimed, invalid errors", async () => {
    const validId = sampleSessionId();
    await harness.writeSession(TODO, validId);
    await expect(
      pickupCommand({ sessionIds: [validId, ABSENT_SESSION_ID], sessionsDir: harness.sessionsDir, fs: harness.fs }),
    ).rejects.toThrow(BatchError);
    expect(await harness.isInStatus(DOING, validId)).toBe(true);
    expect(await harness.isInStatus(TODO, validId)).toBe(false);
  });
  it("GIVEN single ID WHEN pickup THEN one session is claimed and reported", async () => {
    const id = sampleSessionId();
    await harness.writeSession(TODO, id);

    const output = await pickupCommand({ sessionIds: [id], sessionsDir: harness.sessionsDir, fs: harness.fs });

    expect(await harness.isInStatus(DOING, id)).toBe(true);
    expect(await harness.isInStatus(TODO, id)).toBe(false);
    expect(output).toContain(formatSessionOutputMarker(SESSION_OUTPUT_MARKER.PICKUP_ID, id));
  });
});
describe("batch show", () => {
  it("S3: GIVEN 2 sessions WHEN show with 2 IDs THEN both contents printed", async () => {
    const [id1, id2] = sampleDistinctSessionIds(2);
    const priority1 = SESSION_PRIORITY.HIGH;
    const priority2 = SESSION_PRIORITY.LOW;
    await harness.writeSession(TODO, id1, { priority: priority1 });
    await harness.writeSession(TODO, id2, { priority: priority2 });
    const output = await showCommand({ sessionIds: [id1, id2], sessionsDir: harness.sessionsDir, fs: harness.fs });
    expect(output).toContain(id1);
    expect(output).toContain(id2);
    expect(output).toContain(`${SESSION_SHOW_LABEL.PRIORITY}: ${priority1}`);
    expect(output).toContain(`${SESSION_SHOW_LABEL.PRIORITY}: ${priority2}`);
  });
  it("GIVEN single ID WHEN show THEN one session is shown and reported", async () => {
    const id = sampleSessionId();
    const priority = SESSION_PRIORITY.HIGH;
    await harness.writeSession(TODO, id, { priority });

    const output = await showCommand({ sessionIds: [id], sessionsDir: harness.sessionsDir, fs: harness.fs });

    expect(output).toContain(id);
    expect(output).toContain(`${SESSION_SHOW_LABEL.PRIORITY}: ${priority}`);
  });
});
describe("batch properties", () => {
  it("P2: GIVEN ordered IDs WHEN archive THEN processed left-to-right", async () => {
    const ids = [...sampleDistinctSessionIds(3)];
    for (const id of ids) {
      await harness.writeSession(TODO, id);
    }
    const output = await archiveCommand({ sessionIds: ids, sessionsDir: harness.sessionsDir, fs: harness.fs });
    // Output mentions IDs in the same order they were provided.
    let lastIndex = -1;
    for (const id of ids) {
      const idx = output.indexOf(id);
      expect(idx).toBeGreaterThan(lastIndex);
      lastIndex = idx;
    }
  });
});

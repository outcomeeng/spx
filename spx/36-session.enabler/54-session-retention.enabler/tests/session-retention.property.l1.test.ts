import fc from "fast-check";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { archiveCommand } from "@/commands/session/archive";
import { DEFAULT_SESSION_METADATA } from "@/domains/session/list";
import { selectSessionsToDelete } from "@/domains/session/prune";
import { generateSessionId } from "@/domains/session/timestamp";
import { type Session, SESSION_STATUSES } from "@/domains/session/types";
import {
  arbitrarySessionContent,
  arbitrarySessionId,
  samplePathUnsafeAgentSessionIdentity,
} from "@testing/generators/session/session";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { createSessionHarness } from "@testing/harnesses/session/temp-harness";

const [TODO, DOING, ARCHIVE] = SESSION_STATUSES;
const fixtureYear = 2026;

function session(id: string, status: typeof SESSION_STATUSES[number] = ARCHIVE): Session {
  return {
    id,
    status,
    path: `/sessions/${status}/${id}.md`,
    metadata: DEFAULT_SESSION_METADATA,
  };
}

function sessionId(day: number): string {
  return generateSessionId({ now: () => new Date(Date.UTC(fixtureYear, 0, day, 10, 0, 0)) });
}

describe("session retention properties", () => {
  it("GIVEN todo and doing sessions WHEN prune candidates are selected THEN active sessions are not selected by archive caller input", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 8 }),
        fc.integer({ min: 0, max: 8 }),
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 1, max: 12 }),
        (todoCount, doingCount, archiveCount, keep) => {
          const todo = Array.from({ length: todoCount }, (_, index) => session(sessionId(index + 1), TODO));
          const doing = Array.from({ length: doingCount }, (_, index) => session(sessionId(index + 20), DOING));
          const archive = Array.from({ length: archiveCount }, (_, index) => session(sessionId(index + 40), ARCHIVE));

          const selected = selectSessionsToDelete(archive, { keep });
          const selectedIds = new Set(selected.map((item) => item.id));

          for (const active of [...todo, ...doing]) {
            expect(selectedIds.has(active.id)).toBe(false);
          }
        },
      ),
    );
  });

  it("GIVEN keep is at least archive count WHEN selected THEN no archived session is selected", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 12 }), (archiveCount) => {
        const archive = Array.from({ length: archiveCount }, (_, index) => session(sessionId(index + 1)));

        expect(selectSessionsToDelete(archive, { keep: archiveCount })).toEqual([]);
      }),
    );
  });

  it("GIVEN unparsable archive IDs WHEN selected THEN ordering is deterministic", () => {
    const unparsableSessions = [
      session(samplePathUnsafeAgentSessionIdentity()),
      session(samplePathUnsafeAgentSessionIdentity(0x5e5531)),
    ];
    const parsableSessions = [
      session(sessionId(1)),
      session(sessionId(2)),
    ];
    const archive = [...unparsableSessions, ...parsableSessions];
    const selected = selectSessionsToDelete(archive, { keep: parsableSessions.length });

    expect(selected.map((item) => item.id)).toEqual(unparsableSessions.map((item) => item.id));
    expect(selected.map((item) => item.id))
      .toEqual(selectSessionsToDelete(archive, { keep: parsableSessions.length }).map((item) => item.id));
  });

  it("GIVEN session content of any frontmatter shape WHEN archive THEN it moves to archive without rejecting", async () => {
    await assertProperty(
      fc.tuple(arbitrarySessionContent(), arbitrarySessionId()),
      async ([content, id]) => {
        const harness = await createSessionHarness();
        try {
          await harness.writeRawSession(TODO, id, content);
          await archiveCommand({ sessionIds: [id], sessionsDir: harness.sessionsDir });
          return existsSync(join(harness.statusDir(ARCHIVE), `${id}.md`))
            && !existsSync(join(harness.statusDir(TODO), `${id}.md`));
        } finally {
          await harness.cleanup();
        }
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});

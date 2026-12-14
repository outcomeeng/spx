/**
 * Integration tests for the session todo CLI subcommand.
 *
 * Test Level: 2 (Integration)
 * - Builds one temporary session fixture once and invokes the built CLI once
 * - Verifies `todo-order`: descending priority with ties broken newest first
 */
import { SESSION_PRIORITY, SESSION_STATUSES } from "@/domains/session/types";
import { sessionCliDefinition } from "@/interfaces/cli/session/definition";
import { sampleDistinctSessionIds } from "@testing/generators/session/session";
import type { SessionHarness } from "@testing/harnesses/session/temp-harness";
import { createSessionHarness, runSessionCli } from "@testing/harnesses/session/temp-harness";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const [TODO, DOING] = SESSION_STATUSES;
const sessionDomain = sessionCliDefinition.domain.commandName;
const sessionSubcommand = sessionCliDefinition.subcommands;
const sessionOption = sessionCliDefinition.options;

describe("spx session todo (CLI integration)", () => {
  let harness: SessionHarness;
  let expectedOrder: string[];
  let doingSessionId: string;
  let result: { stdout: string; stderr: string; exitCode: number };

  beforeAll(async () => {
    harness = await createSessionHarness();
    const drawn = sampleDistinctSessionIds(5);
    const [oldest, second, third, newest] = drawn.slice(0, 4).sort((left, right) => left.localeCompare(right));
    doingSessionId = drawn[4];
    const entries = [
      { id: second, priority: SESSION_PRIORITY.LOW },
      { id: oldest, priority: SESSION_PRIORITY.HIGH },
      { id: newest, priority: SESSION_PRIORITY.MEDIUM },
      { id: third, priority: SESSION_PRIORITY.HIGH },
    ];
    for (const entry of entries) {
      await harness.writeSession(TODO, entry.id, { priority: entry.priority });
    }
    await harness.writeSession(DOING, doingSessionId, { priority: SESSION_PRIORITY.HIGH });
    expectedOrder = [third, oldest, newest, second];
    result = await runSessionCli([
      sessionDomain,
      sessionSubcommand.todo.commandName,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
  });

  afterAll(async () => {
    await harness.cleanup();
  });

  it("GIVEN sessions of mixed priorities with ties in todo WHEN spx session todo THEN shows only todo sessions in descending priority order with ties broken newest first", () => {
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`${TODO.toUpperCase()}:`);
    expect(result.stdout).not.toContain(doingSessionId);
    for (const other of SESSION_STATUSES) {
      if (other !== TODO) {
        expect(result.stdout).not.toContain(`${other.toUpperCase()}:`);
      }
    }
    const lines = result.stdout.split("\n");
    const lineOf = (id: string): number => lines.findIndex((line) => line.trim().startsWith(id));
    for (const id of expectedOrder) expect(lineOf(id)).toBeGreaterThanOrEqual(0);
    expect([...expectedOrder].sort((left, right) => lineOf(left) - lineOf(right))).toEqual(expectedOrder);
  });
});

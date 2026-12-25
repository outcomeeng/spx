import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { SESSION_STATUSES } from "@/domains/session/types";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { createSessionDomain } from "@/interfaces/cli/session";
import { sessionCliDefinition } from "@/interfaces/cli/session/definition";
import { arbitraryBatchInputs, sampleDistinctSessionIds } from "@testing/generators/session/session";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import { createInMemorySessionHarness, type InMemorySessionHarness } from "@testing/harnesses/session/harness";

const [TODO] = SESSION_STATUSES;
const sessionDomainName = sessionCliDefinition.domain.commandName;
const sessionSubcommand = sessionCliDefinition.subcommands;
const sessionOption = sessionCliDefinition.options;

class ProgramExit extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

interface ProgramCliResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

async function runSessionProgram(
  harness: InMemorySessionHarness,
  args: readonly string[],
): Promise<ProgramCliResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode = 0;

  const program = createCliProgram({
    domains: [createSessionDomain({ fs: harness.fs })],
    processCwd: () => harness.productDir,
    writeStdout: (chunk) => stdout.push(chunk),
    writeStderr: (chunk) => stderr.push(chunk),
    setExitCode: (code) => {
      exitCode = code;
    },
    exit: (code) => {
      exitCode = code;
      throw new ProgramExit(code);
    },
  });

  try {
    await program.parseAsync(args, { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (error) {
    if (!(error instanceof ProgramExit)) throw error;
  }

  return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
}

function expectIdsInOrder(output: string, ids: readonly string[]): void {
  let previousIndex = -1;
  for (const id of ids) {
    const index = output.indexOf(id);
    expect(index).toBeGreaterThan(previousIndex);
    previousIndex = index;
  }
}

describe("session CLI batch properties", () => {
  it("GIVEN generated valid and invalid IDs WHEN delete runs THEN success and error counts match inputs", async () => {
    await assertProperty(
      fc
        .integer({ min: 1, max: 6 })
        .chain((totalCount) =>
          fc.integer({ min: 0, max: totalCount }).chain((validCount) => arbitraryBatchInputs(totalCount, validCount))
        ),
      async ({ ids, validIds, invalidIds }) => {
        const harness = await createInMemorySessionHarness();
        for (const id of validIds) {
          await harness.writeSession(TODO, id);
        }
        const result = await runSessionProgram(harness, [
          sessionDomainName,
          sessionSubcommand.delete.commandName,
          ...ids,
          sessionOption.sessionsDir.flag,
          harness.sessionsDir,
        ]);
        const combined = `${result.stdout}\n${result.stderr}`;
        const successCount = validIds.filter((id) => combined.includes(id)).length;
        const errorCount = invalidIds.filter((id) => result.stderr.includes(id)).length;
        expect(successCount).toBe(validIds.length);
        expect(errorCount).toBe(invalidIds.length);
        expect(result.exitCode).toBe(invalidIds.length === 0 ? 0 : 1);
        expectIdsInOrder(combined, ids);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("GIVEN generated valid and invalid IDs WHEN pickup runs THEN success and error counts match inputs", async () => {
    await assertProperty(
      fc
        .integer({ min: 1, max: 6 })
        .chain((totalCount) =>
          fc.integer({ min: 0, max: totalCount }).chain((validCount) => arbitraryBatchInputs(totalCount, validCount))
        ),
      async ({ ids, validIds, invalidIds }) => {
        const harness = await createInMemorySessionHarness();
        for (const id of validIds) {
          await harness.writeSession(TODO, id);
        }
        const result = await runSessionProgram(harness, [
          sessionDomainName,
          sessionSubcommand.pickup.commandName,
          ...ids,
          sessionOption.sessionsDir.flag,
          harness.sessionsDir,
        ]);
        const combined = `${result.stdout}\n${result.stderr}`;
        const successCount = validIds.filter((id) => combined.includes(id)).length;
        const errorCount = invalidIds.filter((id) => result.stderr.includes(id)).length;
        expect(successCount).toBe(validIds.length);
        expect(errorCount).toBe(invalidIds.length);
        expect(result.exitCode).toBe(invalidIds.length === 0 ? 0 : 1);
        expectIdsInOrder(combined, ids);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });

  it("GIVEN ordered IDs WHEN delete runs THEN output preserves argument order", async () => {
    const harness = await createInMemorySessionHarness();
    const [valid0, missing0, valid1, missing1] = sampleDistinctSessionIds(4);
    const ids = [valid0, missing0, valid1, missing1];
    await harness.writeSession(TODO, valid0);
    await harness.writeSession(TODO, valid1);
    const result = await runSessionProgram(harness, [
      sessionDomainName,
      sessionSubcommand.delete.commandName,
      ...ids,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    const combined = `${result.stdout}\n${result.stderr}`;
    expectIdsInOrder(combined, ids);
  });

  it("GIVEN ordered IDs WHEN pickup runs THEN output preserves argument order", async () => {
    const harness = await createInMemorySessionHarness();
    const [valid0, missing0, valid1, missing1] = sampleDistinctSessionIds(4);
    const ids = [valid0, missing0, valid1, missing1];
    await harness.writeSession(TODO, valid0);
    await harness.writeSession(TODO, valid1);
    const result = await runSessionProgram(harness, [
      sessionDomainName,
      sessionSubcommand.pickup.commandName,
      ...ids,
      sessionOption.sessionsDir.flag,
      harness.sessionsDir,
    ]);
    const combined = `${result.stdout}\n${result.stderr}`;
    expect(result.exitCode).toBe(1);
    expectIdsInOrder(combined, ids);
  });
});

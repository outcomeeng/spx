import { describe, expect, it } from "vitest";

import {
  VERIFY_CLI_ERROR,
  VERIFY_CLI_EXIT_CODE,
  verifyAppendScopeCommand,
  verifyRenderCommand,
  type VerifyRenderReport,
} from "@/commands/verify/cli";
import { VERIFY_APPEND_EVENT_FIELD, VERIFY_APPEND_EVENT_TYPE, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { withInMemoryPayloadDirectoryRepository } from "@testing/harnesses/verify/in-memory-payload-directory";
import { withPayloadDirectoryRepository } from "@testing/harnesses/verify/payload-directory";
import { type PayloadDirectoryRepository, sampleIdempotencyKey } from "@testing/harnesses/verify/payload-run";

/**
 * Start a run whose payload directory holds a payload file and a symbolic link to a file outside that
 * directory, and record scope evidence naming each; returns both results, the sources read for the link,
 * and the evidence the run's journal then holds beside the evidence the file holds.
 */
async function recordFileAndLink(payloads: PayloadDirectoryRepository) {
  const run = await payloads.startRun();
  const unit = sampleVerifyTestValue(
    VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.REVIEW, payloads.filePath),
  );
  const fileName = await payloads.stageRunPayload(run, JSON.stringify(unit));
  const { linkName } = await payloads.stageEscapingPayload(run, JSON.stringify(unit));
  const file = await verifyAppendScopeCommand(
    { ...run.selectors, runPayload: fileName, idempotencyKey: sampleIdempotencyKey() },
    payloads.deps(),
  );
  const linkReads: string[] = [];
  const link = await verifyAppendScopeCommand(
    { ...run.selectors, runPayload: linkName, idempotencyKey: sampleIdempotencyKey() },
    payloads.deps({
      readPayloadSource: async (source) => {
        linkReads.push(source);
        return source;
      },
    }),
  );
  const rendered = await verifyRenderCommand(run.selectors, payloads.deps());
  expect(rendered.exitCode, rendered.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const recorded = (JSON.parse(rendered.output) as VerifyRenderReport).events
    .filter((event) => event.type === VERIFY_APPEND_EVENT_TYPE.SCOPE)
    .map((event) => (event.data as Readonly<Record<string, JsonValue>>)[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]);
  return { file, link, linkReads, recorded, unit };
}

describe("Scenario: evidence append at the real boundary", () => {
  it("records the evidence of a payload file and rejects a link out of the payload directory unread, in memory and in a real repository", async () => {
    const inMemory = await withInMemoryPayloadDirectoryRepository(recordFileAndLink);
    const real = await withPayloadDirectoryRepository(recordFileAndLink);

    for (const observed of [inMemory, real]) {
      expect(observed.file.exitCode, observed.file.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(observed.link.exitCode, observed.link.output).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
      expect(observed.link.output).toContain(VERIFY_CLI_ERROR.RUN_PAYLOAD_REJECTED);
      expect(observed.linkReads).toEqual([]);
      expect(observed.recorded).toEqual([observed.unit]);
    }
  });
});

import { basename, dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { withInMemoryPayloadDirectoryRepository } from "@testing/harnesses/verify/in-memory-payload-directory";
import { payloadDirectoryOf, sampleBranchName } from "@testing/harnesses/verify/payload-run";

describe("verify start payload sweep", () => {
  it("runs the same git commands over open runs on many branch scopes as over an empty store", async () => {
    await withInMemoryPayloadDirectoryRepository(async (payloads) => {
      const { received } = payloads.repository;
      const first = await payloads.startRun();
      const overEmptyStore = [...received];
      const open = [first];
      for (const branch of [sampleBranchName(), sampleBranchName()]) {
        open.push(await payloads.startRun({ branch }), await payloads.startRun({ branch }));
      }
      const beforeLast = received.length;

      const last = await payloads.startRun();

      for (const run of [...open, last]) {
        expect(run.started.exitCode, run.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(await payloads.isDirectory(payloadDirectoryOf(run))).toBe(true);
      }
      expect(overEmptyStore.length).toBeGreaterThan(0);
      expect(received.slice(beforeLast)).toEqual(overEmptyStore);
    });
  });

  it("removes a closed run's payload directory that stands under a branch scope other than its journal's", async () => {
    await withInMemoryPayloadDirectoryRepository(async (payloads) => {
      const closing = await payloads.startRun({ branch: sampleBranchName() });
      const elsewhere = await payloads.startRun({ branch: sampleBranchName() });
      const closed = await payloads.sealOnly(closing);
      const strayDirectory = join(dirname(payloadDirectoryOf(elsewhere)), basename(payloadDirectoryOf(closing)));
      await payloads.fs.mkdir(strayDirectory, { recursive: true });
      const strayBeforeSweep = await payloads.isDirectory(strayDirectory);

      const next = await payloads.startRun();

      expect(closed.exitCode, closed.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(next.started.exitCode, next.started.output).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(strayBeforeSweep).toBe(true);
      expect(await payloads.isDirectory(strayDirectory)).toBe(false);
      expect(await payloads.isDirectory(payloadDirectoryOf(closing))).toBe(false);
      expect(await payloads.isDirectory(payloadDirectoryOf(elsewhere))).toBe(true);
    });
  });
});

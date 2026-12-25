import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createJournal, JOURNAL_SEQ_BASE, type JournalEvent } from "@/lib/agent-run-journal";
import { createAppendableJournalStore } from "@/lib/appendable-journal-store";
import type { StateStoreFileSystem } from "@/lib/state-store";
import {
  arbitraryJournalPairInput,
  journalRunFilePath,
  sampleAgentRunJournalValue,
} from "@testing/generators/agent-run-journal";
import { isFulfilledOutcome } from "@testing/harnesses/state/appendable-journal-store";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

async function runConcurrentAppendAndSeal(
  runFilePath: string,
  fs?: StateStoreFileSystem,
): Promise<{
  readonly succeededEvents: readonly JournalEvent[];
  readonly replay: readonly JournalEvent[];
  readonly sealed: boolean;
}> {
  const { firstInput, secondInput, identity } = sampleAgentRunJournalValue(arbitraryJournalPairInput());
  const leftStore = createAppendableJournalStore(fs === undefined ? { runFilePath } : { runFilePath, fs });
  const rightStore = createAppendableJournalStore(fs === undefined ? { runFilePath } : { runFilePath, fs });
  const leftJournal = createJournal(leftStore, identity);
  const rightJournal = createJournal(rightStore, identity);

  const outcomes = await Promise.allSettled([
    leftJournal.append(firstInput),
    rightJournal.append(secondInput),
  ]);
  await leftJournal.seal();

  const succeededEvents = outcomes
    .filter(isFulfilledOutcome)
    .map((outcome) => outcome.value)
    .sort((a, b) => a.seq - b.seq);
  const reopened = createAppendableJournalStore(fs === undefined ? { runFilePath } : { runFilePath, fs });
  return {
    succeededEvents,
    replay: await reopened.readAll(),
    sealed: await reopened.isSealed(),
  };
}

describe("Scenario L2: appendable journal store against the real file system", () => {
  it("replays every succeeded append in contiguous sequence order and reports sealed in memory and on disk", async () => {
    const { identity } = sampleAgentRunJournalValue(arbitraryJournalPairInput());
    const memoryFs = createInMemoryStateStoreFileSystem();
    const memoryRunFilePath = journalRunFilePath(identity.streamid);
    const inMemory = await runConcurrentAppendAndSeal(memoryRunFilePath, memoryFs);

    const real = await withTempDir(
      "spx-appendable-journal-boundary-",
      (tempDir) => runConcurrentAppendAndSeal(join(tempDir, journalRunFilePath(identity.streamid))),
    );

    for (const observation of [inMemory, real]) {
      expect(observation.sealed).toBe(true);
      expect(observation.succeededEvents.length).toBeGreaterThan(0);
      expect(observation.replay).toEqual(observation.succeededEvents);
      expect(observation.replay.map((event) => event.seq)).toEqual(
        observation.replay.map((_event, index) => JOURNAL_SEQ_BASE + index),
      );
    }
  });
});

import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  appendJournalEvent,
  JOURNAL_RUNTIME_ERROR,
  type JournalStreamSink,
  openJournalRun,
  readJournalEvents,
  renderJournalRun,
  sealJournalRun,
} from "@/commands/journal/runtime";
import { journalRunFilePath } from "@/domains/journal/run-scope";
import type { JournalEvent } from "@/lib/agent-run-journal";
import { STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { arbitraryJournalEventInput, sampleAgentRunJournalValue } from "@testing/generators/agent-run-journal";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { RecordingJournalStreamSink, withJournalHarness, withSymlinkPath } from "@testing/harnesses/journal/harness";

/** A streaming sink that always fails, exercising the best-effort emit path through DI. */
class FailingJournalStreamSink implements JournalStreamSink {
  emit(): Promise<void> {
    return Promise.reject(new Error("streaming surface unavailable"));
  }
}

describe("journal append streaming", () => {
  it("both persists an appended event and emits it to the run's streaming surface", async () => {
    const branchSlug = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.branchSlug());
    const type = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.scopeToken());
    const input = sampleAgentRunJournalValue(arbitraryJournalEventInput());

    await withJournalHarness(async (productDir, fs) => {
      const sink = new RecordingJournalStreamSink();

      const opened = await openJournalRun({ productDir, branchSlug, type }, { fs });
      expect(opened.ok).toBe(true);
      if (!opened.ok) return;
      const { ref } = opened.value;

      const appended = await appendJournalEvent(ref, input, sink, { fs });
      expect(appended.ok).toBe(true);
      if (!appended.ok) return;

      // emitted to the streaming surface as it advances
      expect(sink.emitted).toEqual([appended.value]);

      // persisted to the run journal
      const persisted = await renderJournalRun<readonly JournalEvent[]>(ref, (events) => [...events], { fs });
      expect(persisted).toEqual({ ok: true, value: [appended.value] });
    });
  });

  it("does not fail a committed append when the streaming sink errors, so a retry cannot duplicate it", async () => {
    const branchSlug = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.branchSlug());
    const type = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.scopeToken());
    const input = sampleAgentRunJournalValue(arbitraryJournalEventInput());

    await withJournalHarness(async (productDir, fs) => {
      const opened = await openJournalRun({ productDir, branchSlug, type }, { fs });
      expect(opened.ok).toBe(true);
      if (!opened.ok) return;
      const { ref } = opened.value;

      const appended = await appendJournalEvent(ref, input, new FailingJournalStreamSink(), { fs });

      // The streaming emit threw, but the event is durably recorded, so the verb
      // reports success — the caller does not retry and cannot duplicate the fact.
      expect(appended.ok).toBe(true);
      const persisted = await renderJournalRun<readonly JournalEvent[]>(ref, (events) => [...events], { fs });
      expect(persisted.ok).toBe(true);
      if (!persisted.ok) return;
      expect(persisted.value).toHaveLength(1);
    });
  });
});

describe("journal run preconditions", () => {
  it("rejects an operate-verb on a run token that open did not create", async () => {
    const branchSlug = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.branchSlug());
    const type = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.scopeToken());
    const runToken = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.runToken());
    const input = sampleAgentRunJournalValue(arbitraryJournalEventInput());

    await withJournalHarness(async (productDir, fs) => {
      const ref = { productDir, branchSlug, type, runToken };

      const appended = await appendJournalEvent(ref, input, new RecordingJournalStreamSink(), { fs });
      expect(appended).toEqual({ ok: false, error: JOURNAL_RUNTIME_ERROR.RUN_NOT_FOUND });

      const read = await readJournalEvents(ref, 1, { fs });
      expect(read).toEqual({ ok: false, error: JOURNAL_RUNTIME_ERROR.RUN_NOT_FOUND });

      const sealed = await sealJournalRun(ref, { fs });
      expect(sealed).toEqual({ ok: false, error: JOURNAL_RUNTIME_ERROR.RUN_NOT_FOUND });

      const rendered = await renderJournalRun(ref, (events) => events.length, { fs });
      expect(rendered).toEqual({ ok: false, error: JOURNAL_RUNTIME_ERROR.RUN_NOT_FOUND });
    });
  });

  it("rejects an operate-verb whose run-file path resolves to a symbolic link, never following it", async () => {
    const branchSlug = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.branchSlug());
    const type = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.scopeToken());
    const runToken = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.runToken());
    const input = sampleAgentRunJournalValue(arbitraryJournalEventInput());

    await withJournalHarness(async (productDir, baseFs) => {
      const ref = { productDir, branchSlug, type, runToken };

      // Plant a symbolic link at the run-file path pointing at a real, readable
      // journal file. A verb that resolved the path with stat would follow the
      // link and read the redirected events; the runtime lstats the path, so the
      // link is a non-regular file and every verb rejects it as a run that open
      // never created rather than operating through the link.
      const runFilePath = journalRunFilePath(ref);
      expect(runFilePath.ok).toBe(true);
      if (!runFilePath.ok) return;
      const redirectTarget = join(productDir, "journal-redirect-target.jsonl");
      const targetContent = `${JSON.stringify({ planted: true })}\n`;
      await baseFs.writeFile(redirectTarget, targetContent);
      await baseFs.mkdir(dirname(runFilePath.value), { recursive: true });
      const fs = withSymlinkPath(baseFs, runFilePath.value);

      const appended = await appendJournalEvent(ref, input, new RecordingJournalStreamSink(), { fs });
      expect(appended).toEqual({ ok: false, error: JOURNAL_RUNTIME_ERROR.RUN_NOT_FOUND });

      const read = await readJournalEvents(ref, 1, { fs });
      expect(read).toEqual({ ok: false, error: JOURNAL_RUNTIME_ERROR.RUN_NOT_FOUND });

      const sealed = await sealJournalRun(ref, { fs });
      expect(sealed).toEqual({ ok: false, error: JOURNAL_RUNTIME_ERROR.RUN_NOT_FOUND });

      const rendered = await renderJournalRun(ref, (events) => events.length, { fs });
      expect(rendered).toEqual({ ok: false, error: JOURNAL_RUNTIME_ERROR.RUN_NOT_FOUND });

      // The link target is untouched — append never followed the link to write through it.
      await expect(baseFs.readFile(redirectTarget, STATE_STORE_TEXT_ENCODING)).resolves.toBe(targetContent);
    });
  });
});

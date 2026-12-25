import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  JOURNAL_CLI_EXIT_CODE,
  journalAppendCommand,
  type JournalCliDeps,
  journalOpenCommand,
  journalReadCommand,
  journalRenderCommand,
  journalSealCommand,
} from "@/commands/journal/cli";
import { JOURNAL_BACKEND } from "@/domains/journal/backend-selection";
import { journalRunFilePath } from "@/domains/journal/run-scope";
import { type JournalEvent, type JournalEventInput } from "@/lib/agent-run-journal";
import { resolveVerificationBranchSlug, STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { arbitraryJournalEventInput, sampleAgentRunJournalValue } from "@testing/generators/agent-run-journal";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { RecordingJournalStreamSink, withJournalHarness } from "@testing/harnesses/journal/harness";
import { withGitEnv } from "@testing/harnesses/with-git-env";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

interface JournalSequenceObservation {
  readonly readEvents: readonly JournalEvent[];
  readonly renderedEvents: readonly JournalEvent[];
  readonly emittedCount: number;
}

async function runJournalSequence(
  type: string,
  input: JournalEventInput,
  deps: JournalCliDeps,
): Promise<JournalSequenceObservation> {
  const opened = await journalOpenCommand({ type }, deps);
  expect(opened.exitCode, opened.output).toBe(JOURNAL_CLI_EXIT_CODE.OK);
  const { runToken } = JSON.parse(opened.output) as { runToken: string };

  const sink = new RecordingJournalStreamSink();
  const appended = await journalAppendCommand({ type, runToken }, input, { localSink: sink }, deps);
  expect(appended.exitCode, appended.output).toBe(JOURNAL_CLI_EXIT_CODE.OK);

  const read = await journalReadCommand({ type, runToken }, "0", deps);
  expect(read.exitCode, read.output).toBe(JOURNAL_CLI_EXIT_CODE.OK);

  const sealed = await journalSealCommand({ type, runToken }, deps);
  expect(sealed.exitCode, sealed.output).toBe(JOURNAL_CLI_EXIT_CODE.OK);

  const rendered = await journalRenderCommand({ type, runToken }, deps);
  expect(rendered.exitCode, rendered.output).toBe(JOURNAL_CLI_EXIT_CODE.OK);

  return {
    readEvents: JSON.parse(read.output) as JournalEvent[],
    renderedEvents: JSON.parse(rendered.output) as JournalEvent[],
    emittedCount: sink.emitted.length,
  };
}

function summarizeEvents(events: readonly JournalEvent[]): readonly { readonly seq: number; readonly type: string }[] {
  return events.map(({ seq, type }) => ({ seq, type }));
}

describe("journal CLI real boundary", () => {
  it("agrees-with-real-repository: in-memory and real repository read and render the same event, and reject a symlinked run", async () => {
    const type = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.scopeToken());
    const linkedRunToken = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.runToken());
    const input = sampleAgentRunJournalValue(arbitraryJournalEventInput());
    const localEnv = { backendOverride: JOURNAL_BACKEND.LOCAL, continuousIntegration: false, githubPullRequest: false };

    let inMemoryObservation: JournalSequenceObservation | undefined;
    await withJournalHarness(async (productDir, fs, git) => {
      inMemoryObservation = await runJournalSequence(type, input, {
        cwd: productDir,
        env: localEnv,
        fs,
        git,
        processEnv: {},
      });
    });

    await withTempDir("spx-journal-outside-", async (outsideDir) => {
      await withGitEnv(async ({ path: repoDir }) => {
        const realDeps: JournalCliDeps = { cwd: repoDir, env: localEnv, processEnv: {} };
        const realObservation = await runJournalSequence(type, input, realDeps);

        expect(inMemoryObservation).toBeDefined();
        if (inMemoryObservation === undefined) return;
        expect(summarizeEvents(realObservation.readEvents)).toEqual(summarizeEvents(inMemoryObservation.readEvents));
        expect(summarizeEvents(realObservation.renderedEvents)).toEqual(
          summarizeEvents(inMemoryObservation.renderedEvents),
        );
        expect(realObservation.readEvents).toHaveLength(1);
        expect(realObservation.renderedEvents).toHaveLength(1);
        expect(realObservation.emittedCount).toBe(inMemoryObservation.emittedCount);

        const branchSlug = await resolveVerificationBranchSlug({ cwd: repoDir, isGitRepo: true });
        const linkedPath = journalRunFilePath({ productDir: repoDir, branchSlug, type, runToken: linkedRunToken });
        expect(linkedPath.ok).toBe(true);
        if (!linkedPath.ok) return;

        const outsideFile = join(outsideDir, "outside-target.jsonl");
        const sentinelContent = `${JSON.stringify({ outside: true })}\n`;
        await writeFile(outsideFile, sentinelContent, STATE_STORE_TEXT_ENCODING);
        await mkdir(dirname(linkedPath.value), { recursive: true });
        await symlink(outsideFile, linkedPath.value);

        const linkedAppend = await journalAppendCommand(
          { type, runToken: linkedRunToken },
          input,
          { localSink: new RecordingJournalStreamSink() },
          realDeps,
        );
        expect(linkedAppend.exitCode).toBe(JOURNAL_CLI_EXIT_CODE.ERROR);
        await expect(readFile(outsideFile, STATE_STORE_TEXT_ENCODING)).resolves.toBe(sentinelContent);
      });
    });
  });
});

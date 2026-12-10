/**
 * The Pi transcript states the `session-start` hook accepts or rejects, written through an
 * injected file writer so the same state is built in memory at level 1 and on disk at level 2.
 *
 * @module testing/harnesses/hooks/pi-transcripts
 */

import { join } from "node:path";

import { agentSessionJsonlName } from "@/domains/agent/resume";
import type { PiSessionStartRejectionKind } from "@/domains/hooks/session-start";
import { samplePathUnsafeAgentSessionIdentity } from "@testing/generators/session/session";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { piTranscript } from "@testing/harnesses/agent/pi-resume";

/** The writes a transcript state is built with. */
export interface PiTranscriptFiles {
  writeFile(path: string, content: string): Promise<void>;
  /** Writes a symbolic link at `path` to `target`. */
  writeLink(target: string, path: string): Promise<void>;
}

export interface PiTranscriptFixtureEnv {
  readonly files: PiTranscriptFiles;
  readonly productDir: string;
  readonly sessionStoreDir: string;
  readonly untrustedDir: string;
}

/** Builds one transcript state, and returns the transcript path the hook payload carries. */
export type PiTranscriptFixtureSetup = (
  env: PiTranscriptFixtureEnv,
  sessionId: string,
) => Promise<string | undefined>;

async function absentPiTranscriptPath(): Promise<undefined> {
  return undefined;
}

/** A transcript inside the store that links to one outside it. */
export async function untrustedPiTranscriptPath(env: PiTranscriptFixtureEnv, sessionId: string): Promise<string> {
  const fileName = agentSessionJsonlName(sessionId);
  const outsidePath = join(env.untrustedDir, fileName);
  const transcriptPath = join(env.sessionStoreDir, fileName);
  await env.files.writeFile(
    outsidePath,
    piTranscript({
      sessionId,
      cwd: env.productDir,
      timestamp: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime()),
    }),
  );
  await env.files.writeLink(outsidePath, transcriptPath);
  return transcriptPath;
}

async function unreadablePiTranscriptPath(env: PiTranscriptFixtureEnv, sessionId: string): Promise<string> {
  return join(env.sessionStoreDir, agentSessionJsonlName(sessionId));
}

async function malformedPiTranscriptPath(env: PiTranscriptFixtureEnv, sessionId: string): Promise<string> {
  const transcriptPath = join(env.sessionStoreDir, agentSessionJsonlName(sessionId));
  await env.files.writeFile(
    transcriptPath,
    JSON.stringify(samplePathUnsafeAgentSessionIdentity()),
  );
  return transcriptPath;
}

async function mismatchedPiTranscriptPath(env: PiTranscriptFixtureEnv, sessionId: string): Promise<string> {
  const transcriptPath = join(env.sessionStoreDir, agentSessionJsonlName(sessionId));
  await env.files.writeFile(
    transcriptPath,
    piTranscript({
      sessionId,
      cwd: join(env.productDir, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName())),
      timestamp: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime()),
    }),
  );
  return transcriptPath;
}

/** The setup that produces each rejection kind. */
export const PI_SESSION_START_REJECTION_SETUPS: Readonly<
  Record<PiSessionStartRejectionKind, PiTranscriptFixtureSetup>
> = {
  pathRequired: absentPiTranscriptPath,
  pathUntrusted: untrustedPiTranscriptPath,
  readFailed: unreadablePiTranscriptPath,
  headerInvalid: malformedPiTranscriptPath,
  productMismatch: mismatchedPiTranscriptPath,
};

/** Two distinct transcript timestamps, the earlier first. */
export function orderedDistinctTimestamps(): readonly [string, string] {
  const [first, second] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctStartTimes());
  return Date.parse(first) < Date.parse(second) ? [first, second] : [second, first];
}

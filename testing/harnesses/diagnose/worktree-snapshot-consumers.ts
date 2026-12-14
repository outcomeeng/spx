/** Assertion harnesses for diagnose consumers of the shared worktree snapshot. */

import { join } from "node:path";

import { expect } from "vitest";

import {
  DIAGNOSE_DOING_SESSION_ARGS,
  DIAGNOSE_SPX_EXECUTABLE,
  gatherWorktreePoolSnapshot,
  sessionEnvironmentProbeFromSnapshotProvider,
  sessionEnvironmentReadingFromSnapshot,
  sessionStoreProbeFromSnapshotProvider,
  sessionStoreReadingFromSnapshot,
  worktreePoolProbeFromSnapshotProvider,
  type WorktreePoolSnapshot,
  type WorktreePoolSnapshotProvider,
} from "@/commands/diagnose/probes";
import { classifySessionEnvironment, SESSION_ENVIRONMENT_VERDICT } from "@/domains/diagnose/checks/session-environment";
import { classifySessionStore, SESSION_STORE_VERDICT } from "@/domains/diagnose/checks/session-store";
import { VERDICT_BUCKET } from "@/domains/diagnose/types";
import { HOOK_SESSION_START_ENV } from "@/domains/hooks/session-start";
import { normalizeAgentSessionToken } from "@/domains/session/agent-session";
import { DEFAULT_SESSION_METADATA, type SessionRecord } from "@/domains/session/list";
import { SESSION_STATUSES } from "@/domains/session/types";
import { OCCUPANCY_STATUS, writeClaim } from "@/domains/worktree/occupancy-store";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { GIT_URL_SUFFIX, type GitDependencies, type GitFacts } from "@/lib/git/root";
import {
  sampleDistinctPathUnsafeAgentSessionIdentities,
  sampleDistinctSessionIds,
} from "@testing/generators/session/session";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { GIT_TEST_ENVIRONMENT_KEYS } from "@testing/harnesses/git-test-vocabulary";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";
import { createProcessTable } from "@testing/harnesses/worktree/process-table";

function doingSession(id: string, agentSessionId: string): SessionRecord {
  return {
    id,
    status: SESSION_STATUSES[1],
    ...DEFAULT_SESSION_METADATA,
    specs: [],
    files: [],
    agent_session_id: agentSessionId,
  };
}

function healthySnapshot(
  worktreeRoot: string,
  status: WorktreePoolSnapshot["worktrees"][number]["status"],
  sessionId?: string,
): WorktreePoolSnapshot {
  const defaultBranch = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
  return {
    errored: false,
    bareRepository: true,
    linkedWorktrees: false,
    mainCheckoutPath: worktreeRoot,
    defaultBranch,
    mainCheckoutBranch: defaultBranch,
    mainCheckoutBranchRead: true,
    worktrees: [{
      root: worktreeRoot,
      name: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName()),
      status,
      ...(sessionId === undefined ? {} : { sessionId }),
    }],
    currentWorktreeRoot: worktreeRoot,
    liveClaimSessionIds: new Set(sessionId === undefined ? [] : [normalizeAgentSessionToken(sessionId)]),
  };
}

export function assertSessionEnvironmentSnapshotMapping(): void {
  const cases = [
    [OCCUPANCY_STATUS.RUNNING, false, true, true, true, SESSION_ENVIRONMENT_VERDICT.WORKING, VERDICT_BUCKET.HEALTHY],
    [
      OCCUPANCY_STATUS.FREE,
      true,
      true,
      false,
      true,
      SESSION_ENVIRONMENT_VERDICT.IDENTITY_ONLY,
      VERDICT_BUCKET.DEGRADED,
    ],
    [OCCUPANCY_STATUS.RUNNING, true, false, true, true, SESSION_ENVIRONMENT_VERDICT.WORKING, VERDICT_BUCKET.HEALTHY],
    [OCCUPANCY_STATUS.RUNNING, false, false, true, true, SESSION_ENVIRONMENT_VERDICT.WORKING, VERDICT_BUCKET.HEALTHY],
    [OCCUPANCY_STATUS.RUNNING, true, false, true, false, SESSION_ENVIRONMENT_VERDICT.UNKNOWN, VERDICT_BUCKET.UNKNOWN],
    [
      OCCUPANCY_STATUS.FREE,
      false,
      false,
      false,
      false,
      SESSION_ENVIRONMENT_VERDICT.NOT_APPLICABLE,
      VERDICT_BUCKET.NOT_APPLICABLE,
    ],
  ] as const;

  for (const [status, hookPresent, sessionIdentity, worktreeClaimed, includeClaimIdentity, verdict, bucket] of cases) {
    const worktreeRoot = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const snapshot = healthySnapshot(
      worktreeRoot,
      status,
      includeClaimIdentity ? sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId()) : undefined,
    );
    const reading = sessionEnvironmentReadingFromSnapshot(snapshot, { hookPresent, sessionIdentity });
    const record = classifySessionEnvironment(reading);

    expect(reading).toEqual({
      errored: false,
      hookPresent,
      sessionIdentity: includeClaimIdentity && worktreeClaimed ? true : sessionIdentity,
      worktreeClaimed,
    });
    expect(record.verdict).toBe(verdict);
    expect(record.bucket).toBe(bucket);
    expect(record.remediation.length).toBeGreaterThan(0);
  }
}

export function assertSessionEnvironmentErroredSnapshotMapping(): void {
  const worktreeRoot = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
  const snapshot: WorktreePoolSnapshot = {
    ...healthySnapshot(worktreeRoot, OCCUPANCY_STATUS.FREE),
    errored: true,
  };
  const reading = sessionEnvironmentReadingFromSnapshot(snapshot, {
    hookPresent: false,
    sessionIdentity: false,
  });
  const record = classifySessionEnvironment(reading);

  expect(reading.errored).toBe(true);
  expect(record.verdict).toBe(SESSION_ENVIRONMENT_VERDICT.UNKNOWN);
  expect(record.bucket).toBe(VERDICT_BUCKET.UNKNOWN);
  expect(record.remediation.length).toBeGreaterThan(0);
}

export function assertSessionStoreSnapshotMapping(): void {
  for (const includeOrphanedClaim of [false, true]) {
    const [backedSessionId, orphanedSessionId] = sampleDistinctSessionIds(2);
    const [backingAgentSessionId, orphanedAgentSessionId] = sampleDistinctPathUnsafeAgentSessionIdentities(2);
    const worktreeRoot = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const snapshot = healthySnapshot(worktreeRoot, OCCUPANCY_STATUS.RUNNING, backingAgentSessionId);
    const liveClaimSessionIds = new Set(snapshot.liveClaimSessionIds);
    if (includeOrphanedClaim) liveClaimSessionIds.add(normalizeAgentSessionToken(orphanedAgentSessionId));
    const reading = sessionStoreReadingFromSnapshot({ ...snapshot, liveClaimSessionIds }, [
      doingSession(backedSessionId, backingAgentSessionId),
      doingSession(orphanedSessionId, orphanedAgentSessionId),
    ]);
    const record = classifySessionStore(reading);

    expect(reading).toEqual({ errored: false, orphanedClaims: includeOrphanedClaim ? 0 : 1 });
    expect(record.readings.orphaned).toBe(String(reading.orphanedClaims));
    expect(record.verdict).toBe(SESSION_STORE_VERDICT.CONSISTENT);
    expect(record.bucket).toBe(VERDICT_BUCKET.HEALTHY);
    expect(record.remediation.length).toBeGreaterThan(0);
  }
}

export async function assertExportedClaimBacksDoingSession(): Promise<void> {
  const productDir = join("/in-memory-diagnose", sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix()));
  const fs = createInMemoryHookFileSystem().claims;
  const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
  const worktreeRoot = join(productDir, worktreeName);
  const worktreesDir = join(productDir, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.worktreeName()));
  const [doingSessionId] = sampleDistinctSessionIds(1);
  const claim = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
  const written = await writeClaim(worktreesDir, worktreeClaimName(worktreeRoot), claim, {
    fs,
    randomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()),
  });
  if (!written.ok) throw new Error(written.error);

  const facts: GitFacts = {
    worktreeRoot,
    worktreeRoots: [worktreeRoot],
    worktreeListRead: true,
    commonDir: join(productDir, `${worktreeName}${GIT_URL_SUFFIX}`),
    commonDirIsBare: true,
    originUrl: null,
  };
  const snapshot = await gatherWorktreePoolSnapshot({
    env: { [HOOK_SESSION_START_ENV.SPX_WORKTREE_CLAIM_PATH]: written.value },
    gatherGitFacts: async () => facts,
    resolveDefaultBranch: async () => worktreeName,
    readMainCheckoutBranch: async () => ({ read: true, branch: worktreeName }),
    fs,
    processTable: createProcessTable({
      host: claim.host,
      processes: new Map([[claim.pid, { alive: true, startTime: claim.startedAt }]]),
    }),
  });
  const reading = sessionStoreReadingFromSnapshot(snapshot, [doingSession(doingSessionId, claim.sessionId)]);
  const record = classifySessionStore(reading);

  expect(reading).toEqual({ errored: false, orphanedClaims: 0 });
  expect(record.verdict).toBe(SESSION_STORE_VERDICT.CONSISTENT);
  expect(record.bucket).toBe(VERDICT_BUCKET.HEALTHY);
}

function snapshotProvider(snapshot: WorktreePoolSnapshot): WorktreePoolSnapshotProvider {
  return { read: async () => snapshot };
}

export async function assertWorktreeTouchingProbesAvoidStatus(): Promise<void> {
  const productDir = join("/in-memory-diagnose", sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix()));
  const worktreeRoot = join(productDir, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()));
  const recorded: (readonly string[])[] = [];
  const provider = snapshotProvider(healthySnapshot(
    worktreeRoot,
    OCCUPANCY_STATUS.RUNNING,
    sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId()),
  ));

  await worktreePoolProbeFromSnapshotProvider(provider).probe();
  await sessionEnvironmentProbeFromSnapshotProvider(provider, {}).probe();
  await sessionStoreProbeFromSnapshotProvider(provider, {
    resolveSpx: () => DIAGNOSE_SPX_EXECUTABLE,
    runCapture: async (_file, args) => {
      recorded.push(args);
      return { ok: true, stdout: JSON.stringify({ doing: [] }) };
    },
  }).probe();

  expect(recorded).toEqual([DIAGNOSE_DOING_SESSION_ARGS]);
}

export async function assertMainCheckoutBranchProbeIgnoresGitEnvironment(): Promise<void> {
  const productDir = join("/in-memory-diagnose", sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix()));
  const repositoryName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
  const mainCheckout = join(productDir, repositoryName);
  const branch = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
  const observedCalls: { readonly cwd?: string; readonly env?: Readonly<Record<string, string | undefined>> }[] = [];
  const git: GitDependencies = {
    execa: async (_file, _args, options) => {
      observedCalls.push({ cwd: options?.cwd, env: options?.env });
      return { exitCode: 0, stdout: `${branch}\n`, stderr: "" };
    },
  };

  const snapshot = await gatherWorktreePoolSnapshot({
    env: {
      [GIT_TEST_ENVIRONMENT_KEYS.DIR]: join(
        productDir,
        sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
      ),
      [GIT_TEST_ENVIRONMENT_KEYS.WORK_TREE]: join(
        productDir,
        sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
      ),
    },
    gatherGitFacts: async () => ({
      worktreeRoot: mainCheckout,
      worktreeRoots: [mainCheckout],
      worktreeListRead: true,
      commonDir: join(productDir, `${repositoryName}${GIT_URL_SUFFIX}`),
      commonDirIsBare: true,
      originUrl: `${repositoryName}${GIT_URL_SUFFIX}`,
    }),
    resolveDefaultBranch: async () => branch,
    git,
    fs: createInMemoryHookFileSystem().claims,
    processTable: createProcessTable({
      host: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host()),
      processes: new Map(),
    }),
  });

  expect({ branch: snapshot.mainCheckoutBranch, read: snapshot.mainCheckoutBranchRead }).toEqual({
    branch,
    read: true,
  });
  expect(observedCalls).toHaveLength(1);
  expect(observedCalls[0]?.cwd).toBe(mainCheckout);
  expect(observedCalls[0]?.env?.[GIT_TEST_ENVIRONMENT_KEYS.DIR]).toBeUndefined();
  expect(observedCalls[0]?.env?.[GIT_TEST_ENVIRONMENT_KEYS.WORK_TREE]).toBeUndefined();
}

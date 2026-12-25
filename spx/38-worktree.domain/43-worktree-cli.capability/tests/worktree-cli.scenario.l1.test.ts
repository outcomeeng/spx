import { basename, join, resolve as resolvePath, sep } from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import {
  claimCommand,
  releaseCommand,
  statusCommand,
  WORKTREE_RELEASE_ERROR,
  WORKTREE_STATUS_ERROR,
  WORKTREE_STATUS_FORMAT,
  WORKTREE_STATUS_RENDER,
} from "@/commands/worktree/index";
import { AGENT_SESSION_ENV, normalizeAgentSessionToken, resolveAgentSessionId } from "@/domains/session/agent-session";
import { AGENT_RUNTIME, AGENT_RUNTIME_DISPLAY_NAME, CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import {
  OCCUPANCY_ERROR,
  OCCUPANCY_STATUS,
  type OccupancyFileSystem,
  writeClaim,
} from "@/domains/worktree/occupancy-store";
import { WORKTREE_RESOLVE_ERROR, type WorktreePathInfo } from "@/domains/worktree/resolve";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { WORKTREE_CLI } from "@/interfaces/cli/worktree";
import type { GitDependencies } from "@/lib/git/root";
import { DETAIL_BRANCH_SEPARATOR, DETAIL_ELBOW, DETAIL_TEE } from "@/lib/styled-output/styled-output";
import { renderTerminalText } from "@/lib/terminal-text/terminal-text";
import { samplePathUnsafeAgentSessionIdentity, SESSION_GENERATOR_ERROR } from "@testing/generators/session/session";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import {
  createInMemoryHookFileSystem,
  type InMemoryHookFileSystem,
} from "@testing/harnesses/hooks/in-memory-claim-store";
import { createSessionGitDeps, SESSION_GIT_DEPS_PATHS, WORKTREE_KIND } from "@testing/harnesses/session/harness";
import {
  claimPoolWorktree,
  createWorktreeListGitDeps,
  runPoolStatus,
  runWorktreeProgram,
  worktreeClaimArgs,
  worktreeJsonStatusArgs,
} from "@testing/harnesses/worktree/cli-program";
import { createInMemoryWorktreePathInfo, createInMemoryWorktreePoolEnv } from "@testing/harnesses/worktree/harness";
import { readClaimOrThrow } from "@testing/harnesses/worktree/occupancy-fs-wrapper";
import { createProcessTable, type ProcessTableEntry } from "@testing/harnesses/worktree/process-table";

function expectedRunningJsonStatus(
  claimName: string,
  holder: { readonly pid: number; readonly host: string },
  session: string,
) {
  return { status: OCCUPANCY_STATUS.RUNNING, worktree: claimName, pid: holder.pid, session, host: holder.host };
}

const notGitDeps: GitDependencies = {
  execa: async () => ({ exitCode: 1, stdout: "", stderr: "" }),
};

let inMemoryFiles: InMemoryHookFileSystem;
let inMemoryFs: OccupancyFileSystem;
let inMemoryPathInfo: WorktreePathInfo;

beforeEach(() => {
  inMemoryFiles = createInMemoryHookFileSystem();
  inMemoryFs = inMemoryFiles.claims;
  inMemoryPathInfo = createInMemoryWorktreePathInfo(inMemoryFiles);
});

async function withInMemoryDir(prefix: string, callback: (dir: string) => Promise<void>): Promise<void> {
  const dir = join(sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot()), prefix);
  await inMemoryFiles.writeDirectory(dir);
  await callback(dir);
}

function expectStatusOkText(status: Awaited<ReturnType<typeof statusCommand>>): string {
  expect(status.ok).toBe(true);
  if (!status.ok) throw new Error(renderTerminalText(status.error.text));
  return renderTerminalText(status.value);
}

function expectStatusErrorText(status: Awaited<ReturnType<typeof statusCommand>>): string {
  expect(status.ok).toBe(false);
  if (status.ok) throw new Error(renderTerminalText(status.value));
  return renderTerminalText(status.error.text);
}

function runningStatusFragment(pid: number): string {
  return `${WORKTREE_STATUS_RENDER.RUNNING_FALLBACK_RUNTIME} ${WORKTREE_STATUS_RENDER.RUNNING_WORD} [${pid}]`;
}

async function runMainCheckoutClaim(options: {
  readonly sessionId: string;
  readonly expectedStoredSessionId: string;
}): Promise<void> {
  const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
  const host = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host());
  const startedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
  const claimRandomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
  const [selfPid, agentPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
  const gitDeps = createSessionGitDeps({ worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT });
  const expectedName = worktreeClaimName(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL);
  const table = createProcessTable({
    host,
    processes: new Map<number, ProcessTableEntry>([[agentPid, { startTime: startedAt, alive: true }]]),
  });

  await withInMemoryDir(prefix, async (worktreesDir) => {
    const result = await claimCommand({
      claimRandomBytes,
      cwd: SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL,
      fs: inMemoryFs,
      sessionId: options.sessionId,
      worktreesDir,
      gitDeps,
      processTable: table,
      selfPid,
      env: { [CONTROLLING_PID_ENV]: String(agentPid) },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(await readClaimOrThrow(worktreesDir, expectedName, inMemoryFs)).toEqual({
      sessionId: options.expectedStoredSessionId,
      host,
      pid: agentPid,
      startedAt,
    });
  });
}

async function runMainCheckoutRelease(options: {
  readonly storedSessionId?: string;
  readonly releaseSessionId?: string;
  readonly extraEnv?: Readonly<Record<string, string>>;
  readonly omitControllingPidEnv?: boolean;
}) {
  const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
  const baseRecord = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
  const record = options.storedSessionId === undefined
    ? baseRecord
    : { ...baseRecord, sessionId: options.storedSessionId };
  const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
  const selfPid = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.pid());
  const gitDeps = createSessionGitDeps({ worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT });
  const name = worktreeClaimName(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL);
  const processTable = createProcessTable({
    host: record.host,
    processes: new Map<number, ProcessTableEntry>([[record.pid, { alive: true, startTime: record.startedAt }]]),
  });
  const env: Record<string, string> = {
    ...(options.omitControllingPidEnv ? {} : { [CONTROLLING_PID_ENV]: String(record.pid) }),
    ...options.extraEnv,
  };

  let releaseResult: Awaited<ReturnType<typeof releaseCommand>> | undefined;
  let storedAfter: Awaited<ReturnType<typeof readClaimOrThrow>> | undefined;

  await withInMemoryDir(prefix, async (worktreesDir) => {
    await writeClaim(worktreesDir, name, record, { fs: inMemoryFs, randomBytes });
    releaseResult = await releaseCommand({
      cwd: SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL,
      env,
      fs: inMemoryFs,
      processTable,
      selfPid,
      sessionId: options.releaseSessionId,
      worktreesDir,
      gitDeps,
    });
    storedAfter = await readClaimOrThrow(worktreesDir, name, inMemoryFs);
  });

  if (releaseResult === undefined) throw new Error("release did not run");
  return { record, releaseResult, storedAfter };
}

async function runListUnavailableStatus(options: {
  readonly worktreeName: string;
  readonly commonDirName: string;
  readonly all?: boolean;
  readonly worktrees?: readonly string[];
  readonly format?: (typeof WORKTREE_STATUS_FORMAT)[keyof typeof WORKTREE_STATUS_FORMAT];
  readonly withUnresolvedBasename?: boolean;
}) {
  const worktreeRoot = join("/", options.worktreeName);
  const commonDir = join("/", options.commonDirName);
  return statusCommand({
    all: options.all,
    worktrees: options.worktrees,
    format: options.format,
    cwd: worktreeRoot,
    fs: inMemoryFs,
    gitDeps: createWorktreeListGitDeps({
      worktreeRoot,
      commonDir,
      unresolvedGitPath: options.withUnresolvedBasename ? join(worktreeRoot, options.worktreeName) : undefined,
      listUnavailable: true,
    }),
    processTable: createProcessTable({ host: options.commonDirName, processes: new Map() }),
    pathInfo: inMemoryPathInfo,
  });
}

describe("worktree command handlers", () => {
  it("writes a claim for the running worktree under the resolved scope", async () => {
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    await runMainCheckoutClaim({ sessionId, expectedStoredSessionId: sessionId });
  });

  it("writes a normalized claim for a path-unsafe explicit session id", async () => {
    const rawSessionId = samplePathUnsafeAgentSessionIdentity();
    await runMainCheckoutClaim({
      sessionId: rawSessionId,
      expectedStoredSessionId: normalizeAgentSessionToken(rawSessionId),
    });
  });

  it("reports running with the holder's pid for a live holder, and free for no claim or a dead holder", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());

    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const name = worktreeClaimName(basename(env.worktreePath));
    const deadTable = createProcessTable({ host: holder.host, processes: new Map<number, ProcessTableEntry>() });

    const noClaim = await runPoolStatus(env, { worktrees: [env.worktreePath], format: WORKTREE_STATUS_FORMAT.JSON });
    expect(JSON.parse(expectStatusOkText(noClaim))).toEqual({ worktree: name, status: OCCUPANCY_STATUS.FREE });

    await writeClaim(
      env.worktreesDir,
      name,
      { sessionId, host: holder.host, pid: holder.pid, startedAt: holder.startedAt },
      { fs: env.fs, randomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()) },
    );

    const running = await runPoolStatus(env, { worktrees: [env.worktreePath] });
    expect(expectStatusOkText(running)).toContain(runningStatusFragment(holder.pid));

    const runningJson = await runPoolStatus(env, {
      worktrees: [env.worktreePath],
      format: WORKTREE_STATUS_FORMAT.JSON,
    });
    expect(JSON.parse(expectStatusOkText(runningJson))).toEqual(expectedRunningJsonStatus(name, holder, sessionId));

    const runningNoArg = await runPoolStatus(env);
    expect(expectStatusOkText(runningNoArg)).toContain(runningStatusFragment(holder.pid));

    const free = await runPoolStatus(env, { worktrees: [env.worktreePath], processTable: deadTable });
    expect(free.ok).toBe(true);
    if (!free.ok) throw new Error(renderTerminalText(free.error.text));
    const expectedParent = `${env.container}${sep}`;
    expect(free.value.split("\n")).toEqual([
      expectedParent,
      `  ${DETAIL_ELBOW}${DETAIL_BRANCH_SEPARATOR}${worktreeName}: ${WORKTREE_STATUS_RENDER.FREE}`,
    ]);
  });

  it("rejects a claim for a worktree whose holder is live and leaves that holder unchanged", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const host = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host());
    const [firstStartedAt, secondStartedAt] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctStartTimes());
    const [firstSessionId, secondSessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
    const [firstRandomBytes, secondRandomBytes] = sampleWorktreeTestValue(
      WORKTREE_TEST_GENERATOR.distinctRandomBytes(),
    );
    const [selfPid, firstAgentPid, secondAgentPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids());
    const gitDeps = createSessionGitDeps({ worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT });
    const expectedName = worktreeClaimName(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL);
    const existingRecord = {
      sessionId: firstSessionId,
      host,
      pid: firstAgentPid,
      startedAt: firstStartedAt,
    };
    const table = createProcessTable({
      host,
      processes: new Map<number, ProcessTableEntry>([
        [firstAgentPid, { startTime: firstStartedAt, alive: true }],
        [secondAgentPid, { startTime: secondStartedAt, alive: true }],
      ]),
    });

    await withInMemoryDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, expectedName, existingRecord, {
        fs: inMemoryFs,
        randomBytes: firstRandomBytes,
      });

      const result = await claimCommand({
        claimRandomBytes: secondRandomBytes,
        cwd: SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL,
        fs: inMemoryFs,
        sessionId: secondSessionId,
        worktreesDir,
        gitDeps,
        processTable: table,
        selfPid,
        env: { [CONTROLLING_PID_ENV]: String(secondAgentPid) },
      });

      expect(result).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_HELD });
      expect(await readClaimOrThrow(worktreesDir, expectedName, inMemoryFs)).toEqual(existingRecord);
    });
  });

  it("renders text status as a grouped tree with runtime-qualified running holders", async () => {
    const [firstName, secondName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const runtimeCommand = `/${AGENT_RUNTIME.CODEX}`;

    const env = await createInMemoryWorktreePoolEnv({
      worktreeName: firstName,
      extraWorktreeNames: [secondName],
      holder,
    });
    const firstPath = env.worktree(firstName);
    const secondPath = env.worktree(secondName);
    await writeClaim(
      env.worktreesDir,
      worktreeClaimName(firstPath),
      { sessionId, host: holder.host, pid: holder.pid, startedAt: holder.startedAt },
      { fs: env.fs, randomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()) },
    );

    const status = await runPoolStatus(env, {
      worktrees: [firstPath, secondPath],
      cwd: firstPath,
      processTable: createProcessTable({
        host: holder.host,
        processes: new Map<number, ProcessTableEntry>([
          [holder.pid, { alive: true, command: runtimeCommand, startTime: holder.startedAt }],
        ]),
      }),
    });

    expect(expectStatusOkText(status).split("\n")).toEqual([
      `${env.container}${sep}`,
      `  ${DETAIL_TEE}${DETAIL_BRANCH_SEPARATOR}${firstName}: ${AGENT_RUNTIME_DISPLAY_NAME.codex} ${WORKTREE_STATUS_RENDER.RUNNING_WORD} [${holder.pid}]`,
      `  ${DETAIL_ELBOW}${DETAIL_BRANCH_SEPARATOR}${secondName}: ${WORKTREE_STATUS_RENDER.FREE}`,
    ]);
  });

  it("renders mixed-parent worktrees under slash-suffixed parent headings", async () => {
    const [firstParentName, secondParentName] = sampleWorktreeTestValue(
      WORKTREE_TEST_GENERATOR.distinctWriteTokens(),
    );
    const [firstWorktreeName, secondWorktreeName] = sampleWorktreeTestValue(
      WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames(),
    );
    const commonDirName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.writeToken());
    const tempPrefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());

    await withInMemoryDir(tempPrefix, async (container) => {
      const firstParent = join(container, firstParentName);
      const secondParent = join(container, secondParentName);
      const firstRoot = join(firstParent, firstWorktreeName);
      const secondRoot = join(secondParent, secondWorktreeName);
      await inMemoryFiles.writeDirectory(firstRoot);
      await inMemoryFiles.writeDirectory(secondRoot);

      const status = await statusCommand({
        worktrees: [firstRoot, secondRoot],
        cwd: firstRoot,
        fs: inMemoryFs,
        gitDeps: createWorktreeListGitDeps({
          commonDir: join(container, commonDirName),
          worktreeRoots: [firstRoot, secondRoot],
        }),
        worktreesDir: container,
        processTable: createProcessTable({ host: firstParentName, processes: new Map() }),
        pathInfo: inMemoryPathInfo,
      });

      expect(expectStatusOkText(status).split("\n")).toEqual([
        `${firstParent}${sep}`,
        `  ${DETAIL_ELBOW}${DETAIL_BRANCH_SEPARATOR}${firstWorktreeName}: ${WORKTREE_STATUS_RENDER.FREE}`,
        `${secondParent}${sep}`,
        `  ${DETAIL_ELBOW}${DETAIL_BRANCH_SEPARATOR}${secondWorktreeName}: ${WORKTREE_STATUS_RENDER.FREE}`,
      ]);
    });
  });

  it("reports duplicate resolved status targets once in first-seen order", async () => {
    const [worktreeName, subdir] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const fileName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.writeToken());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());

    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const subdirPath = join(env.worktreePath, subdir);
    const filePath = join(subdirPath, fileName);
    await env.files.writeDirectory(subdirPath);
    await env.files.writeFile(filePath, fileName);

    const status = await runPoolStatus(env, {
      worktrees: [env.worktreePath, filePath, subdirPath],
      format: WORKTREE_STATUS_FORMAT.JSON,
    });

    expect(JSON.parse(expectStatusOkText(status))).toEqual([
      { worktree: worktreeClaimName(env.worktreePath), status: OCCUPANCY_STATUS.FREE },
    ]);
  });

  it("reports every git-observed worktree when all targets are requested", async () => {
    const [firstName, secondName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());

    const env = await createInMemoryWorktreePoolEnv({
      worktreeName: firstName,
      extraWorktreeNames: [secondName],
      holder,
    });
    const firstPath = env.worktree(firstName);
    const secondPath = env.worktree(secondName);
    const firstClaimName = worktreeClaimName(firstPath);
    const secondClaimName = worktreeClaimName(secondPath);

    await writeClaim(
      env.worktreesDir,
      firstClaimName,
      { sessionId, host: holder.host, pid: holder.pid, startedAt: holder.startedAt },
      { fs: env.fs, randomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()) },
    );

    const status = await runPoolStatus(env, {
      all: true,
      cwd: firstPath,
      gitDeps: createWorktreeListGitDeps({
        worktreeRoot: firstPath,
        commonDir: env.container,
        worktreeRoots: [secondPath, firstPath],
      }),
      format: WORKTREE_STATUS_FORMAT.JSON,
    });

    expect(JSON.parse(expectStatusOkText(status))).toEqual([
      { worktree: secondClaimName, status: OCCUPANCY_STATUS.FREE },
      expectedRunningJsonStatus(firstClaimName, holder, sessionId),
    ]);
  });

  it("reports the established non-worktree diagnostic when all targets are requested outside git", async () => {
    const cwd = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());

    const status = await statusCommand({
      all: true,
      cwd,
      fs: inMemoryFs,
      gitDeps: notGitDeps,
      processTable: createProcessTable({ host: cwd, processes: new Map() }),
      pathInfo: inMemoryPathInfo,
    });

    expect(expectStatusErrorText(status)).toBe(`${WORKTREE_RESOLVE_ERROR.NOT_A_WORKTREE}: ${cwd}`);
  });

  it("reports worktree-list unavailability when all targets are requested inside git and list fails", async () => {
    const [worktreeName, commonDirName] = sampleWorktreeTestValue(
      WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames(),
    );
    const status = await runListUnavailableStatus({ worktreeName, commonDirName, all: true });
    expect(expectStatusErrorText(status)).toBe(WORKTREE_RESOLVE_ERROR.WORKTREE_LIST_UNAVAILABLE);
  });

  it("reports worktree-list unavailability when bare-basename fallback cannot list worktrees", async () => {
    const [worktreeName, commonDirName] = sampleWorktreeTestValue(
      WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames(),
    );
    const status = await runListUnavailableStatus({
      worktreeName,
      commonDirName,
      worktrees: [worktreeName],
      withUnresolvedBasename: true,
    });
    expect(expectStatusErrorText(status)).toBe(WORKTREE_RESOLVE_ERROR.WORKTREE_LIST_UNAVAILABLE);
  });

  it("reports resolved targets when another target cannot read the worktree list", async () => {
    const [worktreeName, commonDirName] = sampleWorktreeTestValue(
      WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames(),
    );
    const worktreeRoot = join("/", worktreeName);
    const status = await runListUnavailableStatus({
      worktreeName,
      commonDirName,
      worktrees: [worktreeRoot, worktreeName],
      format: WORKTREE_STATUS_FORMAT.JSON,
      withUnresolvedBasename: true,
    });
    expect(JSON.parse(expectStatusOkText(status))).toEqual([{
      worktree: worktreeClaimName(worktreeRoot),
      status: OCCUPANCY_STATUS.FREE,
    }]);
  });

  it("rejects combining all targets with explicit worktree operands", async () => {
    const [worktreeName, otherWorktreeName] = sampleWorktreeTestValue(
      WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames(),
    );

    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const result = await runPoolStatus(env, {
      all: true,
      worktrees: [env.worktreePath, otherWorktreeName],
      worktreesDir: undefined,
      processTable: createProcessTable({ host: otherWorktreeName, processes: new Map() }),
    });

    expect(expectStatusErrorText(result)).toBe(WORKTREE_STATUS_ERROR.ALL_WITH_EXPLICIT_TARGETS);
  });

  it("removes the running worktree's claim", async () => {
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const { releaseResult, storedAfter } = await runMainCheckoutRelease({
      storedSessionId: sessionId,
      releaseSessionId: sessionId,
    });
    expect(releaseResult.ok).toBe(true);
    expect(storedAfter).toBeUndefined();
  });

  it("removes a claim recorded with the normalized environment session id", async () => {
    const rawSessionId = samplePathUnsafeAgentSessionIdentity();
    const normalizedSessionId = resolveAgentSessionId({ [AGENT_SESSION_ENV.CODEX_THREAD_ID]: rawSessionId });
    if (normalizedSessionId === undefined) throw new Error(SESSION_GENERATOR_ERROR.EMPTY_IDENTITY_SAMPLE);

    const { releaseResult, storedAfter } = await runMainCheckoutRelease({
      storedSessionId: normalizedSessionId,
      extraEnv: { [AGENT_SESSION_ENV.CODEX_THREAD_ID]: rawSessionId },
    });
    expect(releaseResult.ok).toBe(true);
    expect(storedAfter).toBeUndefined();
  });

  it("shares a relative worktrees-dir scope across claim, status, and release", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const claimRandomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const relativeWorktreesDir = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());

    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const name = worktreeClaimName(basename(env.worktreePath));
    const resolvedWorktreesDir = resolvePath(env.worktreePath, relativeWorktreesDir);

    const claim = await claimPoolWorktree(env, { claimRandomBytes, sessionId, worktreesDir: relativeWorktreesDir });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);
    expect((await readClaimOrThrow(resolvedWorktreesDir, name, env.fs))?.sessionId).toBe(sessionId);

    const status = await runPoolStatus(env, { worktreesDir: relativeWorktreesDir });
    expect(expectStatusOkText(status)).toContain(runningStatusFragment(holder.pid));

    const release = await releaseCommand({
      cwd: env.worktreePath,
      env: { [CONTROLLING_PID_ENV]: String(holder.pid) },
      fs: env.fs,
      gitDeps: env.gitDeps,
      processTable: env.processTable,
      selfPid: holder.pid,
      sessionId,
      worktreesDir: relativeWorktreesDir,
    });
    expect(release.ok).toBe(true);
    if (!release.ok) throw new Error(release.error);
    expect(await readClaimOrThrow(resolvedWorktreesDir, name, env.fs)).toBeUndefined();
  });

  it("removes a claim recorded with the normalized explicit session id", async () => {
    const rawSessionId = samplePathUnsafeAgentSessionIdentity();
    const { releaseResult, storedAfter } = await runMainCheckoutRelease({
      storedSessionId: normalizeAgentSessionToken(rawSessionId),
      releaseSessionId: rawSessionId,
    });
    expect(releaseResult.ok).toBe(true);
    expect(storedAfter).toBeUndefined();
  });

  it("removes a claim held by a live controlling process other than the caller's when released by its session id", async () => {
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const { releaseResult, storedAfter } = await runMainCheckoutRelease({
      storedSessionId: sessionId,
      releaseSessionId: sessionId,
      omitControllingPidEnv: true,
    });
    expect(releaseResult.ok).toBe(true);
    expect(storedAfter).toBeUndefined();
  });

  it("refuses to remove a running worktree claim owned by a different session", async () => {
    const [ownerSessionId, otherSessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
    const { record, releaseResult, storedAfter } = await runMainCheckoutRelease({
      storedSessionId: ownerSessionId,
      releaseSessionId: otherSessionId,
    });
    expect(releaseResult).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_RELEASE_NOT_OWNER });
    expect(storedAfter).toEqual(record);
  });

  it("refuses release when no session identity resolves", async () => {
    const selfPid = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.pid());
    const gitDeps = createSessionGitDeps({ worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT });
    const processTable = createProcessTable({
      host: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host()),
      processes: new Map<number, ProcessTableEntry>(),
    });

    const result = await releaseCommand({
      cwd: SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL,
      env: {},
      fs: inMemoryFs,
      processTable,
      selfPid,
      gitDeps,
    });

    expect(result).toEqual({ ok: false, error: WORKTREE_RELEASE_ERROR.SESSION_UNRESOLVED });
  });

  it("reports the current worktree's occupancy when no worktree argument is given", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const claimRandomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());

    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const claim = await claimPoolWorktree(env, { claimRandomBytes, sessionId });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);

    const status = await runPoolStatus(env);
    expect(expectStatusOkText(status)).toContain(runningStatusFragment(holder.pid));
  });

  it("resolves the claim scope from the target worktree, not the caller's directory", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const claimRandomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const callerPrefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });

    // Claim from the worktree with no explicit scope, so the claim is written
    // under the worktree's own git-common-dir `.spx/worktrees`.
    const claim = await claimPoolWorktree(env, { claimRandomBytes, sessionId, worktreesDir: undefined });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);

    const callerDir = join(sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot()), callerPrefix);
    await env.files.writeDirectory(callerDir);

    const status = await runPoolStatus(env, {
      worktrees: [env.worktreePath],
      cwd: callerDir,
      worktreesDir: undefined,
    });
    expect(expectStatusOkText(status)).toContain(runningStatusFragment(holder.pid));
  });

  it("reports a claimed pool worktree's occupancy across path forms through the CLI program and exits non-zero for a non-worktree path", async () => {
    const [worktreeName, absentName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const subdir = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const subdirPath = join(env.worktreePath, subdir);
    await env.files.writeDirectory(subdirPath);

    const claim = await runWorktreeProgram(env, worktreeClaimArgs(sessionId, env.worktreesDir), env.worktreePath);
    expect(claim.exitCode).toBe(0);

    const expected = expectedRunningJsonStatus(worktreeClaimName(env.worktreePath), holder, sessionId);
    const targetSets: readonly (readonly string[])[] = [[], [env.worktreePath], [subdirPath]];
    for (const targets of targetSets) {
      const status = await runWorktreeProgram(env, worktreeJsonStatusArgs(env.worktreesDir, targets), env.worktreePath);
      expect(status.exitCode).toBe(0);
      expect(JSON.parse(status.stdout)).toEqual(expected);
    }

    const nonWorktree = await runWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        join(env.container, absentName),
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      env.worktreePath,
    );
    expect(nonWorktree.exitCode).not.toBe(0);
  });

  it("formats multi-target status --format json, deduplicates resolved roots, and keeps an array when one candidate resolves", async () => {
    const [firstName, secondName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const subdir = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const absentName = `${firstName}-${secondName}`;
    const fileName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.writeToken());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const env = await createInMemoryWorktreePoolEnv({
      worktreeName: firstName,
      extraWorktreeNames: [secondName],
      holder,
    });
    const firstPath = env.worktree(firstName);
    const secondPath = env.worktree(secondName);
    const subdirPath = join(firstPath, subdir);
    const filePath = join(subdirPath, fileName);
    await env.files.writeDirectory(subdirPath);
    await env.files.writeFile(filePath, fileName);

    const firstFree = { status: OCCUPANCY_STATUS.FREE, worktree: worktreeClaimName(firstPath) };
    const secondFree = { status: OCCUPANCY_STATUS.FREE, worktree: worktreeClaimName(secondPath) };
    const cases: readonly { readonly targets: readonly string[]; readonly expected: readonly unknown[] }[] = [
      { targets: [firstPath, secondPath], expected: [firstFree, secondFree] },
      { targets: [firstPath, filePath], expected: [firstFree] },
      { targets: [firstPath, join(env.container, absentName)], expected: [firstFree] },
    ];

    for (const { targets, expected } of cases) {
      const result = await runWorktreeProgram(env, worktreeJsonStatusArgs(env.worktreesDir, targets), env.container);
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual(expected);
    }
  });

  it("writes a JSON array for status --all on a one-worktree pool and reads a dead holder claim as free", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const startedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const [deadPid] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPids()).filter(
      (candidate) => candidate !== holder.pid,
    );
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const claimName = worktreeClaimName(env.worktreePath);

    const written = await writeClaim(
      env.worktreesDir,
      claimName,
      { sessionId, host: holder.host, pid: deadPid, startedAt },
      { fs: env.fs, randomBytes },
    );
    expect(written.ok).toBe(true);

    const singleStatus = await runWorktreeProgram(
      env,
      worktreeJsonStatusArgs(env.worktreesDir, ["."]),
      env.worktreePath,
    );
    expect(singleStatus.exitCode).toBe(0);
    expect(JSON.parse(singleStatus.stdout)).toEqual({ status: OCCUPANCY_STATUS.FREE, worktree: claimName });

    const allStatus = await runWorktreeProgram(
      env,
      worktreeJsonStatusArgs(env.worktreesDir, [WORKTREE_CLI.ALL_FLAG]),
      env.worktreePath,
    );
    expect(allStatus.exitCode).toBe(0);
    expect(JSON.parse(allStatus.stdout)).toEqual([{ status: OCCUPANCY_STATUS.FREE, worktree: claimName }]);
  });
});

import { basename, isAbsolute, join, relative, resolve as resolvePath, sep } from "node:path";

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
  readClaim,
  writeClaim,
} from "@/domains/worktree/occupancy-store";
import { WORKTREE_RESOLVE_ERROR, type WorktreePathInfo } from "@/domains/worktree/resolve";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { createWorktreeDomain, WORKTREE_CLI } from "@/interfaces/cli/worktree";
import {
  GIT_COMMON_DIR_ARGS,
  GIT_CORE_BARE_ARGS,
  GIT_CORE_BARE_TRUE,
  GIT_REMOTE_GET_URL_ORIGIN_ARGS,
  GIT_SHOW_TOPLEVEL_ARGS,
  GIT_WORKTREE_LIST_PORCELAIN_ARGS,
  GIT_WORKTREE_PORCELAIN_ROOT_PREFIX,
  type GitDependencies,
} from "@/lib/git/root";
import { DETAIL_BRANCH_SEPARATOR, DETAIL_ELBOW, DETAIL_TEE } from "@/lib/styled-output/styled-output";
import { renderTerminalText } from "@/lib/terminal-text/terminal-text";
import { samplePathUnsafeAgentSessionIdentity, SESSION_GENERATOR_ERROR } from "@testing/generators/session/session";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { gitArgsEqual } from "@testing/harnesses/git-test-vocabulary";
import {
  createInMemoryHookFileSystem,
  type InMemoryHookFileSystem,
} from "@testing/harnesses/hooks/in-memory-claim-store";
import { createSessionGitDeps, SESSION_GIT_DEPS_PATHS, WORKTREE_KIND } from "@testing/harnesses/session/harness";
import {
  createInMemoryWorktreePathInfo,
  createInMemoryWorktreePoolEnv,
  type InMemoryWorktreePoolEnv,
} from "@testing/harnesses/worktree/harness";
import { createProcessTable, type ProcessTableEntry } from "@testing/harnesses/worktree/process-table";

function expectedRunningJsonStatus(
  claimName: string,
  holder: { readonly pid: number; readonly host: string },
  session: string,
) {
  return { status: OCCUPANCY_STATUS.RUNNING, worktree: claimName, pid: holder.pid, session, host: holder.host };
}

function worktreeListDeps(options: {
  readonly worktreeRoot: string;
  readonly commonDir: string;
  readonly worktreeRoots: readonly string[];
}): GitDependencies {
  return {
    execa: async (_command, args) => {
      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) {
        return { exitCode: 0, stdout: options.worktreeRoot, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_COMMON_DIR_ARGS)) {
        return { exitCode: 0, stdout: options.commonDir, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_REMOTE_GET_URL_ORIGIN_ARGS)) {
        return { exitCode: 1, stdout: "", stderr: "" };
      }
      if (gitArgsEqual(args, GIT_WORKTREE_LIST_PORCELAIN_ARGS)) {
        return {
          exitCode: 0,
          stdout: options.worktreeRoots.map((root) => `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${root}`).join("\n\n"),
          stderr: "",
        };
      }
      if (gitArgsEqual(args, GIT_CORE_BARE_ARGS)) {
        return { exitCode: 0, stdout: GIT_CORE_BARE_TRUE, stderr: "" };
      }
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
}

function pathAwareWorktreeListDeps(options: {
  readonly commonDir: string;
  readonly worktreeRoots: readonly string[];
}): GitDependencies {
  return {
    execa: async (_command, args, commandOptions) => {
      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) {
        const cwd = String(commandOptions?.cwd ?? options.worktreeRoots[0]);
        const worktreeRoot = options.worktreeRoots.find((root) => isPathInsideOrEqual(root, cwd));
        return worktreeRoot === undefined
          ? { exitCode: 1, stdout: "", stderr: "" }
          : { exitCode: 0, stdout: worktreeRoot, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_COMMON_DIR_ARGS)) {
        return { exitCode: 0, stdout: options.commonDir, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_REMOTE_GET_URL_ORIGIN_ARGS)) {
        return { exitCode: 1, stdout: "", stderr: "" };
      }
      if (gitArgsEqual(args, GIT_WORKTREE_LIST_PORCELAIN_ARGS)) {
        return {
          exitCode: 0,
          stdout: options.worktreeRoots.map((root) => `${GIT_WORKTREE_PORCELAIN_ROOT_PREFIX}${root}`).join("\n\n"),
          stderr: "",
        };
      }
      if (gitArgsEqual(args, GIT_CORE_BARE_ARGS)) {
        return { exitCode: 0, stdout: GIT_CORE_BARE_TRUE, stderr: "" };
      }
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
}

function isPathInsideOrEqual(root: string, candidate: string): boolean {
  const relativePath = relative(root, candidate);
  return relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath));
}

function worktreeListUnavailableDeps(options: {
  readonly worktreeRoot: string;
  readonly commonDir: string;
  readonly unresolvedGitPath?: string;
}): GitDependencies {
  return {
    execa: async (_command, args, commandOptions) => {
      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) {
        if (commandOptions?.cwd === options.unresolvedGitPath) {
          return { exitCode: 1, stdout: "", stderr: "" };
        }
        return { exitCode: 0, stdout: options.worktreeRoot, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_COMMON_DIR_ARGS)) {
        return { exitCode: 0, stdout: options.commonDir, stderr: "" };
      }
      if (gitArgsEqual(args, GIT_REMOTE_GET_URL_ORIGIN_ARGS)) {
        return { exitCode: 1, stdout: "", stderr: "" };
      }
      if (gitArgsEqual(args, GIT_WORKTREE_LIST_PORCELAIN_ARGS)) {
        return { exitCode: 1, stdout: "", stderr: "" };
      }
      if (gitArgsEqual(args, GIT_CORE_BARE_ARGS)) {
        return { exitCode: 0, stdout: GIT_CORE_BARE_TRUE, stderr: "" };
      }
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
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

class ProgramExit extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

async function runWorktreeProgram(
  env: InMemoryWorktreePoolEnv,
  args: readonly string[],
  cwd: string,
): Promise<{ readonly stdout: string; readonly stderr: string; readonly exitCode: number }> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode = 0;

  const program = createCliProgram({
    domains: [
      createWorktreeDomain({
        fs: env.fs,
        gitDeps: env.gitDeps,
        pathInfo: env.pathInfo,
        processTable: env.processTable,
        env: { [CONTROLLING_PID_ENV]: String(env.holder.pid) },
        selfPid: env.holder.pid,
      }),
    ],
    processCwd: () => cwd,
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

describe("worktree command handlers", () => {
  it("writes a claim for the running worktree under the resolved scope", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const host = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host());
    const startedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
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
        sessionId,
        worktreesDir,
        gitDeps,
        processTable: table,
        selfPid,
        env: { [CONTROLLING_PID_ENV]: String(agentPid) },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);

      const claim = await readClaim(worktreesDir, expectedName, { fs: inMemoryFs });
      expect(claim.ok).toBe(true);
      if (!claim.ok) throw new Error(claim.error);
      expect(claim.value).toEqual({ sessionId, host, pid: agentPid, startedAt });
    });
  });

  it("writes a normalized claim for a path-unsafe explicit session id", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const host = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.host());
    const startedAt = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.startTime());
    const rawSessionId = samplePathUnsafeAgentSessionIdentity();
    const normalizedSessionId = normalizeAgentSessionToken(rawSessionId);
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
        sessionId: rawSessionId,
        worktreesDir,
        gitDeps,
        processTable: table,
        selfPid,
        env: { [CONTROLLING_PID_ENV]: String(agentPid) },
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);

      const claim = await readClaim(worktreesDir, expectedName, { fs: inMemoryFs });
      expect(claim.ok).toBe(true);
      if (!claim.ok) throw new Error(claim.error);
      expect(claim.value).toEqual({ sessionId: normalizedSessionId, host, pid: agentPid, startedAt });
    });
  });

  it("reports running with the holder's pid for a live holder, and free for no claim or a dead holder", async () => {
    const worktreeName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());

    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const name = worktreeClaimName(basename(env.worktreePath));
    const deadTable = createProcessTable({ host: holder.host, processes: new Map<number, ProcessTableEntry>() });

    const noClaim = await statusCommand({
      worktrees: [env.worktreePath],
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      format: WORKTREE_STATUS_FORMAT.JSON,
      pathInfo: env.pathInfo,
    });
    expect(noClaim.ok).toBe(true);
    if (!noClaim.ok) throw new Error(renderTerminalText(noClaim.error.text));
    expect(JSON.parse(renderTerminalText(noClaim.value))).toEqual({ worktree: name, status: OCCUPANCY_STATUS.FREE });

    await writeClaim(
      env.worktreesDir,
      name,
      {
        sessionId,
        host: holder.host,
        pid: holder.pid,
        startedAt: holder.startedAt,
      },
      { fs: env.fs, randomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()) },
    );

    const running = await statusCommand({
      worktrees: [env.worktreePath],
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      pathInfo: env.pathInfo,
    });
    expect(running.ok).toBe(true);
    if (!running.ok) throw new Error(renderTerminalText(running.error.text));
    expect(renderTerminalText(running.value)).toContain(
      `${WORKTREE_STATUS_RENDER.RUNNING_FALLBACK_RUNTIME} ${WORKTREE_STATUS_RENDER.RUNNING_WORD} [${holder.pid}]`,
    );

    const runningJson = await statusCommand({
      worktrees: [env.worktreePath],
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      format: WORKTREE_STATUS_FORMAT.JSON,
      pathInfo: env.pathInfo,
    });
    expect(runningJson.ok).toBe(true);
    if (!runningJson.ok) throw new Error(renderTerminalText(runningJson.error.text));
    expect(JSON.parse(renderTerminalText(runningJson.value))).toEqual(
      expectedRunningJsonStatus(name, holder, sessionId),
    );

    const runningNoArg = await statusCommand({
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      pathInfo: env.pathInfo,
    });
    expect(runningNoArg.ok).toBe(true);
    if (!runningNoArg.ok) throw new Error(renderTerminalText(runningNoArg.error.text));
    expect(renderTerminalText(runningNoArg.value)).toContain(
      `${WORKTREE_STATUS_RENDER.RUNNING_FALLBACK_RUNTIME} ${WORKTREE_STATUS_RENDER.RUNNING_WORD} [${holder.pid}]`,
    );

    const free = await statusCommand({
      worktrees: [env.worktreePath],
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: deadTable,
      pathInfo: env.pathInfo,
    });
    expect(free.ok).toBe(true);
    if (!free.ok) throw new Error(renderTerminalText(free.error.text));
    const expectedParent = `${env.container}${sep}`;
    const freeLines = free.value.split("\n");
    expect(freeLines).toEqual([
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
      const claim = await readClaim(worktreesDir, expectedName, { fs: inMemoryFs });
      expect(claim.ok).toBe(true);
      if (!claim.ok) throw new Error(claim.error);
      expect(claim.value).toEqual(existingRecord);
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
      {
        sessionId,
        host: holder.host,
        pid: holder.pid,
        startedAt: holder.startedAt,
      },
      {
        fs: env.fs,
        randomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()),
      },
    );

    const status = await statusCommand({
      worktrees: [firstPath, secondPath],
      cwd: firstPath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: createProcessTable({
        host: holder.host,
        processes: new Map<number, ProcessTableEntry>([
          [holder.pid, { alive: true, command: runtimeCommand, startTime: holder.startedAt }],
        ]),
      }),
      pathInfo: env.pathInfo,
    });

    expect(status.ok).toBe(true);
    if (!status.ok) throw new Error(renderTerminalText(status.error.text));
    const expectedParent = `${env.container}${sep}`;
    const lines = renderTerminalText(status.value).split("\n");
    expect(lines).toEqual([
      expectedParent,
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
        gitDeps: pathAwareWorktreeListDeps({
          commonDir: join(container, commonDirName),
          worktreeRoots: [firstRoot, secondRoot],
        }),
        worktreesDir: container,
        processTable: createProcessTable({ host: firstParentName, processes: new Map() }),
        pathInfo: inMemoryPathInfo,
      });

      expect(status.ok).toBe(true);
      if (!status.ok) throw new Error(renderTerminalText(status.error.text));
      const lines = renderTerminalText(status.value).split("\n");
      expect(lines).toEqual([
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

    const status = await statusCommand({
      worktrees: [env.worktreePath, filePath, subdirPath],
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      format: WORKTREE_STATUS_FORMAT.JSON,
      pathInfo: env.pathInfo,
    });

    expect(status.ok).toBe(true);
    if (!status.ok) throw new Error(renderTerminalText(status.error.text));
    expect(JSON.parse(renderTerminalText(status.value))).toEqual([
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
      {
        sessionId,
        host: holder.host,
        pid: holder.pid,
        startedAt: holder.startedAt,
      },
      {
        fs: env.fs,
        randomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()),
      },
    );

    const status = await statusCommand({
      all: true,
      cwd: firstPath,
      fs: env.fs,
      gitDeps: worktreeListDeps({
        worktreeRoot: firstPath,
        commonDir: env.container,
        worktreeRoots: [secondPath, firstPath],
      }),
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      format: WORKTREE_STATUS_FORMAT.JSON,
      pathInfo: env.pathInfo,
    });

    expect(status.ok).toBe(true);
    if (!status.ok) throw new Error(renderTerminalText(status.error.text));
    expect(JSON.parse(renderTerminalText(status.value))).toEqual([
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

    expect(status.ok).toBe(false);
    if (status.ok) throw new Error(renderTerminalText(status.value));
    expect(renderTerminalText(status.error.text)).toBe(`${WORKTREE_RESOLVE_ERROR.NOT_A_WORKTREE}: ${cwd}`);
  });

  it("reports worktree-list unavailability when all targets are requested inside git and list fails", async () => {
    const [worktreeName, commonDirName] = sampleWorktreeTestValue(
      WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames(),
    );
    const worktreeRoot = join("/", worktreeName);
    const commonDir = join("/", commonDirName);

    const status = await statusCommand({
      all: true,
      cwd: worktreeRoot,
      fs: inMemoryFs,
      gitDeps: worktreeListUnavailableDeps({ worktreeRoot, commonDir }),
      processTable: createProcessTable({ host: worktreeName, processes: new Map() }),
      pathInfo: inMemoryPathInfo,
    });

    expect(status.ok).toBe(false);
    if (status.ok) throw new Error(renderTerminalText(status.value));
    expect(renderTerminalText(status.error.text)).toBe(WORKTREE_RESOLVE_ERROR.WORKTREE_LIST_UNAVAILABLE);
  });

  it("reports worktree-list unavailability when bare-basename fallback cannot list worktrees", async () => {
    const [worktreeName, commonDirName] = sampleWorktreeTestValue(
      WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames(),
    );
    const worktreeRoot = join("/", worktreeName);
    const commonDir = join("/", commonDirName);

    const status = await statusCommand({
      worktrees: [worktreeName],
      cwd: worktreeRoot,
      fs: inMemoryFs,
      gitDeps: worktreeListUnavailableDeps({
        worktreeRoot,
        commonDir,
        unresolvedGitPath: join(worktreeRoot, worktreeName),
      }),
      processTable: createProcessTable({ host: commonDirName, processes: new Map() }),
      pathInfo: inMemoryPathInfo,
    });

    expect(status.ok).toBe(false);
    if (status.ok) throw new Error(renderTerminalText(status.value));
    expect(renderTerminalText(status.error.text)).toBe(WORKTREE_RESOLVE_ERROR.WORKTREE_LIST_UNAVAILABLE);
  });

  it("reports resolved targets when another target cannot read the worktree list", async () => {
    const [worktreeName, commonDirName] = sampleWorktreeTestValue(
      WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames(),
    );
    const worktreeRoot = join("/", worktreeName);
    const commonDir = join("/", commonDirName);

    const status = await statusCommand({
      worktrees: [worktreeRoot, worktreeName],
      cwd: worktreeRoot,
      format: WORKTREE_STATUS_FORMAT.JSON,
      fs: inMemoryFs,
      gitDeps: worktreeListUnavailableDeps({
        worktreeRoot,
        commonDir,
        unresolvedGitPath: join(worktreeRoot, worktreeName),
      }),
      processTable: createProcessTable({ host: commonDirName, processes: new Map() }),
      pathInfo: inMemoryPathInfo,
    });

    expect(status.ok).toBe(true);
    if (!status.ok) throw new Error(renderTerminalText(status.error.text));
    expect(JSON.parse(renderTerminalText(status.value))).toEqual([{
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
    const result = await statusCommand({
      all: true,
      worktrees: [env.worktreePath, otherWorktreeName],
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      processTable: createProcessTable({ host: otherWorktreeName, processes: new Map() }),
      pathInfo: env.pathInfo,
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error(renderTerminalText(result.value));
    expect(renderTerminalText(result.error.text)).toBe(WORKTREE_STATUS_ERROR.ALL_WITH_EXPLICIT_TARGETS);
  });

  it("removes the running worktree's claim", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const record = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const selfPid = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.pid());
    const gitDeps = createSessionGitDeps({ worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT });
    const name = worktreeClaimName(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL);
    const processTable = createProcessTable({
      host: record.host,
      processes: new Map<number, ProcessTableEntry>([[record.pid, { alive: true, startTime: record.startedAt }]]),
    });

    await withInMemoryDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: inMemoryFs, randomBytes });

      const result = await releaseCommand({
        cwd: SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL,
        env: { [CONTROLLING_PID_ENV]: String(record.pid) },
        fs: inMemoryFs,
        processTable,
        selfPid,
        sessionId: record.sessionId,
        worktreesDir,
        gitDeps,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);

      const after = await readClaim(worktreesDir, name, { fs: inMemoryFs });
      expect(after.ok).toBe(true);
      if (!after.ok) throw new Error(after.error);
      expect(after.value).toBeUndefined();
    });
  });

  it("removes a claim recorded with the normalized environment session id", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const rawSessionId = samplePathUnsafeAgentSessionIdentity();
    const normalizedSessionId = resolveAgentSessionId({ [AGENT_SESSION_ENV.CODEX_THREAD_ID]: rawSessionId });
    if (normalizedSessionId === undefined) throw new Error(SESSION_GENERATOR_ERROR.EMPTY_IDENTITY_SAMPLE);
    const record = {
      ...sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord()),
      sessionId: normalizedSessionId,
    };
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const selfPid = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.pid());
    const gitDeps = createSessionGitDeps({ worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT });
    const name = worktreeClaimName(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL);
    const processTable = createProcessTable({
      host: record.host,
      processes: new Map<number, ProcessTableEntry>([[record.pid, { alive: true, startTime: record.startedAt }]]),
    });

    await withInMemoryDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: inMemoryFs, randomBytes });

      const result = await releaseCommand({
        cwd: SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL,
        env: {
          [AGENT_SESSION_ENV.CODEX_THREAD_ID]: rawSessionId,
          [CONTROLLING_PID_ENV]: String(record.pid),
        },
        fs: inMemoryFs,
        processTable,
        selfPid,
        worktreesDir,
        gitDeps,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);

      const after = await readClaim(worktreesDir, name, { fs: inMemoryFs });
      expect(after.ok).toBe(true);
      if (!after.ok) throw new Error(after.error);
      expect(after.value).toBeUndefined();
    });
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

    const claim = await claimCommand({
      claimRandomBytes,
      sessionId,
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: relativeWorktreesDir,
      processTable: env.processTable,
      selfPid: holder.pid,
      env: { [CONTROLLING_PID_ENV]: String(holder.pid) },
    });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);

    const written = await readClaim(resolvedWorktreesDir, name, { fs: env.fs });
    expect(written.ok).toBe(true);
    if (!written.ok) throw new Error(written.error);
    expect(written.value?.sessionId).toBe(sessionId);

    const status = await statusCommand({
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: relativeWorktreesDir,
      processTable: env.processTable,
      pathInfo: env.pathInfo,
    });
    expect(status.ok).toBe(true);
    if (!status.ok) throw new Error(renderTerminalText(status.error.text));
    expect(renderTerminalText(status.value)).toContain(
      `${WORKTREE_STATUS_RENDER.RUNNING_FALLBACK_RUNTIME} ${WORKTREE_STATUS_RENDER.RUNNING_WORD} [${holder.pid}]`,
    );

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

    const after = await readClaim(resolvedWorktreesDir, name, { fs: env.fs });
    expect(after.ok).toBe(true);
    if (!after.ok) throw new Error(after.error);
    expect(after.value).toBeUndefined();
  });

  it("removes a claim recorded with the normalized explicit session id", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const rawSessionId = samplePathUnsafeAgentSessionIdentity();
    const normalizedSessionId = normalizeAgentSessionToken(rawSessionId);
    const record = {
      ...sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord()),
      sessionId: normalizedSessionId,
    };
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const selfPid = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.pid());
    const gitDeps = createSessionGitDeps({ worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT });
    const name = worktreeClaimName(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL);
    const processTable = createProcessTable({
      host: record.host,
      processes: new Map<number, ProcessTableEntry>([[record.pid, { alive: true, startTime: record.startedAt }]]),
    });

    await withInMemoryDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: inMemoryFs, randomBytes });

      const result = await releaseCommand({
        cwd: SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL,
        env: { [CONTROLLING_PID_ENV]: String(record.pid) },
        fs: inMemoryFs,
        processTable,
        selfPid,
        sessionId: rawSessionId,
        worktreesDir,
        gitDeps,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);

      const after = await readClaim(worktreesDir, name, { fs: inMemoryFs });
      expect(after.ok).toBe(true);
      if (!after.ok) throw new Error(after.error);
      expect(after.value).toBeUndefined();
    });
  });

  it("removes a claim held by a live controlling process other than the caller's when released by its session id", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const record = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const selfPid = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.pid());
    const gitDeps = createSessionGitDeps({ worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT });
    const name = worktreeClaimName(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL);
    const processTable = createProcessTable({
      host: record.host,
      processes: new Map<number, ProcessTableEntry>([[record.pid, { alive: true, startTime: record.startedAt }]]),
    });

    await withInMemoryDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, record, { fs: inMemoryFs, randomBytes });

      const result = await releaseCommand({
        cwd: SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL,
        env: {},
        fs: inMemoryFs,
        processTable,
        selfPid,
        sessionId: record.sessionId,
        worktreesDir,
        gitDeps,
      });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);

      const after = await readClaim(worktreesDir, name, { fs: inMemoryFs });
      expect(after.ok).toBe(true);
      if (!after.ok) throw new Error(after.error);
      expect(after.value).toBeUndefined();
    });
  });

  it("refuses to remove a running worktree claim owned by a different session", async () => {
    const prefix = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.tempPrefix());
    const record = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.claimRecord());
    const [ownerSessionId, otherSessionId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());
    const ownedRecord = { ...record, sessionId: ownerSessionId };
    const randomBytes = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes());
    const selfPid = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.pid());
    const gitDeps = createSessionGitDeps({ worktreeKind: WORKTREE_KIND.MAIN_CHECKOUT });
    const name = worktreeClaimName(SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL);
    const processTable = createProcessTable({
      host: ownedRecord.host,
      processes: new Map<number, ProcessTableEntry>([
        [ownedRecord.pid, { alive: true, startTime: ownedRecord.startedAt }],
      ]),
    });

    await withInMemoryDir(prefix, async (worktreesDir) => {
      await writeClaim(worktreesDir, name, ownedRecord, { fs: inMemoryFs, randomBytes });

      const result = await releaseCommand({
        cwd: SESSION_GIT_DEPS_PATHS.MAIN_CHECKOUT_TOPLEVEL,
        env: { [CONTROLLING_PID_ENV]: String(ownedRecord.pid) },
        fs: inMemoryFs,
        processTable,
        selfPid,
        sessionId: otherSessionId,
        worktreesDir,
        gitDeps,
      });
      expect(result).toEqual({ ok: false, error: OCCUPANCY_ERROR.CLAIM_RELEASE_NOT_OWNER });

      const after = await readClaim(worktreesDir, name, { fs: inMemoryFs });
      expect(after.ok).toBe(true);
      if (!after.ok) throw new Error(after.error);
      expect(after.value).toEqual(ownedRecord);
    });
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
    const claim = await claimCommand({
      claimRandomBytes,
      sessionId,
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      selfPid: holder.pid,
      env: { [CONTROLLING_PID_ENV]: String(holder.pid) },
    });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);

    const status = await statusCommand({
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      worktreesDir: env.worktreesDir,
      processTable: env.processTable,
      pathInfo: env.pathInfo,
    });
    expect(status.ok).toBe(true);
    if (!status.ok) throw new Error(renderTerminalText(status.error.text));
    expect(renderTerminalText(status.value)).toContain(
      `${WORKTREE_STATUS_RENDER.RUNNING_FALLBACK_RUNTIME} ${WORKTREE_STATUS_RENDER.RUNNING_WORD} [${holder.pid}]`,
    );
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
    const claim = await claimCommand({
      claimRandomBytes,
      sessionId,
      cwd: env.worktreePath,
      fs: env.fs,
      gitDeps: env.gitDeps,
      processTable: env.processTable,
      selfPid: holder.pid,
      env: { [CONTROLLING_PID_ENV]: String(holder.pid) },
    });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);

    const callerDir = join(sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot()), callerPrefix);
    await env.files.writeDirectory(callerDir);

    const status = await statusCommand({
      worktrees: [env.worktreePath],
      cwd: callerDir,
      fs: env.fs,
      gitDeps: env.gitDeps,
      processTable: env.processTable,
      pathInfo: env.pathInfo,
    });
    expect(status.ok).toBe(true);
    if (!status.ok) throw new Error(renderTerminalText(status.error.text));
    expect(renderTerminalText(status.value)).toContain(
      `${WORKTREE_STATUS_RENDER.RUNNING_FALLBACK_RUNTIME} ${WORKTREE_STATUS_RENDER.RUNNING_WORD} [${holder.pid}]`,
    );
  });

  it("reports a claimed pool worktree's occupancy across path forms through the CLI program and exits non-zero for a non-worktree path", async () => {
    const [worktreeName, absentName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const subdir = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const holder = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolHolder());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const env = await createInMemoryWorktreePoolEnv({ worktreeName, holder });
    const subdirPath = join(env.worktreePath, subdir);
    await env.files.writeDirectory(subdirPath);

    const claim = await runWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.CLAIM,
        WORKTREE_CLI.SESSION_ID_FLAG,
        sessionId,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      env.worktreePath,
    );
    expect(claim.exitCode).toBe(0);

    const expected = expectedRunningJsonStatus(worktreeClaimName(env.worktreePath), holder, sessionId);

    const invocations: readonly (readonly string[])[] = [
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        env.worktreePath,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        subdirPath,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
    ];

    for (const args of invocations) {
      const status = await runWorktreeProgram(env, args, env.worktreePath);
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

    const multi = await runWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
        firstPath,
        secondPath,
      ],
      env.container,
    );
    expect(multi.exitCode).toBe(0);
    expect(JSON.parse(multi.stdout)).toEqual([
      { status: OCCUPANCY_STATUS.FREE, worktree: worktreeClaimName(firstPath) },
      { status: OCCUPANCY_STATUS.FREE, worktree: worktreeClaimName(secondPath) },
    ]);

    const deduplicated = await runWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
        firstPath,
        filePath,
      ],
      env.container,
    );
    expect(deduplicated.exitCode).toBe(0);
    expect(JSON.parse(deduplicated.stdout)).toEqual([
      { status: OCCUPANCY_STATUS.FREE, worktree: worktreeClaimName(firstPath) },
    ]);

    const oneResolved = await runWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
        firstPath,
        join(env.container, absentName),
      ],
      env.container,
    );
    expect(oneResolved.exitCode).toBe(0);
    expect(JSON.parse(oneResolved.stdout)).toEqual([
      { status: OCCUPANCY_STATUS.FREE, worktree: worktreeClaimName(firstPath) },
    ]);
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
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        ".",
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      env.worktreePath,
    );
    expect(singleStatus.exitCode).toBe(0);
    expect(JSON.parse(singleStatus.stdout)).toEqual({ status: OCCUPANCY_STATUS.FREE, worktree: claimName });

    const allStatus = await runWorktreeProgram(
      env,
      [
        WORKTREE_CLI.COMMAND,
        WORKTREE_CLI.STATUS,
        WORKTREE_CLI.ALL_FLAG,
        WORKTREE_CLI.FORMAT_FLAG,
        WORKTREE_STATUS_FORMAT.JSON,
        WORKTREE_CLI.WORKTREES_DIR_FLAG,
        env.worktreesDir,
      ],
      env.worktreePath,
    );
    expect(allStatus.exitCode).toBe(0);
    expect(JSON.parse(allStatus.stdout)).toEqual([{ status: OCCUPANCY_STATUS.FREE, worktree: claimName }]);
  });
});

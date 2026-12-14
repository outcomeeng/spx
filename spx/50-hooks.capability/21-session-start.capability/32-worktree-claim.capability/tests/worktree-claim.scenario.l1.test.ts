import { basename, isAbsolute, join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  HOOK_ENV_FILE,
  HOOK_SESSION_START_ENV,
  HOOK_SESSION_START_PAYLOAD,
  type HookSessionStartEnv,
} from "@/domains/hooks/session-start";
import { CONTROLLING_PID_ENV, CONTROLLING_PROCESS_ERROR } from "@/domains/worktree/controlling-process";
import { readClaim } from "@/domains/worktree/occupancy-store";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { runSessionStartHook } from "@/interfaces/hooks/session-start";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import {
  createInMemoryWorktreePool,
  type InMemoryWorktreePool,
} from "@testing/harnesses/hooks/in-memory-worktree-pool";

interface SessionStartHookScenarioInput {
  readonly content: string;
  readonly env: HookSessionStartEnv;
  readonly envFile?: string;
  readonly worktreesDir?: string;
}

function hookContent(env: InMemoryWorktreePool, sessionId?: string): string {
  return JSON.stringify({
    ...(sessionId === undefined ? {} : { [HOOK_SESSION_START_PAYLOAD.SESSION_ID]: sessionId }),
    [HOOK_SESSION_START_PAYLOAD.CWD]: env.worktreePath,
  });
}

function hookEnvFilePath(env: InMemoryWorktreePool, envFileName: string): string {
  return join(env.container, envFileName);
}

function hookEnvWithHolder(
  env: InMemoryWorktreePool,
  envFile: string,
  overlay: HookSessionStartEnv = {},
): HookSessionStartEnv {
  return {
    [CONTROLLING_PID_ENV]: String(env.holder.pid),
    [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: envFile,
    ...overlay,
  };
}

async function runSessionStartHookScenario(env: InMemoryWorktreePool, input: SessionStartHookScenarioInput) {
  return runSessionStartHook({
    claimRandomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()),
    compactStdout: false,
    content: input.content,
    cwd: env.container,
    envFile: input.envFile ?? input.env[HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE],
    envFileSystem: env.files.envFiles,
    fs: env.files.claims,
    gitDeps: env.gitDeps,
    worktreesDir: input.worktreesDir ?? env.worktreesDir,
    processTable: env.processTable,
    selfPid: env.holder.pid,
    env: input.env,
  });
}

async function readWorktreeClaim(env: InMemoryWorktreePool) {
  return readClaim(env.worktreesDir, worktreeClaimName(basename(env.worktreePath)), { fs: env.files.claims });
}

async function readHookEnvFile(env: InMemoryWorktreePool, envFile: string): Promise<string> {
  return env.files.readText(envFile);
}

async function seedHookEnvFile(env: InMemoryWorktreePool, envFile: string, threadId: string): Promise<string> {
  const existingExport = `${HOOK_ENV_FILE.EXPORT_PREFIX}${HOOK_SESSION_START_ENV.CODEX_THREAD_ID}=${threadId}\n`;
  await env.files.writeFile(envFile, existingExport);
  return existingExport;
}

function expectHookEnvExport(envContent: string, name: string, value: string): void {
  expect(envContent).toContain(`${HOOK_ENV_FILE.EXPORT_PREFIX}${name}=${value}`);
}

function expectNoHookEnvExport(envContent: string, name: string): void {
  expect(envContent).not.toContain(`${HOOK_ENV_FILE.EXPORT_PREFIX}${name}=`);
}

function expectHookEnvUnset(envContent: string, name: string): void {
  expect(envContent).toContain(`${HOOK_ENV_FILE.UNSET_PREFIX}${name}`);
}

describe("hook session-start worktree claim", () => {
  it("writes one claim and exports the claim path from a session-start payload", async () => {
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const envFileName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName());

    const env = await createInMemoryWorktreePool();
    const envFile = hookEnvFilePath(env, envFileName);
    const existingExport = await seedHookEnvFile(env, envFile, sessionId);
    const result = await runSessionStartHookScenario(env, {
      content: hookContent(env, sessionId),
      env: hookEnvWithHolder(env, envFile),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.claimed).toBe(true);
    expect(result.value.claimPath).toBeDefined();
    expect(result.value.diagnostics).toEqual([]);
    expect(result.value.stdout).toHaveLength(0);
    if (result.value.claimPath === undefined) throw new Error("expected claim path");

    const claim = await readWorktreeClaim(env);
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);
    expect(claim.value).toEqual({
      sessionId,
      host: env.holder.host,
      pid: env.holder.pid,
      startedAt: env.holder.startedAt,
    });

    const envContent = await readHookEnvFile(env, envFile);
    expect(envContent.startsWith(existingExport)).toBe(true);
    expectHookEnvExport(envContent, HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID, sessionId);
    expectHookEnvExport(envContent, HOOK_SESSION_START_ENV.CLAUDE_PROJECT_DIR, `'${env.worktreePath}'`);
    expectHookEnvExport(envContent, HOOK_SESSION_START_ENV.PROJECT_DIR, `'${env.worktreePath}'`);
    expectHookEnvExport(envContent, HOOK_SESSION_START_ENV.SPX_WORKTREE_CLAIM_PATH, `'${result.value.claimPath}'`);
  });

  it("exports an absolute claim path from a relative worktrees directory", async () => {
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const envFileName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName());
    const relativeWorktreesDir = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());

    const env = await createInMemoryWorktreePool();
    const envFile = hookEnvFilePath(env, envFileName);
    const result = await runSessionStartHookScenario(env, {
      content: hookContent(env, sessionId),
      env: hookEnvWithHolder(env, envFile),
      worktreesDir: relativeWorktreesDir,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.claimPath).toBeDefined();
    if (result.value.claimPath === undefined) throw new Error("expected claim path");
    expect(isAbsolute(result.value.claimPath)).toBe(true);

    const resolvedWorktreesDir = join(env.worktreePath, relativeWorktreesDir);
    const claim = await readClaim(resolvedWorktreesDir, worktreeClaimName(basename(env.worktreePath)), {
      fs: env.files.claims,
    });
    expect(claim.ok).toBe(true);
    if (!claim.ok) throw new Error(claim.error);
    expect(claim.value?.sessionId).toBe(sessionId);

    const envContent = await readHookEnvFile(env, envFile);
    expectHookEnvExport(envContent, HOOK_SESSION_START_ENV.SPX_WORKTREE_CLAIM_PATH, `'${result.value.claimPath}'`);
  });

  it("writes project exports and clears the claim path when no session identity is available", async () => {
    const envFileName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName());

    const env = await createInMemoryWorktreePool();
    const envFile = hookEnvFilePath(env, envFileName);
    const result = await runSessionStartHookScenario(env, {
      content: hookContent(env),
      env: hookEnvWithHolder(env, envFile),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.claimed).toBe(false);
    expect(result.value.claimPath).toBeUndefined();
    expect(result.value.sessionId).toBeUndefined();

    const envContent = await readHookEnvFile(env, envFile);
    expectHookEnvExport(envContent, HOOK_SESSION_START_ENV.CLAUDE_PROJECT_DIR, `'${env.worktreePath}'`);
    expectHookEnvExport(envContent, HOOK_SESSION_START_ENV.PROJECT_DIR, `'${env.worktreePath}'`);
    expectNoHookEnvExport(envContent, HOOK_SESSION_START_ENV.SPX_WORKTREE_CLAIM_PATH);
    expectHookEnvUnset(envContent, HOOK_SESSION_START_ENV.SPX_WORKTREE_CLAIM_PATH);
  });

  it("degrades and clears the claim path when the claim cannot resolve a holder", async () => {
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    const envFileName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName());

    const env = await createInMemoryWorktreePool();
    const envFile = hookEnvFilePath(env, envFileName);
    const result = await runSessionStartHookScenario(env, {
      content: hookContent(env, sessionId),
      env: {
        [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: envFile,
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.claimed).toBe(false);
    expect(result.value.claimPath).toBeUndefined();
    expect(result.value.diagnostics).toContain(CONTROLLING_PROCESS_ERROR.UNRESOLVED);

    const envContent = await readHookEnvFile(env, envFile);
    expectNoHookEnvExport(envContent, HOOK_SESSION_START_ENV.SPX_WORKTREE_CLAIM_PATH);
    expectHookEnvUnset(envContent, HOOK_SESSION_START_ENV.SPX_WORKTREE_CLAIM_PATH);
  });
});

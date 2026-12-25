import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { COMPACT_MARKER, COMPACT_RECORD_FIELDS, COMPACT_STORE_PATH } from "@/domains/compact";
import { AGENT_SESSION_ENV, resolveAgentSessionId } from "@/domains/session/agent-session";
import { COMPACT_CLI, createCompactDomain } from "@/interfaces/cli/compact";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { GIT_SHOW_TOPLEVEL_ARGS, type GitDependencies } from "@/lib/git/root";
import {
  STATE_STORE_DOMAIN,
  STATE_STORE_SCOPE_PATH,
  STATE_STORE_TEXT_ENCODING,
  type StateStoreFileSystem,
} from "@/lib/state-store";
import { COMPACT_TEST_GENERATOR, sampleCompactTestValue } from "@testing/generators/compact/compact";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { gitArgsEqual } from "@testing/harnesses/git-test-vocabulary";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";

class ImmediateExit extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

interface CompactCliRun {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

function agentSessionEnv(sessionToken: string): Readonly<Record<string, string>> {
  return {
    [AGENT_SESSION_ENV.CLAUDE_SESSION_ID]: sessionToken,
    [AGENT_SESSION_ENV.CODEX_THREAD_ID]: "",
  };
}

function codexAgentSessionEnv(sessionToken: string): Readonly<Record<string, string>> {
  return {
    [AGENT_SESSION_ENV.CLAUDE_SESSION_ID]: "",
    [AGENT_SESSION_ENV.CODEX_THREAD_ID]: sessionToken,
  };
}

function emptyAgentSessionEnv(): Readonly<Record<string, string>> {
  return {
    [AGENT_SESSION_ENV.CLAUDE_SESSION_ID]: "",
    [AGENT_SESSION_ENV.CODEX_THREAD_ID]: "",
  };
}

function compactStashPath(productDir: string, sessionToken: string): string {
  return join(
    productDir,
    STATE_STORE_SCOPE_PATH.SPX_DIR,
    STATE_STORE_SCOPE_PATH.WORKTREE_SCOPE,
    sessionToken,
    STATE_STORE_DOMAIN.COMPACT,
    COMPACT_STORE_PATH.STASH_FILE,
  );
}

function escapedMarker(nodePath: string): string {
  return `${COMPACT_MARKER.CONTEXT} ${COMPACT_MARKER.TARGET_ATTRIBUTE}=${COMPACT_MARKER.ESCAPED_TARGET_QUOTE}${nodePath}${COMPACT_MARKER.ESCAPED_TARGET_QUOTE}`;
}

function unescapedMarker(nodePath: string): string {
  return `${COMPACT_MARKER.CONTEXT} ${COMPACT_MARKER.TARGET_ATTRIBUTE}=${COMPACT_MARKER.UNESCAPED_TARGET_QUOTE}${nodePath}${COMPACT_MARKER.UNESCAPED_TARGET_QUOTE}`;
}

function transcriptJsonl(lines: readonly string[]): string {
  return lines.map((content) => JSON.stringify({ content })).join("\n");
}

function createWorktreeGitDeps(productDir: string): GitDependencies {
  return {
    execa: async (_command, args) => {
      if (gitArgsEqual(args, GIT_SHOW_TOPLEVEL_ARGS)) {
        return { exitCode: 0, stdout: productDir, stderr: "" };
      }
      return { exitCode: 1, stdout: "", stderr: "" };
    },
  };
}

async function runCompactCli(
  args: readonly string[],
  productDir: string,
  env: Readonly<Record<string, string | undefined>>,
  fs: StateStoreFileSystem,
  gitDeps: GitDependencies,
): Promise<CompactCliRun> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode = 0;

  const program = createCliProgram({
    domains: [createCompactDomain({ fs, gitDeps, env })],
    processCwd: () => productDir,
    writeStdout: (output) => stdout.push(output),
    writeStderr: (output) => stderr.push(output),
    setExitCode: (code) => {
      exitCode = code;
    },
    exit: (code) => {
      exitCode = code;
      throw new ImmediateExit(code);
    },
  });

  try {
    await program.parseAsync(args, { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (error) {
    if (!(error instanceof ImmediateExit)) throw error;
  }

  return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
}

async function createInMemoryCompactFixture(): Promise<{
  readonly productDir: string;
  readonly fs: StateStoreFileSystem;
  readonly gitDeps: GitDependencies;
}> {
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const fs = createInMemoryStateStoreFileSystem();
  await fs.mkdir(productDir, { recursive: true });
  return { productDir, fs, gitDeps: createWorktreeGitDeps(productDir) };
}

describe("compact CLI", () => {
  it("stores and retrieves the latest record from the agent-session environment without --session-id", async () => {
    const sessionToken = sampleCompactTestValue(COMPACT_TEST_GENERATOR.sessionToken());
    const [firstNode, latestNode] = sampleCompactTestValue(COMPACT_TEST_GENERATOR.distinctNodePaths());
    const transcriptFileName = sampleCompactTestValue(COMPACT_TEST_GENERATOR.transcriptFileName());
    const { productDir, fs, gitDeps } = await createInMemoryCompactFixture();
    const transcriptPath = join(productDir, transcriptFileName);
    const env = agentSessionEnv(sessionToken);

    await fs.writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(firstNode)]));
    const firstStored = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.storeCommandName, COMPACT_CLI.transcriptFlag, transcriptPath],
      productDir,
      env,
      fs,
      gitDeps,
    );
    expect(firstStored.exitCode).toBe(0);
    expect(firstStored.stdout).toHaveLength(0);
    expect(firstStored.stderr).toHaveLength(0);

    await fs.writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(latestNode)]));
    const latestStored = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.storeCommandName, COMPACT_CLI.transcriptFlag, transcriptPath],
      productDir,
      env,
      fs,
      gitDeps,
    );
    expect(latestStored.exitCode).toBe(0);
    expect(latestStored.stdout).toHaveLength(0);
    expect(latestStored.stderr).toHaveLength(0);

    const retrieved = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName],
      productDir,
      env,
      fs,
      gitDeps,
    );
    expect(retrieved.exitCode).toBe(0);
    expect(retrieved.stderr).toHaveLength(0);
    const expectedRecord = {
      [COMPACT_RECORD_FIELDS.ACTIVE_NODE]: latestNode,
      [COMPACT_RECORD_FIELDS.HAS_FOUNDATION]: true,
    };
    expect(JSON.parse(retrieved.stdout)).toEqual(expectedRecord);
    expect(retrieved.stdout.trim()).toBe(JSON.stringify(expectedRecord));

    const stash = await fs.readFile(compactStashPath(productDir, sessionToken), STATE_STORE_TEXT_ENCODING);
    expect(stash.trim().split(/\r?\n/u)).toHaveLength(2);
  });

  it("stores nothing and exits successfully when the transcript has no foundation marker", async () => {
    const sessionToken = sampleCompactTestValue(COMPACT_TEST_GENERATOR.sessionToken());
    const node = sampleCompactTestValue(COMPACT_TEST_GENERATOR.nodePath());
    const transcriptFileName = sampleCompactTestValue(COMPACT_TEST_GENERATOR.transcriptFileName());
    const { productDir, fs, gitDeps } = await createInMemoryCompactFixture();
    const transcriptPath = join(productDir, transcriptFileName);
    const env = agentSessionEnv(sessionToken);

    await fs.writeFile(transcriptPath, transcriptJsonl([unescapedMarker(node)]));
    const stored = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.storeCommandName, COMPACT_CLI.transcriptFlag, transcriptPath],
      productDir,
      env,
      fs,
      gitDeps,
    );

    expect(stored.exitCode).toBe(0);
    expect(stored.stdout).toHaveLength(0);
    expect(stored.stderr).toHaveLength(0);

    const retrieved = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName],
      productDir,
      env,
      fs,
      gitDeps,
    );
    expect(retrieved.exitCode).toBe(1);
    expect(retrieved.stdout).toHaveLength(0);
    expect(retrieved.stderr).toHaveLength(0);
  });

  it("stores and retrieves records when Codex provides a path-unsafe thread identity", async () => {
    const unsafeSessionToken = sampleCompactTestValue(COMPACT_TEST_GENERATOR.unsafeSessionToken());
    const node = sampleCompactTestValue(COMPACT_TEST_GENERATOR.nodePath());
    const transcriptFileName = sampleCompactTestValue(COMPACT_TEST_GENERATOR.transcriptFileName());
    const env = codexAgentSessionEnv(unsafeSessionToken);
    const resolvedSessionToken = resolveAgentSessionId(env);
    if (resolvedSessionToken === undefined) throw new Error("unsafe Codex session token did not resolve");

    const { productDir, fs, gitDeps } = await createInMemoryCompactFixture();
    const transcriptPath = join(productDir, transcriptFileName);
    await fs.writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(node)]));

    const stored = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.storeCommandName, COMPACT_CLI.transcriptFlag, transcriptPath],
      productDir,
      env,
      fs,
      gitDeps,
    );
    const retrieved = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName],
      productDir,
      env,
      fs,
      gitDeps,
    );

    expect(stored.exitCode).toBe(0);
    expect(stored.stdout).toHaveLength(0);
    expect(retrieved.exitCode).toBe(0);
    const expectedRecord = {
      [COMPACT_RECORD_FIELDS.ACTIVE_NODE]: node,
      [COMPACT_RECORD_FIELDS.HAS_FOUNDATION]: true,
    };
    expect(JSON.parse(retrieved.stdout)).toEqual(expectedRecord);
    expect(retrieved.stdout.trim()).toBe(JSON.stringify(expectedRecord));
    const stash = await fs.readFile(compactStashPath(productDir, resolvedSessionToken), STATE_STORE_TEXT_ENCODING);
    expect(stash).toContain(node);
  });

  it("emits no output and exits non-zero when no compact record exists in memory", async () => {
    const sessionToken = sampleCompactTestValue(COMPACT_TEST_GENERATOR.sessionToken());
    const { productDir, fs, gitDeps } = await createInMemoryCompactFixture();

    const retrieved = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName],
      productDir,
      agentSessionEnv(sessionToken),
      fs,
      gitDeps,
    );

    expect(retrieved.exitCode).toBe(1);
    expect(retrieved.stdout).toHaveLength(0);
    expect(retrieved.stderr).toHaveLength(0);
  });

  it("stores and retrieves the latest record under the --session-id token without an agent-session environment", async () => {
    const sessionToken = sampleCompactTestValue(COMPACT_TEST_GENERATOR.sessionToken());
    const [firstNode, latestNode] = sampleCompactTestValue(COMPACT_TEST_GENERATOR.distinctNodePaths());
    const transcriptFileName = sampleCompactTestValue(COMPACT_TEST_GENERATOR.transcriptFileName());
    const { productDir, fs, gitDeps } = await createInMemoryCompactFixture();
    const transcriptPath = join(productDir, transcriptFileName);
    const env = emptyAgentSessionEnv();

    await fs.writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(firstNode)]));
    const firstStored = await runCompactCli(
      [
        COMPACT_CLI.commandName,
        COMPACT_CLI.storeCommandName,
        COMPACT_CLI.sessionIdFlag,
        sessionToken,
        COMPACT_CLI.transcriptFlag,
        transcriptPath,
      ],
      productDir,
      env,
      fs,
      gitDeps,
    );
    expect(firstStored.exitCode).toBe(0);

    await fs.writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(latestNode)]));
    const latestStored = await runCompactCli(
      [
        COMPACT_CLI.commandName,
        COMPACT_CLI.storeCommandName,
        COMPACT_CLI.sessionIdFlag,
        sessionToken,
        COMPACT_CLI.transcriptFlag,
        transcriptPath,
      ],
      productDir,
      env,
      fs,
      gitDeps,
    );
    expect(latestStored.exitCode).toBe(0);

    const retrieved = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName, COMPACT_CLI.sessionIdFlag, sessionToken],
      productDir,
      env,
      fs,
      gitDeps,
    );

    expect(retrieved.exitCode).toBe(0);
    const expectedRecord = {
      [COMPACT_RECORD_FIELDS.ACTIVE_NODE]: latestNode,
      [COMPACT_RECORD_FIELDS.HAS_FOUNDATION]: true,
    };
    expect(JSON.parse(retrieved.stdout)).toEqual(expectedRecord);
    expect(retrieved.stdout.trim()).toBe(JSON.stringify(expectedRecord));
    const stash = await fs.readFile(compactStashPath(productDir, sessionToken), STATE_STORE_TEXT_ENCODING);
    expect(stash.trim().split(/\r?\n/u)).toHaveLength(2);
  });

  it("stores and retrieves under an unsafe --session-id value", async () => {
    const unsafeSessionId = sampleCompactTestValue(COMPACT_TEST_GENERATOR.unsafeSessionToken());
    const node = sampleCompactTestValue(COMPACT_TEST_GENERATOR.nodePath());
    const transcriptFileName = sampleCompactTestValue(COMPACT_TEST_GENERATOR.transcriptFileName());
    const { productDir, fs, gitDeps } = await createInMemoryCompactFixture();
    const transcriptPath = join(productDir, transcriptFileName);
    const env = emptyAgentSessionEnv();

    await fs.writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(node)]));
    const stored = await runCompactCli(
      [
        COMPACT_CLI.commandName,
        COMPACT_CLI.storeCommandName,
        COMPACT_CLI.sessionIdFlag,
        unsafeSessionId,
        COMPACT_CLI.transcriptFlag,
        transcriptPath,
      ],
      productDir,
      env,
      fs,
      gitDeps,
    );
    const retrieved = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName, COMPACT_CLI.sessionIdFlag, unsafeSessionId],
      productDir,
      env,
      fs,
      gitDeps,
    );

    expect(stored.exitCode).toBe(0);
    expect(retrieved.exitCode).toBe(0);
    expect(JSON.parse(retrieved.stdout)).toEqual({
      [COMPACT_RECORD_FIELDS.ACTIVE_NODE]: node,
      [COMPACT_RECORD_FIELDS.HAS_FOUNDATION]: true,
    });
  });

  it("falls through to the agent-session environment when --session-id is empty", async () => {
    const sessionToken = sampleCompactTestValue(COMPACT_TEST_GENERATOR.sessionToken());
    const node = sampleCompactTestValue(COMPACT_TEST_GENERATOR.nodePath());
    const transcriptFileName = sampleCompactTestValue(COMPACT_TEST_GENERATOR.transcriptFileName());
    const { productDir, fs, gitDeps } = await createInMemoryCompactFixture();
    const transcriptPath = join(productDir, transcriptFileName);
    const env = agentSessionEnv(sessionToken);

    await fs.writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(node)]));
    const stored = await runCompactCli(
      [
        COMPACT_CLI.commandName,
        COMPACT_CLI.storeCommandName,
        COMPACT_CLI.sessionIdFlag,
        "",
        COMPACT_CLI.transcriptFlag,
        transcriptPath,
      ],
      productDir,
      env,
      fs,
      gitDeps,
    );
    const retrieved = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName],
      productDir,
      env,
      fs,
      gitDeps,
    );

    expect(stored.exitCode).toBe(0);
    expect(retrieved.exitCode).toBe(0);
    expect(JSON.parse(retrieved.stdout)).toEqual({
      [COMPACT_RECORD_FIELDS.ACTIVE_NODE]: node,
      [COMPACT_RECORD_FIELDS.HAS_FOUNDATION]: true,
    });
    const stash = await fs.readFile(compactStashPath(productDir, sessionToken), STATE_STORE_TEXT_ENCODING);
    expect(stash).toContain(node);
  });

  it("prefers the --session-id token over the agent-session environment identity", async () => {
    const [flagToken, envToken] = sampleCompactTestValue(COMPACT_TEST_GENERATOR.distinctSessionTokens());
    const node = sampleCompactTestValue(COMPACT_TEST_GENERATOR.nodePath());
    const transcriptFileName = sampleCompactTestValue(COMPACT_TEST_GENERATOR.transcriptFileName());
    const { productDir, fs, gitDeps } = await createInMemoryCompactFixture();
    const transcriptPath = join(productDir, transcriptFileName);
    const env = agentSessionEnv(envToken);

    await fs.writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(node)]));
    const stored = await runCompactCli(
      [
        COMPACT_CLI.commandName,
        COMPACT_CLI.storeCommandName,
        COMPACT_CLI.sessionIdFlag,
        flagToken,
        COMPACT_CLI.transcriptFlag,
        transcriptPath,
      ],
      productDir,
      env,
      fs,
      gitDeps,
    );
    const retrieved = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName, COMPACT_CLI.sessionIdFlag, flagToken],
      productDir,
      env,
      fs,
      gitDeps,
    );

    expect(stored.exitCode).toBe(0);
    expect(retrieved.exitCode).toBe(0);
    expect(JSON.parse(retrieved.stdout)).toEqual({
      [COMPACT_RECORD_FIELDS.ACTIVE_NODE]: node,
      [COMPACT_RECORD_FIELDS.HAS_FOUNDATION]: true,
    });
    const flagStash = await fs.readFile(compactStashPath(productDir, flagToken), STATE_STORE_TEXT_ENCODING);
    expect(flagStash).toContain(node);
    await expect(fs.readFile(compactStashPath(productDir, envToken), STATE_STORE_TEXT_ENCODING)).rejects.toThrow();
  });

  it("returns no output and exits non-zero when neither a --session-id nor an agent-session environment identity is available", async () => {
    const node = sampleCompactTestValue(COMPACT_TEST_GENERATOR.nodePath());
    const transcriptFileName = sampleCompactTestValue(COMPACT_TEST_GENERATOR.transcriptFileName());
    const { productDir, fs, gitDeps } = await createInMemoryCompactFixture();
    const transcriptPath = join(productDir, transcriptFileName);
    const env = emptyAgentSessionEnv();

    await fs.writeFile(transcriptPath, transcriptJsonl([COMPACT_MARKER.FOUNDATION, escapedMarker(node)]));
    const stored = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.storeCommandName, COMPACT_CLI.transcriptFlag, transcriptPath],
      productDir,
      env,
      fs,
      gitDeps,
    );
    const retrieved = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName],
      productDir,
      env,
      fs,
      gitDeps,
    );

    expect(stored.exitCode).toBe(1);
    expect(stored.stdout).toHaveLength(0);
    expect(stored.stderr).toHaveLength(0);
    expect(retrieved.exitCode).toBe(1);
    expect(retrieved.stdout).toHaveLength(0);
    expect(retrieved.stderr).toHaveLength(0);
    await expect(
      fs.readdir(
        join(productDir, STATE_STORE_SCOPE_PATH.SPX_DIR, STATE_STORE_SCOPE_PATH.WORKTREE_SCOPE),
        { withFileTypes: true },
      ),
    ).rejects.toThrow();
  });
});

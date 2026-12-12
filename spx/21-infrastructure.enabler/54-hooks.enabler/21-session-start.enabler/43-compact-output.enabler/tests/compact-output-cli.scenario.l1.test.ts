import { posix } from "node:path";

import { describe, expect, it } from "vitest";

import { CONFIG_FILENAMES } from "@/config/index";
import { METHODOLOGY_CONFIG_FIELDS, METHODOLOGY_SECTION } from "@/config/methodology";
import { AGENT, HARNESS_ENVIRONMENT_CONFIG_FIELDS } from "@/domains/agent-environment/config";
import {
  HOOK_SESSION_START_ENV,
  HOOK_SESSION_START_PAYLOAD,
  HOOK_SESSION_START_SOURCE,
} from "@/domains/hooks/session-start";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { createHookDomain, HOOK_CLI } from "@/interfaces/cli/hook";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { HOOK_CONFIG_ERROR_PREFIX, type HookProcessIo } from "@/interfaces/hooks/cli-runner";
import { HOOK_EVENT } from "@/interfaces/hooks/registry";
import { HARNESS_ENVIRONMENT_SECTION } from "@/lib/harness-environment-section";
import {
  FOUNDATION_MANIFEST_FIELDS,
  FOUNDATION_MANIFEST_RELATIVE_PATH,
  FOUNDATION_MANIFEST_SCHEMA_VERSION,
  FOUNDATION_PLUGIN_NAME,
  METHODOLOGY_CODING_AGENT,
  METHODOLOGY_CODING_AGENTS,
  methodologyLine,
  methodologyTreeRootDir,
} from "@/lib/methodology";
import { arbitraryCompactDirectiveText } from "@testing/generators/hooks/session-start";
import { arbitraryMethodologyVersion } from "@testing/generators/methodology/tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import {
  createInMemoryWorktreePool,
  type InMemoryWorktreePool,
} from "@testing/harnesses/hooks/in-memory-worktree-pool";

class ProgramExit extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

interface HookProgramResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
}

function manifestJson(corePath: string, compactRecovery?: string): string {
  return JSON.stringify({
    [FOUNDATION_MANIFEST_FIELDS.SCHEMA_VERSION]: FOUNDATION_MANIFEST_SCHEMA_VERSION,
    [FOUNDATION_MANIFEST_FIELDS.CORE]: corePath,
    [FOUNDATION_MANIFEST_FIELDS.REFERENCES]: [],
    [FOUNDATION_MANIFEST_FIELDS.TEMPLATES]: [],
    [FOUNDATION_MANIFEST_FIELDS.EXAMPLES]: [],
    ...(compactRecovery === undefined ? {} : { [FOUNDATION_MANIFEST_FIELDS.COMPACT_RECOVERY]: compactRecovery }),
  });
}

async function seedShippedTree(
  pool: InMemoryWorktreePool,
  packageRoot: string,
  line: string,
  options: { readonly directiveText?: string; readonly agents?: readonly string[] } = {},
): Promise<void> {
  const treeRoot = methodologyTreeRootDir(packageRoot);
  const agents = options.agents ?? METHODOLOGY_CODING_AGENTS;
  const [coreName, recoveryName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctWriteTokens());
  const corePath = `${coreName}.md`;
  const recoveryPath = `${recoveryName}.md`;
  await pool.files.writeDirectory(treeRoot);
  for (const agent of agents) {
    const pluginDir = posix.join(treeRoot, line, agent, FOUNDATION_PLUGIN_NAME);
    await pool.files.writeDirectory(pluginDir);
    await pool.files.writeFile(
      posix.join(pluginDir, FOUNDATION_MANIFEST_RELATIVE_PATH),
      manifestJson(corePath, options.directiveText === undefined ? undefined : recoveryPath),
    );
    await pool.files.writeFile(posix.join(pluginDir, corePath), options.directiveText ?? coreName);
    if (options.directiveText !== undefined) {
      await pool.files.writeFile(posix.join(pluginDir, recoveryPath), options.directiveText);
    }
  }
}

async function writeCodexCompactConfig(
  pool: InMemoryWorktreePool,
  compactStdout: unknown,
  methodologyVersion?: string,
): Promise<void> {
  await pool.files.writeFile(
    posix.join(pool.worktreePath, CONFIG_FILENAMES.json),
    JSON.stringify({
      [HARNESS_ENVIRONMENT_SECTION]: {
        [HARNESS_ENVIRONMENT_CONFIG_FIELDS.AGENTS]: {
          [AGENT.CODEX]: {
            [HARNESS_ENVIRONMENT_CONFIG_FIELDS.HOOKS]: {
              [HARNESS_ENVIRONMENT_CONFIG_FIELDS.SESSION_START]: {
                [HARNESS_ENVIRONMENT_CONFIG_FIELDS.COMPACT_STDOUT]: compactStdout,
              },
            },
          },
        },
      },
      ...(methodologyVersion === undefined ? {} : {
        [METHODOLOGY_SECTION]: {
          [METHODOLOGY_CONFIG_FIELDS.VERSION]: methodologyVersion,
        },
      }),
    }),
  );
}

async function writeMethodologyConfig(pool: InMemoryWorktreePool, methodologyVersion: unknown): Promise<void> {
  await pool.files.writeFile(
    posix.join(pool.worktreePath, CONFIG_FILENAMES.json),
    JSON.stringify({
      [METHODOLOGY_SECTION]: {
        [METHODOLOGY_CONFIG_FIELDS.VERSION]: methodologyVersion,
      },
    }),
  );
}

async function runHookCompactProgram(
  pool: InMemoryWorktreePool,
  options: {
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly invocationDir?: string;
    readonly envFile?: string;
    readonly packageRoot?: string;
  },
): Promise<HookProgramResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode = 0;
  const packageRoot = options.packageRoot ?? sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const envFile = options.envFile
    ?? posix.join(pool.container, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()));
  const stdinPayload = JSON.stringify({
    [HOOK_SESSION_START_PAYLOAD.CWD]: pool.worktreePath,
    [HOOK_SESSION_START_PAYLOAD.SOURCE]: HOOK_SESSION_START_SOURCE.COMPACT,
  });
  const hookIo: HookProcessIo = {
    readStdin: async () => ({ ok: true, value: stdinPayload }),
    writeStdout: (content) => {
      stdout.push(`${content}\n`);
    },
    writeStderr: (content) => {
      stderr.push(`${content}\n`);
    },
  };
  const invocationDir = options.invocationDir ?? pool.worktreePath;

  const program = createCliProgram({
    packageRoot,
    domains: [
      createHookDomain({
        env: options.env,
        fs: pool.files.claims,
        envFileSystem: pool.files.envFiles,
        transcriptFileSystem: pool.files.transcripts,
        files: pool.files.fileTree,
        methodologyTreeFs: pool.files.methodologyTree,
        gitDeps: pool.gitDeps,
        io: hookIo,
        processTable: pool.processTable,
        claimRandomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()),
        selfPid: pool.holder.pid,
      }),
    ],
    processCwd: () => invocationDir,
    resolveProductDir: () => ({ productDir: invocationDir, isGitRepo: true }),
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
    await program.parseAsync(
      [
        HOOK_CLI.COMMAND,
        HOOK_CLI.RUN,
        HOOK_EVENT.SESSION_START,
        HOOK_CLI.ENV_FILE_FLAG,
        envFile,
        HOOK_CLI.WORKTREES_DIR_FLAG,
        pool.worktreesDir,
      ],
      { from: SPX_COMMANDER_PARSE_SOURCE },
    );
  } catch (error) {
    if (!(error instanceof ProgramExit)) throw error;
  }

  return {
    stdout: stdout.join("").replace(/\n$/u, ""),
    stderr: stderr.join(""),
    exitCode,
  };
}

function sampleVersionLine(): { readonly version: string; readonly line: string } {
  const version = sampleGeneratedValue(arbitraryMethodologyVersion());
  const line = methodologyLine(version.text);
  if (!line.ok) throw new Error(line.error);
  return { version: version.text, line: line.value };
}

describe("hook CLI compact stdout transport", () => {
  it("keeps stdout empty in-process for Codex compact source under the default agent policy", async () => {
    const pool = await createInMemoryWorktreePool();
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());

    const result = await runHookCompactProgram(pool, {
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: sessionId,
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toHaveLength(0);
  });

  it("keeps process stdout empty when Codex and Claude Code agent markers are both present", async () => {
    const pool = await createInMemoryWorktreePool();
    const [claudeSessionId, codexThreadId] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctSessionIds());

    const result = await runHookCompactProgram(pool, {
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID]: claudeSessionId,
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: codexThreadId,
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toHaveLength(0);
  });

  it("resolves the Claude Code compact directive against the shipped tree when only CLAUDE_ENV_FILE is set", async () => {
    const pool = await createInMemoryWorktreePool();
    const packageRoot = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const { version, line } = sampleVersionLine();
    const directiveText = sampleGeneratedValue(arbitraryCompactDirectiveText());
    const envFile = posix.join(pool.container, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()));
    await seedShippedTree(pool, packageRoot, line, { directiveText });
    await writeMethodologyConfig(pool, version);

    const result = await runHookCompactProgram(pool, {
      packageRoot,
      envFile,
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: "",
        [HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID]: "",
        [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: envFile,
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toBe(directiveText);
  });

  it("writes no stdout and names the absent entry and resolved tree when the Claude Code manifest omits compact-recovery", async () => {
    const pool = await createInMemoryWorktreePool();
    const packageRoot = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const { version, line } = sampleVersionLine();
    const envFile = posix.join(pool.container, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()));
    await seedShippedTree(pool, packageRoot, line);
    await writeMethodologyConfig(pool, version);

    const result = await runHookCompactProgram(pool, {
      packageRoot,
      envFile,
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: "",
        [HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID]: "",
        [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: envFile,
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toHaveLength(0);
    expect(result.stderr).toContain(FOUNDATION_MANIFEST_FIELDS.COMPACT_RECOVERY);
    expect(result.stderr).toContain(posix.join(line, METHODOLOGY_CODING_AGENT.CLAUDE, FOUNDATION_PLUGIN_NAME));
  });

  it("names every coding agent the declared line ships when no marker identifies the invoking one", async () => {
    const pool = await createInMemoryWorktreePool();
    const packageRoot = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const { version, line } = sampleVersionLine();
    await seedShippedTree(pool, packageRoot, line, {
      directiveText: sampleGeneratedValue(arbitraryCompactDirectiveText()),
    });
    await writeCodexCompactConfig(pool, true, version);

    const result = await runHookCompactProgram(pool, {
      packageRoot,
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: "",
        [HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID]: "",
        [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: "",
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toHaveLength(0);
    for (const codingAgent of METHODOLOGY_CODING_AGENTS) {
      expect(result.stderr, codingAgent).toContain(codingAgent);
    }
  });

  it("keeps process stdout empty with a diagnostic when the methodology configuration fails to resolve", async () => {
    const pool = await createInMemoryWorktreePool();
    const envFile = posix.join(pool.container, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()));
    await writeMethodologyConfig(pool, false);

    const result = await runHookCompactProgram(pool, {
      envFile,
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: "",
        [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: envFile,
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toHaveLength(0);
    expect(result.stderr).toContain(METHODOLOGY_SECTION);
  });

  it("defaults to Codex compact stdout policy when no agent marker is present", async () => {
    const pool = await createInMemoryWorktreePool();

    const result = await runHookCompactProgram(pool, {
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CLAUDE_ENV_FILE]: "",
        [HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID]: "",
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: "",
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toHaveLength(0);
  });

  it("falls back to agent defaults and warns when compact stdout config is malformed", async () => {
    const pool = await createInMemoryWorktreePool();
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    await writeCodexCompactConfig(pool, sessionId);

    const result = await runHookCompactProgram(pool, {
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: sessionId,
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toHaveLength(0);
    expect(result.stderr).toContain(HOOK_CONFIG_ERROR_PREFIX);
  });

  it("loads compact stdout policy and the methodology declaration from the product root for a nested hook invocation", async () => {
    const pool = await createInMemoryWorktreePool();
    const packageRoot = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const nestedDirName = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName());
    const nestedInvocationDir = posix.join(pool.worktreePath, nestedDirName);
    await pool.files.writeDirectory(nestedInvocationDir);
    const { version, line } = sampleVersionLine();
    const directiveText = sampleGeneratedValue(arbitraryCompactDirectiveText());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    await seedShippedTree(pool, packageRoot, line, { directiveText });
    await writeCodexCompactConfig(pool, true, version);

    const result = await runHookCompactProgram(pool, {
      packageRoot,
      invocationDir: nestedInvocationDir,
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: sessionId,
      },
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toBe(directiveText);
  });

  it("loads compact stdout policy and the methodology declaration from the payload product root for an external hook invocation", async () => {
    const pool = await createInMemoryWorktreePool();
    const packageRoot = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const [, outsideDirName] = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.distinctPoolWorktreeNames());
    const externalInvocationDir = posix.join(pool.container, outsideDirName);
    await pool.files.writeDirectory(externalInvocationDir);
    const { version, line } = sampleVersionLine();
    const directiveText = sampleGeneratedValue(arbitraryCompactDirectiveText());
    const sessionId = sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId());
    await seedShippedTree(pool, packageRoot, line, { directiveText });
    await writeCodexCompactConfig(pool, true, version);

    const resolved = await runHookCompactProgram(pool, {
      packageRoot,
      invocationDir: externalInvocationDir,
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: sessionId,
      },
    });

    expect(resolved.exitCode, resolved.stderr).toBe(0);
    expect(resolved.stdout).toBe(directiveText);

    await seedShippedTree(pool, packageRoot, line);
    const absent = await runHookCompactProgram(pool, {
      packageRoot,
      invocationDir: externalInvocationDir,
      env: {
        [CONTROLLING_PID_ENV]: String(pool.holder.pid),
        [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: sessionId,
      },
    });

    expect(absent.exitCode, absent.stderr).toBe(0);
    expect(absent.stdout).toHaveLength(0);
    expect(absent.stderr).toContain(FOUNDATION_MANIFEST_FIELDS.COMPACT_RECOVERY);
    expect(absent.stderr).toContain(posix.join(line, METHODOLOGY_CODING_AGENT.CODEX, FOUNDATION_PLUGIN_NAME));
  });
});

import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { COMPACT_MARKER } from "@/domains/compact";
import { AGENT_SESSION_ENV } from "@/domains/session/agent-session";
import { COMPACT_CLI, createCompactDomain } from "@/interfaces/cli/compact";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import { GIT_SHOW_TOPLEVEL_ARGS, type GitDependencies } from "@/lib/git/root";
import type { StateStoreFileSystem } from "@/lib/state-store";
import { COMPACT_TEST_GENERATOR, sampleCompactTestValue } from "@testing/generators/compact/compact";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import { gitArgsEqual } from "@testing/harnesses/git-test-vocabulary";
import { createInMemoryStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";

class ImmediateExit extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

type CliRun = {
  readonly deferredExitCodes: readonly number[];
  readonly immediateExitCodes: readonly number[];
  readonly stdout: string;
};

function transcriptJsonl(lines: readonly string[]): string {
  return lines.map((content) => JSON.stringify({ content })).join("\n");
}

function escapedMarker(nodePath: string): string {
  return `${COMPACT_MARKER.CONTEXT} ${COMPACT_MARKER.TARGET_ATTRIBUTE}=${COMPACT_MARKER.ESCAPED_TARGET_QUOTE}${nodePath}${COMPACT_MARKER.ESCAPED_TARGET_QUOTE}`;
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
  sessionToken: string,
  fs: StateStoreFileSystem,
  gitDeps: GitDependencies,
): Promise<CliRun> {
  const previousClaudeSessionId = process.env[AGENT_SESSION_ENV.CLAUDE_SESSION_ID];
  const previousCodexThreadId = process.env[AGENT_SESSION_ENV.CODEX_THREAD_ID];
  const deferredExitCodes: number[] = [];
  const immediateExitCodes: number[] = [];
  const stdout: string[] = [];

  process.env[AGENT_SESSION_ENV.CLAUDE_SESSION_ID] = sessionToken;
  process.env[AGENT_SESSION_ENV.CODEX_THREAD_ID] = "";

  try {
    const program = createCliProgram({
      domains: [createCompactDomain({ fs, gitDeps })],
      processCwd: () => productDir,
      writeStdout: (output) => stdout.push(output),
      writeStderr: () => undefined,
      setExitCode: (exitCode) => deferredExitCodes.push(exitCode),
      exit: (exitCode) => {
        immediateExitCodes.push(exitCode);
        throw new ImmediateExit(exitCode);
      },
    });

    try {
      await program.parseAsync(args, { from: SPX_COMMANDER_PARSE_SOURCE });
    } catch (error) {
      if (!(error instanceof ImmediateExit)) throw error;
    }
  } finally {
    if (previousClaudeSessionId === undefined) {
      delete process.env[AGENT_SESSION_ENV.CLAUDE_SESSION_ID];
    } else {
      process.env[AGENT_SESSION_ENV.CLAUDE_SESSION_ID] = previousClaudeSessionId;
    }

    if (previousCodexThreadId === undefined) {
      delete process.env[AGENT_SESSION_ENV.CODEX_THREAD_ID];
    } else {
      process.env[AGENT_SESSION_ENV.CODEX_THREAD_ID] = previousCodexThreadId;
    }
  }

  return {
    deferredExitCodes,
    immediateExitCodes,
    stdout: stdout.join(""),
  };
}

describe("compact CLI IO", () => {
  it("records retrieve exit code without immediate process exit after writing output", async () => {
    const sessionToken = sampleCompactTestValue(COMPACT_TEST_GENERATOR.sessionToken());
    const nodePath = sampleCompactTestValue(COMPACT_TEST_GENERATOR.nodePath());
    const transcriptFileName = sampleCompactTestValue(COMPACT_TEST_GENERATOR.transcriptFileName());
    const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
    const fs = createInMemoryStateStoreFileSystem();
    const gitDeps = createWorktreeGitDeps(productDir);
    await fs.mkdir(productDir, { recursive: true });

    const transcriptPath = join(productDir, transcriptFileName);
    await fs.writeFile(
      transcriptPath,
      transcriptJsonl([
        COMPACT_MARKER.FOUNDATION,
        escapedMarker(nodePath),
      ]),
    );

    const stored = await runCompactCli(
      [
        COMPACT_CLI.commandName,
        COMPACT_CLI.storeCommandName,
        COMPACT_CLI.transcriptFlag,
        transcriptPath,
      ],
      productDir,
      sessionToken,
      fs,
      gitDeps,
    );
    expect([...stored.immediateExitCodes, ...stored.deferredExitCodes]).toEqual([0]);

    const retrieved = await runCompactCli(
      [COMPACT_CLI.commandName, COMPACT_CLI.retrieveCommandName],
      productDir,
      sessionToken,
      fs,
      gitDeps,
    );

    expect(retrieved.immediateExitCodes).toHaveLength(0);
    expect(retrieved.deferredExitCodes).toEqual([0]);
    expect(retrieved.stdout).toContain(nodePath);
  });
});

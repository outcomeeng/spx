import { basename, join } from "node:path";

import { describe, expect, it } from "vitest";

import { AGENT_HOME_ENV } from "@/domains/agent/home";
import { AGENT_SESSION_KIND } from "@/domains/agent/protocol";
import {
  HOOK_ENV_FILE,
  HOOK_SESSION_START_ENV,
  HOOK_SESSION_START_PAYLOAD,
  PI_SESSION_START_REJECTION_KINDS,
  PI_SESSION_START_REJECTION_REGISTRY,
} from "@/domains/hooks/session-start";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import { readClaim } from "@/domains/worktree/occupancy-store";
import { worktreeClaimName } from "@/domains/worktree/worktree-name";
import { type HookTranscriptFileSystem, runSessionStartHook } from "@/interfaces/hooks/session-start";
import { ERROR_CODE_NOT_FOUND } from "@/lib/state-store";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { createInMemoryWorktreePool } from "@testing/harnesses/hooks/in-memory-worktree-pool";
import { PI_SESSION_START_REJECTION_SETUPS, type PiTranscriptFiles } from "@testing/harnesses/hooks/pi-transcripts";

function createInMemoryPiTranscriptStore(): {
  readonly files: PiTranscriptFiles;
  readonly transcriptFileSystem: HookTranscriptFileSystem;
  registerDirectory(dir: string): void;
} {
  const contents = new Map<string, string>();
  const links = new Map<string, string>();
  const dirs = new Set<string>();

  return {
    registerDirectory(dir: string) {
      dirs.add(dir);
    },
    files: {
      async writeFile(path, content) {
        contents.set(path, content);
      },
      async writeLink(target, path) {
        links.set(path, target);
      },
    },
    transcriptFileSystem: {
      async realPath(path) {
        const resolved = links.get(path) ?? path;
        if (!dirs.has(resolved) && !contents.has(resolved)) {
          throw new Error(`${ERROR_CODE_NOT_FOUND}: ${path}`);
        }
        return resolved;
      },
      async readHead(path, maxBytes) {
        const content = contents.get(path);
        if (content === undefined) {
          throw new Error(`${ERROR_CODE_NOT_FOUND}: ${path}`);
        }
        return content.slice(0, maxBytes);
      },
    },
  };
}

describe("in-memory hook session-start Pi rejection mapping", () => {
  it.each(PI_SESSION_START_REJECTION_KINDS)(
    "maps %s to degraded success without identity or claim",
    async (rejectionKind) => {
      const env = await createInMemoryWorktreePool();
      const store = createInMemoryPiTranscriptStore();
      const sessionStoreDir = join(
        env.worktreesDir,
        sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.poolWorktreeName()),
      );
      store.registerDirectory(sessionStoreDir);
      const envFile = join(env.container, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName()));
      const transcriptPath = await PI_SESSION_START_REJECTION_SETUPS[rejectionKind](
        {
          files: store.files,
          productDir: env.worktreePath,
          sessionStoreDir,
          untrustedDir: env.worktreesDir,
        },
        sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId()),
      );

      const result = await runSessionStartHook({
        claimRandomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()),
        compactStdout: false,
        content: JSON.stringify({
          [HOOK_SESSION_START_PAYLOAD.AGENT]: AGENT_SESSION_KIND.PI,
          [HOOK_SESSION_START_PAYLOAD.CWD]: env.worktreePath,
          ...(transcriptPath === undefined ? {} : { [HOOK_SESSION_START_PAYLOAD.TRANSCRIPT_PATH]: transcriptPath }),
        }),
        cwd: env.worktreePath,
        envFile,
        envFileSystem: env.files.envFiles,
        fs: env.files.claims,
        gitDeps: env.gitDeps,
        worktreesDir: env.worktreesDir,
        processTable: env.processTable,
        selfPid: env.holder.pid,
        transcriptFileSystem: store.transcriptFileSystem,
        env: {
          [AGENT_HOME_ENV.PI_SESSIONS]: sessionStoreDir,
          [CONTROLLING_PID_ENV]: String(env.holder.pid),
        },
      });

      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);
      expect(result.value.stdout).toHaveLength(0);
      expect(result.value.claimed).toBe(false);
      expect(result.value.sessionId).toBeUndefined();
      expect(
        result.value.diagnostics.some((diagnostic) =>
          diagnostic.includes(PI_SESSION_START_REJECTION_REGISTRY[rejectionKind].diagnostic)
        ),
      ).toBe(true);

      const envContent = await env.files.readText(envFile);
      expect(envContent).not.toContain(
        `${HOOK_ENV_FILE.EXPORT_PREFIX}${HOOK_SESSION_START_ENV.CLAUDE_SESSION_ID}=`,
      );

      const claim = await readClaim(env.worktreesDir, worktreeClaimName(basename(env.worktreePath)), {
        fs: env.files.claims,
      });
      expect(claim).toEqual({ ok: true, value: undefined });
    },
  );
});

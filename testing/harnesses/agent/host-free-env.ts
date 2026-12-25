/**
 * Spawns the agent-domain host-free probe in a real OS subprocess whose `PATH` points to an empty
 * directory and whose environment contains no host multiplexer variables.
 *
 * @module harnesses/agent/host-free-env
 */

import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { type AgentHomeDirs, agentHomeDirsFromHomeDir } from "@/domains/agent/home";
import { AGENT_SESSION_STORE, type AgentSessionKind } from "@/domains/agent/protocol";
import {
  agentDriverTranscriptPath,
  agentMarkerTranscriptLine,
  buildAgentDriverTranscript,
  declaredResumeDriverKinds,
} from "@testing/harnesses/agent/driver-compliance";
import {
  AGENT_HOST_FREE_PROBE_PATH,
  type AgentHostFreeProbeInput,
  type AgentHostFreeProbeResult,
} from "@testing/harnesses/agent/host-free-probe";

const execFileAsync = promisify(execFile);
const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const TEMP_PREFIX = "spx-agent-host-free-";
const JSON_INDENT = 2;

export interface AgentHostFreeScenarioInput {
  readonly branch: string;
  readonly pickupId: string;
  readonly contentNeedle: string;
  readonly insideSessionIds: Readonly<Record<AgentSessionKind, string>>;
  readonly outsideSessionIds: Readonly<Record<AgentSessionKind, string>>;
  readonly defaultInsideSessionIds: Readonly<Record<AgentSessionKind, string>>;
}

export interface AgentHostFreeExecutionResult {
  readonly exitCode: number;
  readonly stderr: string;
  readonly result?: AgentHostFreeProbeResult;
}

function writeTranscriptFile(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, AGENT_SESSION_STORE.TEXT_ENCODING);
}

/**
 * Populates real temporary agent stores on disk for every registered resume/search driver and runs
 * agent-domain resume and search coordination inside a stripped child process with empty `PATH`
 * and zero host multiplexer environment variables.
 */
export async function runAgentInHostFreeEnvironment(
  scenario: AgentHostFreeScenarioInput,
): Promise<AgentHostFreeExecutionResult> {
  const tempRoot = realpathSync(mkdtempSync(join(tmpdir(), TEMP_PREFIX)));
  try {
    const emptyPathDir = join(tempRoot, "empty-path");
    const tempHomeDir = join(tempRoot, "home");
    const worktreeRoot = join(tempRoot, "worktree");
    const insideCwd = join(worktreeRoot, "nested");
    const outsideCwd = join(tempRoot, "outside");
    const configuredHomeDirs: AgentHomeDirs = {
      codex: join(tempRoot, "configured-codex"),
      claudeCode: join(tempRoot, "configured-claude"),
      piAgent: join(tempRoot, "configured-pi-agent"),
      piSessions: join(tempRoot, "configured-pi-sessions"),
    };
    const defaultHomeDirs = agentHomeDirsFromHomeDir(tempHomeDir);
    const inputPath = join(tempRoot, "probe-input.json");

    mkdirSync(emptyPathDir, { recursive: true });
    mkdirSync(tempHomeDir, { recursive: true });
    mkdirSync(insideCwd, { recursive: true });
    mkdirSync(outsideCwd, { recursive: true });

    const nowMs = Date.now();
    const timestamp = new Date(nowMs).toISOString();
    const markerLine = agentMarkerTranscriptLine(timestamp, scenario.pickupId, scenario.contentNeedle);

    for (const kind of declaredResumeDriverKinds()) {
      const insideId = scenario.insideSessionIds[kind];
      const outsideId = scenario.outsideSessionIds[kind];
      const defaultInsideId = scenario.defaultInsideSessionIds[kind];

      writeTranscriptFile(
        agentDriverTranscriptPath(configuredHomeDirs, kind, insideCwd, insideId),
        buildAgentDriverTranscript({
          kind,
          sessionId: insideId,
          cwd: insideCwd,
          timestamp,
          branch: scenario.branch,
          extraLines: [markerLine],
        }),
      );
      writeTranscriptFile(
        agentDriverTranscriptPath(configuredHomeDirs, kind, outsideCwd, outsideId),
        buildAgentDriverTranscript({
          kind,
          sessionId: outsideId,
          cwd: outsideCwd,
          timestamp,
          extraLines: [markerLine],
        }),
      );
      writeTranscriptFile(
        agentDriverTranscriptPath(defaultHomeDirs, kind, insideCwd, defaultInsideId),
        buildAgentDriverTranscript({
          kind,
          sessionId: defaultInsideId,
          cwd: insideCwd,
          timestamp,
          branch: scenario.branch,
          extraLines: [markerLine],
        }),
      );
    }

    const probeInput: AgentHostFreeProbeInput = {
      nowMs,
      defaultHome: tempHomeDir,
      configuredHomeDirs,
      worktreeRoot,
      insideCwd,
      outsideCwd,
      branch: scenario.branch,
      pickupId: scenario.pickupId,
      contentNeedle: scenario.contentNeedle,
      insideSessionIds: scenario.insideSessionIds,
      outsideSessionIds: scenario.outsideSessionIds,
    };
    writeFileSync(inputPath, `${JSON.stringify(probeInput, null, JSON_INDENT)}\n`, AGENT_SESSION_STORE.TEXT_ENCODING);

    return await invokeAgentHostFreeProbe(inputPath, emptyPathDir, tempHomeDir);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

async function invokeAgentHostFreeProbe(
  inputPath: string,
  emptyPathDir: string,
  tempHomeDir: string,
): Promise<AgentHostFreeExecutionResult> {
  try {
    const child = await execFileAsync(
      process.execPath,
      ["--import", "tsx", AGENT_HOST_FREE_PROBE_PATH, inputPath],
      { cwd: REPO_ROOT, env: { PATH: emptyPathDir, HOME: tempHomeDir } },
    );
    return { exitCode: 0, stderr: child.stderr, result: JSON.parse(child.stdout) as AgentHostFreeProbeResult };
  } catch (caught) {
    const err = caught as { readonly code?: number; readonly stderr?: string };
    return { exitCode: typeof err.code === "number" ? err.code : 1, stderr: err.stderr ?? String(caught) };
  }
}

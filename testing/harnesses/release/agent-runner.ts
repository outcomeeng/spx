import { basename, dirname, join, resolve } from "node:path";

import type { AgentRunner, AgentRunRequest } from "@/agent/agent-runner";
import { RELEASE_SOURCE_DATA_BLOCK_CLOSE, RELEASE_SOURCE_DATA_BLOCK_OPEN } from "@/domains/release/product-context";
import {
  CHANGELOG_PATH_DATA_BLOCK_CLOSE,
  CHANGELOG_PATH_DATA_BLOCK_OPEN,
  RELEASE_VERSION_DATA_BLOCK_CLOSE,
  RELEASE_VERSION_DATA_BLOCK_OPEN,
} from "@/domains/release/release-notes";
import { isPathContained } from "@/lib/file-system/pathContainment";
import { ERROR_CODE_NOT_FOUND, hasErrorCode } from "@/lib/state-store";
import { arbitraryConformantChangelog } from "@testing/generators/release/changelog";
import { sampleReleaseTestValue } from "@testing/generators/release/release";
import { type InMemoryReleaseFiles, releaseFiles } from "@testing/harnesses/release/in-memory-files";

export interface ReleaseContextTransportObservation {
  readonly producerPrompt: string;
  readonly auditPrompt: string;
  readonly producerSource: unknown;
  readonly auditorSource: unknown;
}

export function releaseSourceFromPrompt(prompt: string): unknown {
  const start = prompt.indexOf(RELEASE_SOURCE_DATA_BLOCK_OPEN);
  const end = prompt.indexOf(RELEASE_SOURCE_DATA_BLOCK_CLOSE);
  return start < 0 || end < start
    ? undefined
    : JSON.parse(prompt.slice(start + RELEASE_SOURCE_DATA_BLOCK_OPEN.length, end));
}

/** The file operations a writing agent performs; in memory unless a level-2 harness passes the real ones. */
export interface AgentRunnerFiles {
  readonly makeDirectories: InMemoryReleaseFiles["makeDirectories"];
  readonly readText: InMemoryReleaseFiles["readText"];
  readonly realpath: InMemoryReleaseFiles["realpath"];
  readonly writeText: InMemoryReleaseFiles["writeText"];
}

/**
 * A recording + writing AgentRunner double for release-notes composition tests.
 *
 * The production agent is a network- and credential-bound, non-deterministic
 * dependency (the Claude Agent SDK), so the composition's path resolution, prompt
 * assembly, and read-back validation are exercised at l1 by injecting this double
 * for the agent alone. It records every request so a test can inspect the prompt
 * the composition assembled (Stage 5 observability), and it writes a predetermined
 * changelog body to the prompt's staged output path after checking the request's
 * working directory, modelling the artifact the real agent would write so the
 * composition's injected reader reads back what a file system holds rather
 * than what a double returns.
 */
export class RecordingWritingAgentRunner implements AgentRunner {
  readonly requests: AgentRunRequest[] = [];
  readonly outputPaths: string[] = [];
  readonly canonicalOutputPaths: string[] = [];
  readonly initialContents: string[] = [];

  constructor(
    private readonly expectedWorkingDirectory: string,
    private readonly outputPath: string,
    private readonly changelogContent: string | ((request: AgentRunRequest) => string),
    private readonly files: AgentRunnerFiles = releaseFiles,
  ) {}

  async run(request: AgentRunRequest): Promise<void> {
    this.requests.push(request);
    const outputPath = promptChangelogPath(request.prompt) ?? this.outputPath;
    if (!isInsideOrEqual(request.workingDirectory, outputPath)) {
      throw new Error("Agent runner double received a working directory outside the staged output path");
    }
    if (outputPath === this.outputPath && !isInsideOrEqual(this.expectedWorkingDirectory, request.workingDirectory)) {
      throw new Error("Agent runner double received the wrong working directory");
    }
    this.outputPaths.push(outputPath);
    await this.files.makeDirectories(dirname(outputPath));
    this.canonicalOutputPaths.push(join(await this.files.realpath(dirname(outputPath)), basename(outputPath)));
    try {
      this.initialContents.push(await this.files.readText(outputPath));
    } catch (error) {
      if (!hasErrorCode(error, ERROR_CODE_NOT_FOUND)) throw error;
      this.initialContents.push("");
    }
    await this.files.writeText(
      outputPath,
      typeof this.changelogContent === "string" ? this.changelogContent : this.changelogContent(request),
    );
  }

  /** The prompt of the most recent request, for inspecting what the composition assembled. */
  get lastPrompt(): string {
    const last = this.requests.at(-1);
    if (last === undefined) {
      throw new Error("Agent runner double received no request");
    }
    return last.prompt;
  }
}

export function promptReleaseVersion(prompt: string): string | undefined {
  return promptJsonString(prompt, RELEASE_VERSION_DATA_BLOCK_OPEN, RELEASE_VERSION_DATA_BLOCK_CLOSE);
}

export function releaseDataDrivenAgentRunner(
  workingDirectory: string,
  outputPath: string,
): RecordingWritingAgentRunner {
  return new RecordingWritingAgentRunner(workingDirectory, outputPath, (request) => {
    const version = promptReleaseVersion(request.prompt);
    if (version === undefined) {
      throw new Error("release-notes prompt omitted release-version data");
    }
    const source = releaseSourceFromPrompt(request.prompt);
    if (!isReleaseSource(source)) {
      throw new Error("release-notes prompt omitted release source data");
    }
    const subjects = source.releaseData.commits.map(({ subject }) => subject);
    return sampleReleaseTestValue(arbitraryConformantChangelog(version, subjects));
  });
}

function isReleaseSource(value: unknown): value is {
  readonly releaseData: { readonly commits: readonly { readonly subject: string }[] };
} {
  if (typeof value !== "object" || value === null || !("releaseData" in value)) return false;
  const { releaseData } = value;
  return typeof releaseData === "object" && releaseData !== null && "commits" in releaseData
    && Array.isArray(releaseData.commits)
    && releaseData.commits.every((commit) =>
      typeof commit === "object" && commit !== null && "subject" in commit && typeof commit.subject === "string"
    );
}

export function promptChangelogPath(prompt: string): string | undefined {
  return promptJsonString(prompt, CHANGELOG_PATH_DATA_BLOCK_OPEN, CHANGELOG_PATH_DATA_BLOCK_CLOSE);
}

function promptJsonString(prompt: string, openMarker: string, closeMarker: string): string | undefined {
  const openIndex = prompt.indexOf(openMarker);
  if (openIndex === -1) {
    return undefined;
  }
  const valueStart = openIndex + openMarker.length;
  const closeIndex = prompt.indexOf(closeMarker, valueStart);
  if (closeIndex === -1) {
    return undefined;
  }
  const rawJson = prompt.slice(valueStart, closeIndex).trim();
  const parsed = JSON.parse(rawJson) as unknown;
  return typeof parsed === "string" ? parsed : undefined;
}

function isInsideOrEqual(parent: string, child: string): boolean {
  return isPathContained(resolve(parent), resolve(child));
}

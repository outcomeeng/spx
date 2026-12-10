import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { AGENT_ARTIFACT_DIR_PREFIX, createAgentRunnerDepsFor } from "@/interfaces/cli/test-runner-deps";
import { nodeFileTree } from "@/lib/file-system/file-tree";
import { EPIPE_EXIT_CODE } from "@/lib/process-lifecycle";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import {
  CALLER_OWNED_STDIO_FIXTURE_PATH,
  chunkWritingNodeArgs,
  compileFixtureDiagnostics,
  emittingSpawnOptionsRunner,
  fileTreeArtifactWriteStream,
  inMemoryArtifactRoot,
} from "@testing/harnesses/process-lifecycle/compliance";
import { runSpawnFixture } from "@testing/harnesses/process-lifecycle/spawn-fixture";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

const repoRoot = resolve(__dirname, "..", "..", "..");
const fixturePath = resolve(repoRoot, "testing", "fixtures", "cli", "epipe-emitter.ts");
const stdoutBufferFillMs = 200;

describe("Scenario L2: stdout closed mid-write under EPIPE", () => {
  it("exits with EPIPE_EXIT_CODE and emits no uncaughtException on stderr when the consumer closes the pipe", async () => {
    const result = await runSpawnFixture({
      command: "npx",
      args: ["tsx", fixturePath],
      cwd: repoRoot,
      destroyStdoutAfterMs: stdoutBufferFillMs,
    });

    expect(result.exitCode).toBe(EPIPE_EXIT_CODE);
    expect(result.stderr).not.toMatch(/uncaughtException/);
    expect(result.stderr).not.toMatch(/Error: EPIPE/);
  });
});

describe("Scenario L2: managed subprocess output against a real child process", () => {
  it("collects the same stdout and stderr chunks from the recording process runner and from a real child", async () => {
    const stdoutChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const stderrChunk = sampleLiteralTestValue(LITERAL_TEST_GENERATOR.domainLiteral());
    const command = process.execPath;
    const args = chunkWritingNodeArgs(stdoutChunk, stderrChunk);

    const tree = createInMemoryFileTree();
    const recorded = await createAgentRunnerDepsFor(repoRoot, {
      processRunner: emittingSpawnOptionsRunner(stdoutChunk, stderrChunk),
      createArtifactRoot: inMemoryArtifactRoot(tree),
      createArtifactWriteStream: fileTreeArtifactWriteStream(tree),
    })(typescriptTestingLanguage).runCommand(command, [...args]);
    if (recorded.output === undefined) throw new Error("recorded run reported no output artifacts");
    const inMemory = {
      stdout: await tree.readText(recorded.output.stdoutPath),
      stderr: await tree.readText(recorded.output.stderrPath),
    };

    const real = await withTempDir(AGENT_ARTIFACT_DIR_PREFIX, async (tmpDir) => {
      const result = await createAgentRunnerDepsFor(repoRoot, { tmpDir })(typescriptTestingLanguage)
        .runCommand(command, [...args]);
      if (result.output === undefined) throw new Error("real run reported no output artifacts");
      return {
        stdout: await nodeFileTree.readText(result.output.stdoutPath),
        stderr: await nodeFileTree.readText(result.output.stderrPath),
      };
    });

    expect(inMemory).toEqual({ stdout: stdoutChunk, stderr: stderrChunk });
    expect(real).toEqual(inMemory);
  });
});

describe("Compliance L2: managed subprocess output against the real compiler", () => {
  it("rejects a caller-owned stdio fixture", () => {
    const diagnostics = compileFixtureDiagnostics(CALLER_OWNED_STDIO_FIXTURE_PATH);

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.file?.fileName).toBe(CALLER_OWNED_STDIO_FIXTURE_PATH);
  });
});

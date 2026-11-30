import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { AGENT_ARTIFACT_DIR_PREFIX, createAgentRunnerDepsFor } from "@/interfaces/cli/test-runner-deps";
import { nodeFileTree } from "@/lib/file-system/file-tree";
import { EPIPE_EXIT_CODE } from "@/lib/process-lifecycle";
import { typescriptTestingLanguage } from "@/test/languages/typescript";
import { LITERAL_TEST_GENERATOR, sampleLiteralTestValue } from "@testing/generators/literal/literal";
import { fileTreeArtifactWriteStream, inMemoryArtifactRoot } from "@testing/harnesses/process-lifecycle/compliance";
import { runSpawnFixture } from "@testing/harnesses/process-lifecycle/spawn-fixture";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";
import { createRecordingProcessRunner } from "@testing/harnesses/test-environment/recording-process-runner";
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
    const args = [
      "-e",
      `process.stdout.write(${JSON.stringify(stdoutChunk)}); process.stderr.write(${JSON.stringify(stderrChunk)});`,
    ];

    const tree = createInMemoryFileTree();
    const recorded = await createAgentRunnerDepsFor(repoRoot, {
      processRunner: createRecordingProcessRunner([
        { command, args, exitCode: 0, signal: null, stdout: stdoutChunk, stderr: stderrChunk },
      ]),
      createArtifactRoot: inMemoryArtifactRoot(tree),
      createArtifactWriteStream: fileTreeArtifactWriteStream(tree),
    })(typescriptTestingLanguage).runCommand(command, args);
    if (recorded.output === undefined) throw new Error("recorded run reported no output artifacts");
    const inMemory = {
      stdout: await tree.readText(recorded.output.stdoutPath),
      stderr: await tree.readText(recorded.output.stderrPath),
    };

    const real = await withTempDir(AGENT_ARTIFACT_DIR_PREFIX, async (tmpDir) => {
      const result = await createAgentRunnerDepsFor(repoRoot, { tmpDir })(typescriptTestingLanguage)
        .runCommand(command, args);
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

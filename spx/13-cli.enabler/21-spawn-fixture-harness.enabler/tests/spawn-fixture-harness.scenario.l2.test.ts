import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SIGINT_EXIT_CODE, SIGINT_NAME, SIGTERM_EXIT_CODE, SIGTERM_NAME } from "@/lib/process-lifecycle";
import {
  sampleDistinctSpawnFixtureTexts,
  sampleSpawnFixtureText,
  SPAWN_FIXTURE_EXPECTED_UNKNOWN_EXIT_CODE,
} from "@testing/generators/process-lifecycle/spawn-fixture";
import { runSpawnFixture } from "@testing/harnesses/process-lifecycle/spawn-fixture";
import {
  createMultibyteStdoutText,
  MARKER_WRITER_SCRIPT,
  NODE_EVAL_FLAG,
  RESULT_CAPTURE_SCRIPT,
  SIGNAL_EXIT_SCRIPT,
} from "@testing/harnesses/process-lifecycle/spawn-fixture-scenarios";
import { withTempDir } from "@testing/harnesses/with-temp-dir";

describe("Scenario: spawn fixture result capture", () => {
  it("reports the exit code, the stderr text unchanged, and the UTF-8 byte count of stdout", async () => {
    const [stdoutPrefix, stderrText] = sampleDistinctSpawnFixtureTexts();
    const stdoutText = createMultibyteStdoutText(stdoutPrefix);

    const result = await runSpawnFixture({
      command: process.execPath,
      args: [NODE_EVAL_FLAG, RESULT_CAPTURE_SCRIPT, stdoutText, stderrText, String(SIGINT_EXIT_CODE)],
      cwd: process.cwd(),
    });

    expect(result.exitCode).toBe(SIGINT_EXIT_CODE);
    expect(result.stderr).toBe(stderrText);
    expect(result.stdoutBytesObserved).toBe(Buffer.byteLength(stdoutText));
  });

  it("reports exit code 143 for a child that sends itself SIGTERM", async () => {
    const result = await runSpawnFixture({
      command: process.execPath,
      args: [NODE_EVAL_FLAG, SIGNAL_EXIT_SCRIPT, SIGTERM_NAME],
      cwd: process.cwd(),
    });

    expect(result.exitCode).toBe(SIGTERM_EXIT_CODE);
  });

  it("reports exit code 130 for a child that sends itself SIGINT", async () => {
    const result = await runSpawnFixture({
      command: process.execPath,
      args: [NODE_EVAL_FLAG, SIGNAL_EXIT_SCRIPT, SIGINT_NAME],
      cwd: process.cwd(),
    });

    expect(result.exitCode).toBe(SIGINT_EXIT_CODE);
  });

  it("settles with exit code -1 for a command path where no file exists", async () => {
    const missingCommandName = sampleSpawnFixtureText();

    await withTempDir(missingCommandName, async (tempDir) => {
      const result = await runSpawnFixture({
        command: join(tempDir, missingCommandName),
        args: [],
        cwd: tempDir,
      });

      expect(result.exitCode).toBe(SPAWN_FIXTURE_EXPECTED_UNKNOWN_EXIT_CODE);
    });
  });
});

describe("Scenario: marker-synchronized stdout closure", () => {
  it("observes the marker before closing the stdout read end, and reports the child's exit code", async () => {
    const marker = sampleSpawnFixtureText();

    const result = await runSpawnFixture({
      command: process.execPath,
      args: [NODE_EVAL_FLAG, MARKER_WRITER_SCRIPT, marker, String(SIGINT_EXIT_CODE)],
      cwd: process.cwd(),
      destroyStdoutAfterMarker: marker,
    });

    expect(result.stdoutMarkerObserved).toBe(true);
    expect(result.stdoutBytesObserved).toBeGreaterThanOrEqual(Buffer.byteLength(marker));
    expect(result.exitCode).toBe(SIGINT_EXIT_CODE);
  });
});

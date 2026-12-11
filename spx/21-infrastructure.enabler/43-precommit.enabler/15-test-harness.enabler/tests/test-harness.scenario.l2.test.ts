import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CONFIG_TEST_GENERATOR, sampleConfigTestValue } from "@testing/generators/config/descriptors";
import {
  GIT_TEST_COMMAND,
  GIT_TEST_EXECUTABLE,
  GIT_TEST_FLAGS,
  GIT_TEST_SUBCOMMANDS,
} from "@testing/harnesses/git-test-constants";
import { createGitEnv, type DisposableGitTestEnvContext } from "@testing/harnesses/with-git-env";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("Scenario L2: precommit git environment test harness", () => {
  let env: DisposableGitTestEnvContext;

  beforeAll(async () => {
    env = await createGitEnv();
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    await env?.cleanup();
  });

  it("writes a file and returns an ExecResult for zero-exit and non-zero-exit commands", async () => {
    const fileName = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());
    const content = sampleConfigTestValue(CONFIG_TEST_GENERATOR.key());

    await env.writeFile(fileName, content);

    const staged = await env.exec(`${GIT_TEST_COMMAND} ${GIT_TEST_SUBCOMMANDS.ADD} ${fileName}`);
    expect(staged.exitCode).toBe(0);
    expect(staged.stdout).toHaveLength(0);
    expect(staged.stderr).toHaveLength(0);

    const listed = await env.exec([GIT_TEST_COMMAND, GIT_TEST_SUBCOMMANDS.LS_FILES, GIT_TEST_FLAGS.CACHED]);
    expect(listed.exitCode).toBe(0);
    expect(listed.stdout).toContain(fileName);
    expect(listed.stderr).toHaveLength(0);

    const failed = await env.exec([GIT_TEST_EXECUTABLE.NODE, "-e", "process.exit(1)"]);
    expect(failed.exitCode).toBe(1);
    expect(failed.stdout).toHaveLength(0);
    expect(failed.stderr).toHaveLength(0);
  });

  it("propagates the error when a command cannot be spawned", async () => {
    const missingBinary = join(tmpdir(), sampleConfigTestValue(CONFIG_TEST_GENERATOR.key()));

    await expect(env.exec([missingBinary])).rejects.toThrow();
  });
});

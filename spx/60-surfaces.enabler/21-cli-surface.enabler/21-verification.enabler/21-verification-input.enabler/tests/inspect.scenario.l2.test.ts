import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { CONTENT_NORMALIZATION, UNIVERSAL_NEWLINE_DIGEST_VERSION } from "@/lib/verification-input";
import {
  referenceSha256,
  sampleVerificationInputValue,
  VERIFICATION_INPUT_TEST_GENERATOR,
} from "@testing/generators/verification-input";
import { runBuiltInputInspect } from "@testing/harnesses/verification-input/built-cli";
import {
  createVerificationInputEnv,
  type ManagedVerificationInputEnv,
} from "@testing/harnesses/verification-input/harness";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

const textScenario = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.textFileScenario());
const rejectionScenario = sampleVerificationInputValue(
  VERIFICATION_INPUT_TEST_GENERATOR.rejectionScenario().filter((candidate) => candidate.path !== textScenario.path),
);

let env: ManagedVerificationInputEnv | undefined;
let initialSnapshot: ReadonlyMap<string, string>;

beforeAll(async () => {
  const created = await createVerificationInputEnv();
  try {
    await created.writeFile(textScenario.path, textScenario.variants.first);
    initialSnapshot = await created.snapshot();
    env = created;
  } catch (error) {
    await created.dispose();
    throw error;
  }
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  if (env !== undefined) {
    await env.dispose();
  }
});

function requireEnv(): ManagedVerificationInputEnv {
  if (env === undefined) throw new Error("Shared verification input env was not initialized");
  return env;
}

describe("verification input inspect real-boundary agreement through the built executable", () => {
  it("writes one JSON result with the canonical path of a file named by another spelling and both content digests to standard output, exits 0, and leaves the worktree unchanged", async () => {
    const shared = requireEnv();

    const run = await runBuiltInputInspect(shared.root, `./${textScenario.path}`);

    expect(run.exitCode, run.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(JSON.parse(run.stdout)).toEqual({
      path: textScenario.path,
      contentDigests: {
        [CONTENT_NORMALIZATION.NONE]: { sha256: referenceSha256(textScenario.variants.first) },
        [CONTENT_NORMALIZATION.UTF8_UNIVERSAL_NEWLINES]: {
          version: UNIVERSAL_NEWLINE_DIGEST_VERSION,
          sha256: referenceSha256(textScenario.variants.canonical),
        },
      },
    });
    expect(await shared.snapshot()).toEqual(initialSnapshot);
  });

  it("exits 1 with the missing operand on standard error, empty standard output, and leaves the worktree unchanged", async () => {
    const shared = requireEnv();

    const run = await runBuiltInputInspect(shared.root, rejectionScenario.path);

    expect(run.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(run.stdout).toHaveLength(0);
    expect(run.stderr).toContain(rejectionScenario.path);
    expect(await shared.snapshot()).toEqual(initialSnapshot);
  });
});

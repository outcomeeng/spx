import { describe, expect, it } from "vitest";

import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { VERIFICATION_INPUT_CLI_SURFACE, VERIFICATION_RUN_CLI_SURFACE } from "@/interfaces/cli/verify";
import { CONTENT_NORMALIZATION, UNIVERSAL_NEWLINE_DIGEST_VERSION } from "@/lib/verification-input";
import {
  referenceSha256,
  sampleVerificationInputValue,
  VERIFICATION_INPUT_TEST_GENERATOR,
} from "@testing/generators/verification-input";
import { createInMemoryVerificationInputHarness } from "@testing/harnesses/verification-input/in-memory";
import { createInMemoryVerifyCli } from "@testing/harnesses/verify/in-memory-cli";

async function createInMemoryInputInspectCli() {
  const inputHarness = createInMemoryVerificationInputHarness();
  const textScenario = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.textFileScenario());
  await inputHarness.env.writeFile(textScenario.path, textScenario.variants.first);
  const cli = await createInMemoryVerifyCli({ inputHarness });
  const initialEnvSnapshot = await inputHarness.env.snapshot();
  const initialStoreSnapshot = await cli.snapshotBranchScopes();
  const inspect = (operand: string) =>
    cli.run([
      VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      VERIFICATION_INPUT_CLI_SURFACE.resourceCommandName,
      VERIFICATION_INPUT_CLI_SURFACE.inspectCommandName,
      operand,
    ]);
  return { inputHarness, cli, textScenario, initialEnvSnapshot, initialStoreSnapshot, inspect };
}

describe("verification input inspect compliance (L1 in-memory)", () => {
  it("writes one JSON result with canonical path and both content digests, exits 0, and leaves worktree and run store unchanged", async () => {
    const { inputHarness, cli, textScenario, initialEnvSnapshot, initialStoreSnapshot, inspect } =
      await createInMemoryInputInspectCli();

    const run = await inspect(textScenario.path);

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
    expect(await inputHarness.env.snapshot()).toEqual(initialEnvSnapshot);
    expect(await cli.snapshotBranchScopes()).toEqual(initialStoreSnapshot);
  });

  it("exits 1 with the operand on standard error, empty standard output, and unchanged state when the operand resolves to no file", async () => {
    const { inputHarness, cli, textScenario, initialEnvSnapshot, initialStoreSnapshot, inspect } =
      await createInMemoryInputInspectCli();
    const rejectionScenario = sampleVerificationInputValue(
      VERIFICATION_INPUT_TEST_GENERATOR.rejectionScenario().filter((candidate) => candidate.path !== textScenario.path),
    );

    const run = await inspect(rejectionScenario.path);

    expect(run.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(run.stdout).toHaveLength(0);
    expect(run.stderr).toContain(rejectionScenario.path);
    expect(await inputHarness.env.snapshot()).toEqual(initialEnvSnapshot);
    expect(await cli.snapshotBranchScopes()).toEqual(initialStoreSnapshot);
  });

  it("names an operand carrying a control byte on standard error with the byte escaped, empty stdout, and unchanged state", async () => {
    const { inputHarness, cli, initialEnvSnapshot, initialStoreSnapshot, inspect } =
      await createInMemoryInputInspectCli();
    const controlByteScenario = sampleVerificationInputValue(VERIFICATION_INPUT_TEST_GENERATOR.controlByteOperand());

    const run = await inspect(controlByteScenario.operand);

    expect(run.exitCode).toBe(VERIFY_CLI_EXIT_CODE.ERROR);
    expect(run.stdout).toHaveLength(0);
    expect(run.stderr).toContain(controlByteScenario.printablePrefix);
    expect(run.stderr).not.toContain(controlByteScenario.controlByte);
    expect(await inputHarness.env.snapshot()).toEqual(initialEnvSnapshot);
    expect(await cli.snapshotBranchScopes()).toEqual(initialStoreSnapshot);
  });
});

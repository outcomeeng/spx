import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { OUTPUT_FORMAT } from "@/commands/spec/status";
import { SPEC_DOMAIN_CLI } from "@/interfaces/cli/spec";
import { specCliDeclaredStatusRows } from "@testing/generators/spec-tree/spec-cli";
import {
  runIsolatedEscapeWriteProbe,
  runIsolatedNetworkAttemptProbe,
  runSpecCli,
  runSpecCliWithIsolation,
} from "@testing/harnesses/spec/built-cli";
import { createSpecCliContractWorkspace, type SpecCliContractWorkspace } from "@testing/harnesses/spec/real-context";

describe("spx spec process contract", () => {
  let workspace: SpecCliContractWorkspace | undefined;

  function requireWorkspace(): SpecCliContractWorkspace {
    if (workspace === undefined) {
      throw new Error("Spec CLI contract workspace was not initialized");
    }
    return workspace;
  }

  beforeAll(async () => {
    workspace = await createSpecCliContractWorkspace();
  });

  afterAll(async () => {
    await workspace?.dispose();
  });

  it("routes status through the packaged executable", async () => {
    const { minimal: env } = requireWorkspace();
    const result = await runSpecCli(env.productDir, SPEC_DOMAIN_CLI.COMMAND, SPEC_DOMAIN_CLI.STATUS_COMMAND);
    expect(result.exitCode).toBe(0);
    // The spec's observable is each node's id and derived state reaching
    // the caller, not the private row shape the renderer composes.
    const expectedRows = specCliDeclaredStatusRows(env.fixture);
    expect(result.stdout.split("\n")).toHaveLength(expectedRows.length);
    for (const row of expectedRows) {
      expect(result.stdout).toContain(row.nodeId);
      expect(result.stdout).toContain(row.state);
    }
  });

  it("invokes the packaged executable hermetically while the guard blocks outbound network and outside-directory writes", async () => {
    const { minimal: env } = requireWorkspace();
    const execution = await runSpecCliWithIsolation(
      env.productDir,
      SPEC_DOMAIN_CLI.COMMAND,
      SPEC_DOMAIN_CLI.STATUS_COMMAND,
      SPEC_DOMAIN_CLI.FORMAT_OPTION_FLAG,
      OUTPUT_FORMAT.JSON,
    );
    expect(execution.result.exitCode, execution.result.stderr).toBe(0);
    expect(execution.networkAttempts).toEqual([]);
    expect(() => JSON.parse(execution.result.stdout)).not.toThrow();

    // Violating probes under the identical guard prove the guard records an
    // outbound network attempt and denies a write outside the product directory.
    const networkProbe = await runIsolatedNetworkAttemptProbe(env.productDir);
    expect(networkProbe.result.exitCode).not.toBe(0);
    expect(networkProbe.networkAttempts.length).toBeGreaterThan(0);

    const writeProbe = await runIsolatedEscapeWriteProbe(env.productDir);
    expect(writeProbe.result.exitCode).not.toBe(0);
    expect(writeProbe.escapeFileExists).toBe(false);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SPX_REACHABILITY_VERDICT } from "@/domains/diagnose/checks/spx-reachability";
import { foldOverallVerdict, overallExitCode } from "@/domains/diagnose/fold";
import { CHECK_NAME } from "@/domains/diagnose/manifest";
import { DIAGNOSE_FORMAT } from "@/domains/diagnose/report";
import {
  CHECK_RECORD_FIELDS,
  type CheckRecord,
  type DiagnoseReport,
  OVERALL_VERDICT,
  VERDICT_BUCKET,
} from "@/domains/diagnose/types";
import { DIAGNOSE_CLI } from "@/interfaces/cli/diagnose";
import {
  createSharedDiagnoseWorkspace,
  runDiagnoseCli,
  type SharedDiagnoseWorkspace,
} from "@testing/harnesses/diagnose/cli";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

describe("spx diagnose packaged executable boundary", () => {
  let workspace: SharedDiagnoseWorkspace | undefined;

  beforeAll(async () => {
    workspace = await createSharedDiagnoseWorkspace();
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    await workspace?.dispose();
  });

  function requireWorkspace(): SharedDiagnoseWorkspace {
    if (workspace === undefined) throw new Error("Shared diagnose workspace was not initialized");
    return workspace;
  }

  function parseSingleSpxCheckReport(stdout: string, exitCode: number, expectedFloor: string): CheckRecord {
    const parsed = JSON.parse(stdout) as DiagnoseReport;
    const expectedOverall = foldOverallVerdict(parsed.checks.map((entry) => entry.bucket));
    const [onlyCheck] = parsed.checks;

    expect(Object.values(OVERALL_VERDICT)).toContain(parsed.overall);
    expect(parsed.checks).toHaveLength(1);
    expect(Object.keys(onlyCheck).sort((left, right) => left.localeCompare(right))).toEqual(
      [...CHECK_RECORD_FIELDS].sort((left, right) => left.localeCompare(right)),
    );
    expect(onlyCheck.name).toBe(CHECK_NAME.SPX_REACHABILITY);
    expect(Object.values(VERDICT_BUCKET)).toContain(onlyCheck.bucket);
    expect(onlyCheck.readings.floor).toBe(expectedFloor);
    expect(parsed.overall).toBe(expectedOverall);
    expect(exitCode).toBe(overallExitCode(expectedOverall));
    return onlyCheck;
  }

  it("resolves spx.config diagnose facts through the packaged executable and exits keyed to the folded verdict", async () => {
    const fixture = requireWorkspace();
    const run = await runDiagnoseCli([DIAGNOSE_CLI.FORMAT_FLAG, DIAGNOSE_FORMAT.JSON], { cwd: fixture.configuredDir });
    const check = parseSingleSpxCheckReport(run.stdout, run.exitCode, fixture.configuredFloor);
    expect(check.verdict).not.toBe(SPX_REACHABILITY_VERDICT.PRESENT);
  });

  it("evaluates a supplied --manifest through the packaged executable and exits keyed to the folded verdict", async () => {
    const fixture = requireWorkspace();
    const run = await runDiagnoseCli([
      DIAGNOSE_CLI.MANIFEST_FLAG,
      fixture.spxReachabilityManifest,
      DIAGNOSE_CLI.FORMAT_FLAG,
      DIAGNOSE_FORMAT.JSON,
    ]);
    parseSingleSpxCheckReport(run.stdout, run.exitCode, fixture.spxFloor);
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SPX_REACHABILITY_VERDICT } from "@/domains/diagnose/checks/spx-reachability";
import { foldOverallVerdict, overallExitCode } from "@/domains/diagnose/fold";
import { CHECK_NAME } from "@/domains/diagnose/manifest";
import { DIAGNOSE_FORMAT } from "@/domains/diagnose/report";
import {
  CHECK_RECORD_FIELDS,
  type DiagnoseReport,
  OVERALL_VERDICT,
  type OverallVerdict,
  VERDICT_BUCKET,
} from "@/domains/diagnose/types";
import { DIAGNOSE_CLI } from "@/interfaces/cli/diagnose";
import {
  createSharedDiagnoseWorkspace,
  runDiagnoseCli,
  type SharedDiagnoseWorkspace,
} from "@testing/harnesses/diagnose/cli";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

let workspace: SharedDiagnoseWorkspace;

beforeAll(async () => {
  workspace = await createSharedDiagnoseWorkspace();
}, VITEST_TEST_TIMEOUT);

afterAll(async () => {
  await workspace.dispose();
});

function expectSchemaValidReport(report: DiagnoseReport): void {
  expect(Object.values(OVERALL_VERDICT)).toContain(report.overall);
  for (const check of report.checks) {
    expect(Object.keys(check).sort((a, b) => a.localeCompare(b))).toEqual(
      [...CHECK_RECORD_FIELDS].sort((a, b) => a.localeCompare(b)),
    );
    expect(Object.values(CHECK_NAME)).toContain(check.name);
    expect(Object.values(VERDICT_BUCKET)).toContain(check.bucket);
  }
}

function foldedOverall(report: DiagnoseReport): OverallVerdict {
  return foldOverallVerdict(report.checks.map((check) => check.bucket));
}

function expectExitCodeKeyedToFold(result: { readonly exitCode: number }, report: DiagnoseReport): void {
  expect(result.exitCode).toBe(overallExitCode(foldedOverall(report)));
}

describe("spx diagnose packaged executable boundary", () => {
  it("resolves spx.config diagnose facts through the packaged executable and exits keyed to the folded verdict", async () => {
    const result = await runDiagnoseCli([DIAGNOSE_CLI.FORMAT_FLAG, DIAGNOSE_FORMAT.JSON], {
      cwd: workspace.configuredDir,
    });

    const report = JSON.parse(result.stdout) as DiagnoseReport;
    expectSchemaValidReport(report);
    expect(report.checks.map((check) => check.name)).toEqual([CHECK_NAME.SPX_REACHABILITY]);
    expect(report.checks[0].readings.floor).toBe(workspace.configuredFloor);
    expect(report.overall).toBe(foldedOverall(report));
    expectExitCodeKeyedToFold(result, report);
    expect(report.checks[0].verdict).not.toBe(SPX_REACHABILITY_VERDICT.PRESENT);
  });

  it("evaluates a supplied --manifest through the packaged executable and exits keyed to the folded verdict", async () => {
    const result = await runDiagnoseCli([
      DIAGNOSE_CLI.MANIFEST_FLAG,
      workspace.spxReachabilityManifest,
      DIAGNOSE_CLI.FORMAT_FLAG,
      DIAGNOSE_FORMAT.JSON,
    ]);

    const report = JSON.parse(result.stdout) as DiagnoseReport;
    expectSchemaValidReport(report);
    expect(report.checks).toHaveLength(1);
    expect(report.checks[0].name).toBe(CHECK_NAME.SPX_REACHABILITY);
    expect(report.checks[0].readings.floor).toBe(workspace.spxFloor);
    expect(report.overall).toBe(foldedOverall(report));
    expectExitCodeKeyedToFold(result, report);
  });
});

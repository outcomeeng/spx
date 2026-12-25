import { basename, dirname, join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VERIFY_BATCH_ERROR, VERIFY_BATCH_EXIT_CODE } from "@/commands/verify/batch-seal";
import {
  VERIFY_CLI_ERROR,
  VERIFY_CLI_EXIT_CODE,
  VERIFY_STATUS_REPORT_FIELD,
  VERIFY_WRITE_DIRECTORY_ROLE,
  type VerifyPathsReport,
  type VerifyStatusReport,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  BATCH_SEAL_MANIFEST_FIELD,
  BATCH_SEAL_RESULT_STATUS,
  BATCH_SEAL_SCHEMA_VERSION,
  type BatchSealReport,
} from "@/domains/verify/batch-seal";
import {
  VERIFY_INPUT_SOURCE,
  VERIFY_PAYLOAD_PATH,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { VERIFY_CLI } from "@/interfaces/cli/verify";
import { STATE_STORE_SCOPE_PATH } from "@/lib/state-store";
import { RUN_PAYLOAD_REPORTING_FIXTURE } from "@testing/fixtures/verify/record-run/run-payload-reporting";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { composeVerifierOperand, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { type BuiltRecordRunFixture, createBuiltRecordRunFixture, flagOf } from "@testing/harnesses/verify/built-cli";
import { samplePayloadFileName } from "@testing/harnesses/verify/payload-run";
import { REPOSITORY_STATE_ENTRY_KIND, type RepositoryStateEntry } from "@testing/harnesses/verify/run-repositories";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

const pathsOf = (kind: string, state: readonly RepositoryStateEntry[]): string[] =>
  state.filter((entry) => entry.kind === kind).map((entry) => entry.path);

describe("record-run real-boundary agreement through the built executable", () => {
  let fixture: BuiltRecordRunFixture;

  beforeAll(async () => {
    fixture = await createBuiltRecordRunFixture();
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    await fixture?.dispose();
  });

  it("batch-seals-and-isolates: packaged CLI agrees end-to-end across paths, start --change, batch --manifest, and status", async () => {
    const observation = fixture.pathsAgainstStart;
    expect(pathsOf(REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, observation.stateBeforePaths)).not.toContain(
      join(observation.productDir, STATE_STORE_SCOPE_PATH.SPX_DIR),
    );
    expect(observation.paths.exitCode, observation.paths.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(observation.stateAfterPaths).toEqual(observation.stateBeforePaths);

    const pathsReport = JSON.parse(observation.paths.stdout) as VerifyPathsReport;
    const payloadRoots = pathsReport.writeDirectories
      .filter((directory) => directory.role === VERIFY_WRITE_DIRECTORY_ROLE.PAYLOADS)
      .map((directory) => directory.path);
    expect(payloadRoots).toHaveLength(1);
    expect(observation.start.exitCode, observation.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(basename(observation.startReport.payloadDirectory)).toBe(
      `${VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX}${observation.startReport.runToken}`,
    );
    expect(dirname(observation.startReport.payloadDirectory)).toBe(payloadRoots[0]);
    expect(pathsOf(REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, observation.stateAfterStart)).toContain(
      observation.startReport.payloadDirectory,
    );
    expect(observation.statusReport[VERIFY_STATUS_REPORT_FIELD.CHANGE]).toBe(observation.change);

    const scopeFile = RUN_PAYLOAD_REPORTING_FIXTURE.filePath;
    const change = sampleGeneratedValue(VERIFY_TEST_GENERATOR.changeIdentity());
    const verifier = composeVerifierOperand(sampleGeneratedValue(VERIFY_TEST_GENERATOR.verifier()));
    const validId = sampleGeneratedValue(VERIFY_TEST_GENERATOR.idempotencyKey());
    const malformedId = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.idempotencyKey().filter((value) => value !== validId),
    );
    const auditScope = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, scopeFile),
    );
    const invalidTerminalStatus = sampleGeneratedValue(arbitraryDomainLiteral());
    const manifestContent = JSON.stringify({
      [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
      [BATCH_SEAL_MANIFEST_FIELD.DEFAULTS]: {
        [BATCH_SEAL_MANIFEST_FIELD.CHANGE]: change,
        [BATCH_SEAL_MANIFEST_FIELD.VERIFIER]: verifier,
        [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
        [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
      },
      [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [
        {
          [BATCH_SEAL_MANIFEST_FIELD.ID]: validId,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scopeFile,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: auditScope }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
        },
        {
          [BATCH_SEAL_MANIFEST_FIELD.ID]: malformedId,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: scopeFile,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: sampleGeneratedValue(arbitraryDomainLiteral()),
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: auditScope }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: invalidTerminalStatus,
        },
      ],
    });
    const manifestName = await fixture.stageCheckoutPayload(manifestContent);

    const batchRun = await fixture.run(
      [VERIFY_CLI.batchCommandName],
      [flagOf(VERIFY_CLI.manifestOption), manifestName],
    );

    expect(batchRun.exitCode, batchRun.stderr).toBe(VERIFY_BATCH_EXIT_CODE.PARTIAL_FAILURE);
    expect(batchRun.stderr.length).toBeGreaterThan(0);
    const report = JSON.parse(batchRun.stdout) as BatchSealReport;
    expect(report.schemaVersion).toBe(BATCH_SEAL_SCHEMA_VERSION);
    expect(report.total).toBe(2);
    expect(report.sealed).toBe(1);
    expect(report.failed).toBe(1);
    expect(report.results).toHaveLength(2);

    const [first, second] = report.results;
    expect(first).toMatchObject({
      index: 0,
      id: validId,
      status: BATCH_SEAL_RESULT_STATUS.SEALED,
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      findingCount: 0,
      resolvedScope: [scopeFile],
    });
    expect(second).toMatchObject({
      index: 1,
      id: malformedId,
      status: BATCH_SEAL_RESULT_STATUS.FAILED,
    });
    if (first.status !== BATCH_SEAL_RESULT_STATUS.SEALED || second.status !== BATCH_SEAL_RESULT_STATUS.FAILED) {
      throw new Error("unexpected batch result variants");
    }
    expect(second.runToken).not.toBeNull();
    expect(second.error.length).toBeGreaterThan(0);

    const [statusRun, preflightRejected] = await Promise.all([
      fixture.run([VERIFY_CLI.statusCommandName], [
        flagOf(VERIFY_CLI.verificationTypeOption),
        VERIFY_VERIFICATION_TYPE.AUDIT,
        flagOf(VERIFY_CLI.scopeTypeOption),
        VERIFY_SCOPE_TYPE.FILE,
        flagOf(VERIFY_CLI.scopeOption),
        scopeFile,
        flagOf(VERIFY_CLI.runOption),
        first.runToken,
      ]),
      fixture.run(
        [VERIFY_CLI.batchCommandName],
        [flagOf(VERIFY_CLI.manifestOption), VERIFY_INPUT_SOURCE.STDIN],
        "{ invalid-json",
      ),
    ]);

    expect(statusRun.exitCode, statusRun.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const statusReport = JSON.parse(statusRun.stdout) as VerifyStatusReport;
    expect(statusReport.sealed).toBe(true);
    expect(statusReport.runToken).toBe(first.runToken);

    expect(preflightRejected.exitCode).toBe(VERIFY_BATCH_EXIT_CODE.PREFLIGHT_ERROR);
    expect(preflightRejected.stdout).toHaveLength(0);
    expect(preflightRejected.stderr).toContain(VERIFY_BATCH_ERROR.ENVELOPE_INVALID);
  });

  it("run-relative-payload-contained: rejects a --run-payload name resolving outside the run's payload directory (traversal, absolute, and symlink) on scope add, finding add, and finish", async () => {
    const { runSelectors } = fixture.pathsAgainstStart;
    const { outsidePath, linkName } = await fixture.stageEscapingPayload();
    const escapingNames = [`../${samplePayloadFileName()}`, outsidePath, linkName];

    const attempts = await Promise.all(
      escapingNames.flatMap((name) => [
        ...([VERIFY_CLI.scopeCommandName, VERIFY_CLI.findingCommandName] as const).map(async (commandPath) => ({
          label: `${commandPath} ${name}`,
          result: await fixture.run([commandPath, VERIFY_CLI.addCommandName], [
            ...runSelectors,
            flagOf(VERIFY_CLI.runPayloadOption),
            name,
            ...fixture.idempotencyOption(),
          ]),
        })),
        (async () => ({
          label: `${VERIFY_CLI.finishCommandName} ${name}`,
          result: await fixture.run([VERIFY_CLI.finishCommandName], [
            ...runSelectors,
            flagOf(VERIFY_CLI.terminalStatusOption),
            JOURNAL_RUN_STATE_STATUS.REJECTED,
            flagOf(VERIFY_CLI.runPayloadOption),
            name,
          ]),
        }))(),
      ]),
    );

    for (const attempt of attempts) {
      expect(attempt.result.exitCode, attempt.label).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(attempt.result.stderr, attempt.label).toContain(VERIFY_CLI_ERROR.RUN_PAYLOAD_REJECTED);
    }
  });
});

import { basename, dirname, join, sep } from "node:path";

import { describe, expect, it } from "vitest";

import {
  VERIFY_ACCOUNTING_ENTRY_FIELD,
  VERIFY_CLI_EXIT_CODE,
  VERIFY_PATHS_REPORT_FIELD,
  VERIFY_RECONCILE_REPORT_FIELD,
  VERIFY_START_REPORT_FIELD,
  VERIFY_WRITE_DIRECTORY_FIELD,
  VERIFY_WRITE_DIRECTORY_ROLE,
  type VerifyPathsReport,
  type VerifyStartReport,
  type VerifyStatusReport,
} from "@/commands/verify/cli";
import { VERIFY_RECONCILIATION_RESULT_FIELD } from "@/domains/verify/reconciliation";
import {
  VERIFY_EXPECTATIONS_FIELD,
  VERIFY_EXPECTATIONS_SCHEMA_VERSION,
  VERIFY_INPUT_SOURCE,
  VERIFY_PAYLOAD_PATH,
  VERIFY_SCOPE_PAYLOAD_FIELD,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { VERIFY_CLI } from "@/interfaces/cli/verify";
import { STATE_STORE_SCOPE_PATH } from "@/lib/state-store";
import { RUN_PAYLOAD_REPORTING_FIXTURE } from "@testing/fixtures/verify/record-run/run-payload-reporting";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { sampleVerifyTestValue, VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { cliFlagOf, createInMemoryVerifyCli, type InMemoryVerifyCli } from "@testing/harnesses/verify/in-memory-cli";
import { samplePayloadFileName } from "@testing/harnesses/verify/payload-run";
import { REPOSITORY_STATE_ENTRY_KIND, type RepositoryStateEntry } from "@testing/harnesses/verify/run-repositories";
import { SCRIPTED_REMOVAL } from "@testing/harnesses/verify/scripted-repository";

const pathsOf = (kind: string, state: readonly RepositoryStateEntry[]): string[] =>
  state.filter((entry) => entry.kind === kind).map((entry) => entry.path);

function changesetReviewSelectors(baseCommit: string, headCommit: string): readonly string[] {
  return [
    cliFlagOf(VERIFY_CLI.verificationTypeOption),
    VERIFY_VERIFICATION_TYPE.REVIEW,
    cliFlagOf(VERIFY_CLI.scopeTypeOption),
    VERIFY_SCOPE_TYPE.CHANGESET,
    cliFlagOf(VERIFY_CLI.scopeOption),
    `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${headCommit}`,
  ];
}

async function startBoundReviewRun(
  cli: InMemoryVerifyCli,
  baseCommit: string,
  headCommit: string,
  judgedPaths: readonly string[],
  expectationsFile: string,
): Promise<
  { readonly runSelectors: readonly string[]; readonly finish: () => ReturnType<InMemoryVerifyCli["runVerify"]> }
> {
  const selectors = changesetReviewSelectors(baseCommit, headCommit);
  const scopeIdentity = `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${headCommit}`;
  const evidence = sampleVerifyTestValue(
    VERIFY_TEST_GENERATOR.judgedEvidenceTerminalCase(VERIFY_VERIFICATION_TYPE.REVIEW, scopeIdentity, judgedPaths),
  );
  const start = await cli.runVerify(
    [VERIFY_CLI.startCommandName],
    [
      ...selectors,
      cliFlagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
      cliFlagOf(VERIFY_CLI.expectationsOption),
      expectationsFile,
    ],
    { input: JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())) },
  );
  expect(start.exitCode, start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const report = JSON.parse(start.stdout) as VerifyStartReport;
  const runSelectors = [...selectors, cliFlagOf(VERIFY_CLI.runOption), report.runToken];
  const scopeAdd = await cli.runVerify(
    [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName],
    [
      ...runSelectors,
      cliFlagOf(VERIFY_CLI.payloadOption),
      VERIFY_INPUT_SOURCE.STDIN,
      cliFlagOf(VERIFY_CLI.idempotencyKeyOption),
      sampleVerifyTestValue(VERIFY_TEST_GENERATOR.argvIdempotencyKey()),
    ],
    { input: JSON.stringify(evidence.payload) },
  );
  expect(scopeAdd.exitCode, scopeAdd.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const findingAdd = await cli.runVerify(
    [VERIFY_CLI.findingCommandName, VERIFY_CLI.addCommandName],
    [
      ...runSelectors,
      cliFlagOf(VERIFY_CLI.payloadOption),
      VERIFY_INPUT_SOURCE.STDIN,
      cliFlagOf(VERIFY_CLI.idempotencyKeyOption),
      sampleVerifyTestValue(VERIFY_TEST_GENERATOR.argvIdempotencyKey()),
    ],
    { input: JSON.stringify(evidence.finding) },
  );
  expect(findingAdd.exitCode, findingAdd.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
  return {
    runSelectors,
    finish: () =>
      cli.runVerify(
        [VERIFY_CLI.finishCommandName],
        [
          ...runSelectors,
          cliFlagOf(VERIFY_CLI.terminalStatusOption),
          evidence.terminalStatus,
          cliFlagOf(VERIFY_CLI.terminalMetadataOption),
          VERIFY_INPUT_SOURCE.STDIN,
        ],
        { input: JSON.stringify(evidence.terminalMetadata) },
      ),
  };
}

describe("record-run lifecycle scenarios (L1 in-memory)", () => {
  it("run-paths-report & start-reports-payload-directory: reports the three absent write directories without writing, then start creates the run payload directory inside them", async () => {
    const cli = await createInMemoryVerifyCli();
    const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
    cli.repository.commit({ [RUN_PAYLOAD_REPORTING_FIXTURE.filePath]: commitMessage }, commitMessage);
    const reportingSelectors = [
      cliFlagOf(VERIFY_CLI.verificationTypeOption),
      RUN_PAYLOAD_REPORTING_FIXTURE.verificationType,
      cliFlagOf(VERIFY_CLI.scopeTypeOption),
      VERIFY_SCOPE_TYPE.FILE,
      cliFlagOf(VERIFY_CLI.scopeOption),
      RUN_PAYLOAD_REPORTING_FIXTURE.filePath,
    ];

    const stateBeforePaths = await cli.snapshotTree();
    expect(pathsOf(REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, stateBeforePaths)).not.toContain(
      join(cli.productDir, STATE_STORE_SCOPE_PATH.SPX_DIR),
    );

    const pathsRun = await cli.runVerify([VERIFY_CLI.pathsCommandName], reportingSelectors);
    const stateAfterPaths = await cli.snapshotTree();
    expect(pathsRun.exitCode, pathsRun.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(stateAfterPaths).toEqual(stateBeforePaths);

    const report = JSON.parse(pathsRun.stdout) as VerifyPathsReport;
    expect(Object.keys(report)).toEqual(
      expect.arrayContaining([
        VERIFY_PATHS_REPORT_FIELD.RESOLVED_SCOPE,
        VERIFY_PATHS_REPORT_FIELD.BRANCH_SLUG,
        VERIFY_PATHS_REPORT_FIELD.WRITE_DIRECTORIES,
      ]),
    );
    expect(report.resolvedScope.scopeType).toBe(VERIFY_SCOPE_TYPE.FILE);
    expect(report.resolvedScope.scopeIdentity).toBe(RUN_PAYLOAD_REPORTING_FIXTURE.filePath);
    expect(report.branchSlug).not.toHaveLength(0);
    expect(report.writeDirectories).toHaveLength(3);
    expect(report.writeDirectories.map((directory) => directory.role)).toEqual(
      expect.arrayContaining([
        VERIFY_WRITE_DIRECTORY_ROLE.JOURNAL_RUNS,
        VERIFY_WRITE_DIRECTORY_ROLE.VERIFICATION_CONTEXT,
        VERIFY_WRITE_DIRECTORY_ROLE.PAYLOADS,
      ]),
    );

    const startRun = await cli.runVerify(
      [VERIFY_CLI.startCommandName],
      [...reportingSelectors, cliFlagOf(VERIFY_CLI.inputOption), VERIFY_INPUT_SOURCE.STDIN],
      { input: RUN_PAYLOAD_REPORTING_FIXTURE.input },
    );
    const stateAfterStart = await cli.snapshotTree();
    expect(startRun.exitCode, startRun.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);

    const started = JSON.parse(startRun.stdout) as VerifyStartReport;
    expect(Object.keys(started)).toEqual(expect.arrayContaining(Object.values(VERIFY_START_REPORT_FIELD)));

    const directoriesBefore = pathsOf(REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, stateBeforePaths);
    const directoriesAfterStart = pathsOf(REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, stateAfterStart);
    const filesBefore = pathsOf(REPOSITORY_STATE_ENTRY_KIND.FILE, stateBeforePaths);
    const directoriesStartCreated = directoriesAfterStart.filter((path) => !directoriesBefore.includes(path));
    const filesStartCreated = pathsOf(REPOSITORY_STATE_ENTRY_KIND.FILE, stateAfterStart)
      .filter((path) => !filesBefore.includes(path));

    const payloadRoots = report.writeDirectories
      .filter((directory) => directory.role === VERIFY_WRITE_DIRECTORY_ROLE.PAYLOADS)
      .map((directory) => directory.path);
    expect(payloadRoots).toHaveLength(1);
    expect(basename(started.payloadDirectory)).toBe(
      `${VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX}${started.runToken}`,
    );
    expect(dirname(started.payloadDirectory)).toBe(payloadRoots[0]);
    expect(directoriesAfterStart).toContain(started.payloadDirectory);

    for (const directory of report.writeDirectories) {
      expect(Object.keys(directory)).toEqual(expect.arrayContaining(Object.values(VERIFY_WRITE_DIRECTORY_FIELD)));
      expect(directory.exists).toBe(false);
      expect(Array.isArray(directory.missingDirectories)).toBe(true);
      expect(directory.path).toContain(`${sep}${report.branchSlug}${sep}`);
      expect(directoriesAfterStart).toContain(directory.path);
      if (directory.role === VERIFY_WRITE_DIRECTORY_ROLE.PAYLOADS) {
        expect(dirname(started.payloadDirectory)).toBe(directory.path);
        expect(directoriesAfterStart).toContain(started.payloadDirectory);
      } else {
        expect(filesStartCreated.some((file) => file.startsWith(`${directory.path}${sep}`))).toBe(true);
      }
      const createdOnTheWay = directoriesStartCreated
        .filter((created) => directory.path === created || directory.path.startsWith(`${created}${sep}`))
        .sort((left, right) => left.length - right.length);
      expect(directory.missingDirectories).toEqual(createdOnTheWay);
    }
  });

  it("reconcile and finish report an unjudged changed path as unaccounted, exit non-zero, and leave the run unsealed", async () => {
    const cli = await createInMemoryVerifyCli();
    const baseCommit = cli.repository.headCommit();
    const comparison = sampleGeneratedValue(
      CHANGE_RUNS_TEST_GENERATOR.runComparison().filter(
        (candidate) => !candidate.files.some((file) => file.path === RUN_PAYLOAD_REPORTING_FIXTURE.filePath),
      ),
    );
    const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
    const changes: Record<string, string> = { [RUN_PAYLOAD_REPORTING_FIXTURE.filePath]: commitMessage };
    for (const file of comparison.files) changes[file.path] = file.content;
    const headCommit = cli.repository.commit(changes, commitMessage);

    const expectationsFile = join(cli.productDir, samplePayloadFileName());
    await cli.writeFile(
      expectationsFile,
      JSON.stringify({ [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION }),
    );
    const allChangedPaths = [RUN_PAYLOAD_REPORTING_FIXTURE.filePath, ...comparison.files.map((file) => file.path)];
    const unaccountedPath = comparison.secondOnlyPath;

    const bound = await startBoundReviewRun(
      cli,
      baseCommit,
      headCommit,
      allChangedPaths.filter((path) => path !== unaccountedPath),
      expectationsFile,
    );

    const reconcile = await cli.runVerify([VERIFY_CLI.reconcileCommandName], bound.runSelectors);
    const finish = await bound.finish();
    const status = await cli.runVerify([VERIFY_CLI.statusCommandName], bound.runSelectors);

    expect(reconcile.exitCode, reconcile.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    const reconcileResult = JSON.parse(reconcile.stdout);
    expect(reconcileResult[VERIFY_RECONCILIATION_RESULT_FIELD.UNACCOUNTED]).toStrictEqual([unaccountedPath]);
    expect(reconcileResult[VERIFY_RECONCILIATION_RESULT_FIELD.RECONCILED]).toBe(false);

    expect(finish.exitCode, finish.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    const finishResult = JSON.parse(finish.stdout);
    expect(finishResult[VERIFY_RECONCILIATION_RESULT_FIELD.UNACCOUNTED]).toStrictEqual([unaccountedPath]);
    expect(status.exitCode, status.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect((JSON.parse(status.stdout) as VerifyStatusReport).sealed).toBe(false);
  });

  it("finish-names-accounting-field: names an unjudged held path with judgedPaths and an unjudged deleted path with judgedDeletions, exits non-zero, and leaves the run unsealed", async () => {
    const cli = await createInMemoryVerifyCli();
    const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
    const initialCommit = cli.repository.commit(
      { [RUN_PAYLOAD_REPORTING_FIXTURE.filePath]: commitMessage },
      commitMessage,
    );
    const comparison = sampleGeneratedValue(
      CHANGE_RUNS_TEST_GENERATOR.runComparison().filter(
        (candidate) => !candidate.files.some((file) => file.path === RUN_PAYLOAD_REPORTING_FIXTURE.filePath),
      ),
    );
    const fileChanges: Record<string, string> = {};
    for (const file of comparison.files) fileChanges[file.path] = file.content;
    cli.repository.commit(fileChanges, commitMessage);
    const deletedCommit = cli.repository.commit(
      { [RUN_PAYLOAD_REPORTING_FIXTURE.filePath]: SCRIPTED_REMOVAL },
      sampleGeneratedValue(arbitraryDomainLiteral()),
    );

    const expectationsFile = join(cli.productDir, samplePayloadFileName());
    await cli.writeFile(
      expectationsFile,
      JSON.stringify({ [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION }),
    );
    const heldPaths = comparison.files.map((file) => file.path);
    const unaccountedPath = comparison.secondOnlyPath;
    const unaccountedDeletedPath = RUN_PAYLOAD_REPORTING_FIXTURE.filePath;

    const bound = await startBoundReviewRun(
      cli,
      initialCommit,
      deletedCommit,
      heldPaths.filter((path) => path !== unaccountedPath),
      expectationsFile,
    );

    const finish = await bound.finish();
    const status = await cli.runVerify([VERIFY_CLI.statusCommandName], bound.runSelectors);

    expect(finish.exitCode, finish.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    const result = JSON.parse(finish.stdout);
    expect(new Set(result[VERIFY_RECONCILIATION_RESULT_FIELD.UNACCOUNTED])).toStrictEqual(
      new Set([unaccountedPath, unaccountedDeletedPath]),
    );
    expect(new Set(result[VERIFY_RECONCILE_REPORT_FIELD.ACCOUNTING_FIELDS])).toStrictEqual(
      new Set([
        {
          [VERIFY_ACCOUNTING_ENTRY_FIELD.PATH]: unaccountedPath,
          [VERIFY_ACCOUNTING_ENTRY_FIELD.FIELD]: VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS,
        },
        {
          [VERIFY_ACCOUNTING_ENTRY_FIELD.PATH]: unaccountedDeletedPath,
          [VERIFY_ACCOUNTING_ENTRY_FIELD.FIELD]: VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_DELETIONS,
        },
      ]),
    );
    expect(status.exitCode, status.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect((JSON.parse(status.stdout) as VerifyStatusReport).sealed).toBe(false);
  });
});

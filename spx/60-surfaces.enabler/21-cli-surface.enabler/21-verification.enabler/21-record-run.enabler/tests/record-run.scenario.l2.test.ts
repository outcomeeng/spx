import { basename, dirname, join, sep } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { VERIFY_BATCH_ERROR, VERIFY_BATCH_EXIT_CODE } from "@/commands/verify/batch-seal";
import {
  VERIFY_ACCOUNTING_ENTRY_FIELD,
  VERIFY_CLI_ERROR,
  VERIFY_CLI_EXIT_CODE,
  VERIFY_PATHS_REPORT_FIELD,
  VERIFY_RECONCILE_REPORT_FIELD,
  VERIFY_START_REPORT_FIELD,
  VERIFY_STATUS_REPORT_FIELD,
  VERIFY_WRITE_DIRECTORY_FIELD,
  VERIFY_WRITE_DIRECTORY_ROLE,
  type VerifyAppendReport,
  type VerifyFinishReport,
  type VerifyPathsReport,
  type VerifyStartReport,
  type VerifyStatusReport,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  BATCH_SEAL_MANIFEST_FIELD,
  BATCH_SEAL_RESULT_STATUS,
  BATCH_SEAL_SCHEMA_VERSION,
  type BatchSealReport,
} from "@/domains/verify/batch-seal";
import { VERIFY_RECONCILIATION_RESULT_FIELD } from "@/domains/verify/reconciliation";
import {
  evidenceValidatorFor,
  VERIFY_INPUT_SOURCE,
  VERIFY_PAYLOAD_PATH,
  VERIFY_SCOPE_PAYLOAD_FIELD,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
  type VerifyVerificationType,
} from "@/domains/verify/verify";
import { SPX_GLOBAL_OPTIONS } from "@/interfaces/cli/product-context";
import { EVIDENCE_PAYLOAD_HELP, VERIFICATION_RUN_CLI_SURFACE, VERIFY_CLI } from "@/interfaces/cli/verify";
import { STATE_STORE_SCOPE_PATH } from "@/lib/state-store";
import { RUN_PAYLOAD_REPORTING_FIXTURE } from "@testing/fixtures/verify/record-run/run-payload-reporting";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitraryArgvSafeToken,
  composeVerifierOperand,
  sampleVerifyTestValue,
  VERIFY_TEST_GENERATOR,
} from "@testing/generators/verify/verify";
import {
  type BuiltRecordRunFixture,
  type BuiltRunHelp,
  createBuiltRecordRunFixture,
  flagOf,
} from "@testing/harnesses/verify/built-cli";
import {
  enumeratedValueCandidates,
  EVIDENCE_HELP_KIND,
  type EvidenceHelpCase,
  evidenceHelpCases,
  type EvidenceHelpKind,
  evidenceRejectionReason,
  helpAllowedValues,
  helpFieldLine,
  helpOptionFlags,
  helpSectionLines,
  payloadFieldPaths,
  rejectedFieldPaths,
  rejectsAsUnknownOption,
  stringAt,
  unenumeratedValue,
  withField,
  withoutField,
} from "@testing/harnesses/verify/evidence-help";
import { isDirectory, withReadOnlyDirectory } from "@testing/harnesses/verify/payload-directory";
import { samplePayloadFileName } from "@testing/harnesses/verify/payload-run";
import { observeVerificationInvocation } from "@testing/harnesses/verify/rejected-invocation";
import { REPOSITORY_STATE_ENTRY_KIND, type RepositoryStateEntry } from "@testing/harnesses/verify/run-repositories";
import { VITEST_TEST_TIMEOUT } from "@testing/vitest-policy";

const pathsOf = (kind: string, state: readonly RepositoryStateEntry[]): string[] =>
  state.filter((entry) => entry.kind === kind).map((entry) => entry.path);

function helpOf(helps: readonly BuiltRunHelp[], commandPath: readonly string[]): string {
  const found = helps.find((entry) => entry.commandPath.join(" ") === commandPath.join(" "));
  if (found === undefined) throw new Error(`no help observed for ${commandPath.join(" ")}`);
  expect(found.help.exitCode, found.help.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
  return found.help.stdout;
}

function registeredTypes(kind: EvidenceHelpKind): VerifyVerificationType[] {
  return Object.values(VERIFY_VERIFICATION_TYPE).filter((type) => evidenceValidatorFor(type, kind) !== undefined);
}

function expectRequiredFieldsNamed(section: readonly string[], helpCase: EvidenceHelpCase): void {
  for (const path of payloadFieldPaths(helpCase.payload)) {
    const reason = evidenceRejectionReason(
      helpCase.verificationType,
      helpCase.kind,
      withoutField(helpCase.payload, path),
    );
    if (reason === undefined) continue;
    for (const name of rejectedFieldPaths(reason)) {
      expect(helpFieldLine(section, name), `${helpCase.verificationType} ${helpCase.kind} help names ${name}`)
        .toBeDefined();
    }
  }
}

function expectEnumeratedValuesListed(section: readonly string[], helpCase: EvidenceHelpCase): void {
  const candidates = enumeratedValueCandidates();
  const outsider = unenumeratedValue(candidates);
  for (const path of payloadFieldPaths(helpCase.payload)) {
    if (stringAt(helpCase.payload, path) === undefined) continue;
    const name = path.join(".");
    const namesField = (value: string): boolean => {
      const reason = evidenceRejectionReason(
        helpCase.verificationType,
        helpCase.kind,
        withField(helpCase.payload, path, value),
      );
      return reason !== undefined && rejectedFieldPaths(reason).includes(name);
    };
    if (!namesField(outsider)) continue;
    const line = helpFieldLine(section, name);
    expect(line, `${helpCase.verificationType} ${helpCase.kind} help names ${name}`).toBeDefined();
    const accepted = candidates.filter((candidate) => !namesField(candidate));
    expect(new Set(helpAllowedValues(line ?? ""))).toStrictEqual(new Set(accepted));
  }
}

describe("record-run lifecycle through the built executable", () => {
  let fixture: BuiltRecordRunFixture;

  beforeAll(async () => {
    fixture = await createBuiltRecordRunFixture();
  }, VITEST_TEST_TIMEOUT);

  afterAll(async () => {
    await fixture?.dispose();
  });

  it("records the Change named by spx verification run start --change, and status reports it back", () => {
    const observation = fixture.startChange;
    expect(observation.start.exitCode, observation.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(observation.status?.exitCode, observation.status?.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(observation.statusReport?.[VERIFY_STATUS_REPORT_FIELD.CHANGE]).toBe(observation.change);
  });

  it("paths rejects invocations missing required options or carrying --run or --input without modifying state", () => {
    for (const observation of fixture.pathsOmittedRejections) {
      expect(observation.run.exitCode, observation.option).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(observation.run.stdout, observation.option).toHaveLength(0);
      expect(observation.run.stderr, observation.option).toContain(flagOf(observation.option));
      expect(observation.stateAfter, observation.option).toEqual(observation.stateBefore);
    }
    for (const observation of fixture.pathsForbiddenRejections) {
      expect(observation.run.exitCode, observation.option).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(observation.run.stdout, observation.option).toHaveLength(0);
      expect(observation.run.stderr, observation.option).toContain(flagOf(observation.option));
      expect(observation.stateAfter, observation.option).toEqual(observation.stateBefore);
    }
  });

  it("run-paths-report: writes one JSON document naming the three absent write directories, exits zero, and creates no file or directory", () => {
    const observation = fixture.pathsAgainstStart;
    expect(pathsOf(REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, observation.stateBeforePaths)).not.toContain(
      join(observation.productDir, STATE_STORE_SCOPE_PATH.SPX_DIR),
    );
    expect(observation.paths.exitCode, observation.paths.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(observation.start.exitCode, observation.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const report = JSON.parse(observation.paths.stdout) as VerifyPathsReport;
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
    expect(observation.stateAfterPaths).toEqual(observation.stateBeforePaths);

    const directoriesBefore = pathsOf(REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, observation.stateBeforePaths);
    const directoriesAfterStart = pathsOf(REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, observation.stateAfterStart);
    const filesBefore = pathsOf(REPOSITORY_STATE_ENTRY_KIND.FILE, observation.stateBeforePaths);
    const directoriesStartCreated = directoriesAfterStart.filter((path) => !directoriesBefore.includes(path));
    const filesStartCreated = pathsOf(REPOSITORY_STATE_ENTRY_KIND.FILE, observation.stateAfterStart)
      .filter((path) => !filesBefore.includes(path));

    const { payloadDirectory } = JSON.parse(observation.start.stdout) as VerifyStartReport;

    report.writeDirectories.forEach((directory) => {
      expect(Object.keys(directory)).toEqual(
        expect.arrayContaining(Object.values(VERIFY_WRITE_DIRECTORY_FIELD)),
      );
      expect(directory.exists).toBe(false);
      expect(Array.isArray(directory.missingDirectories)).toBe(true);
      expect(directory.path).toContain(`${sep}${report.branchSlug}${sep}`);
      expect(directoriesAfterStart).toContain(directory.path);
      if (directory.role === VERIFY_WRITE_DIRECTORY_ROLE.PAYLOADS) {
        expect(dirname(payloadDirectory)).toBe(directory.path);
        expect(directoriesAfterStart).toContain(payloadDirectory);
      } else {
        expect(filesStartCreated.some((file) => file.startsWith(`${directory.path}${sep}`))).toBe(true);
      }
      const createdOnTheWay = directoriesStartCreated
        .filter((created) => directory.path === created || directory.path.startsWith(`${created}${sep}`))
        .sort((left, right) => left.length - right.length);
      expect(directory.missingDirectories).toEqual(createdOnTheWay);
    });
  });

  it("start-reports-payload-directory: reports the run's existing payload directory inside the payloads directory paths reported", () => {
    const observation = fixture.pathsAgainstStart;
    expect(observation.paths.exitCode, observation.paths.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(observation.start.exitCode, observation.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const report = JSON.parse(observation.paths.stdout) as VerifyPathsReport;
    const started = JSON.parse(observation.start.stdout) as VerifyStartReport;
    expect(Object.keys(started)).toEqual(expect.arrayContaining(Object.values(VERIFY_START_REPORT_FIELD)));
    const payloadRoots = report.writeDirectories
      .filter((directory) => directory.role === VERIFY_WRITE_DIRECTORY_ROLE.PAYLOADS)
      .map((directory) => directory.path);
    expect(payloadRoots).toHaveLength(1);
    expect(basename(started.payloadDirectory)).toBe(
      `${VERIFY_PAYLOAD_PATH.RUN_DIRECTORY_PREFIX}${started.runToken}`,
    );
    expect(dirname(started.payloadDirectory)).toBe(payloadRoots[0]);
    expect(pathsOf(REPOSITORY_STATE_ENTRY_KIND.DIRECTORY, observation.stateAfterStart)).toContain(
      started.payloadDirectory,
    );
  });

  it(
    "accepts --expectations on start, rejects it on reconcile and finish without sealing, and enforces reconcile option grammar",
    async () => {
      const bound = fixture.boundEveryChanged;
      const expectationsFlag = flagOf(VERIFY_CLI.expectationsOption);
      const inputFlag = flagOf(VERIFY_CLI.inputOption);

      const reconciled = await fixture.run([VERIFY_CLI.reconcileCommandName], bound.runSelectors);
      const withoutRun = await fixture.run([VERIFY_CLI.reconcileCommandName], bound.selectors);
      const withInput = await fixture.run(
        [VERIFY_CLI.reconcileCommandName],
        [...bound.runSelectors, inputFlag, VERIFY_INPUT_SOURCE.STDIN],
        JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())),
      );
      const reconcileWithExpectations = await fixture.run(
        [VERIFY_CLI.reconcileCommandName],
        [...bound.runSelectors, expectationsFlag, bound.expectationsFile],
      );
      const finishWithExpectations = await fixture.run(
        [VERIFY_CLI.finishCommandName],
        [
          ...bound.runSelectors,
          flagOf(VERIFY_CLI.terminalStatusOption),
          bound.terminalStatus,
          expectationsFlag,
          bound.expectationsFile,
        ],
      );
      const status = await fixture.run([VERIFY_CLI.statusCommandName], bound.runSelectors);

      expect(bound.start.exitCode, bound.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(reconciled.exitCode, reconciled.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(JSON.parse(reconciled.stdout)[VERIFY_RECONCILIATION_RESULT_FIELD.RECONCILED]).toBe(true);
      expect(withoutRun.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(withoutRun.stderr).toContain(flagOf(VERIFY_CLI.runOption));
      expect(withInput.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(withInput.stderr).toContain(inputFlag);
      expect(reconcileWithExpectations.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(reconcileWithExpectations.stderr).toContain(expectationsFlag);
      expect(finishWithExpectations.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(finishWithExpectations.stderr).toContain(expectationsFlag);
      expect((JSON.parse(status.stdout) as VerifyStatusReport).sealed).toBe(false);
    },
  );

  it(
    "reconcile and finish report an unjudged changed path as unaccounted, exit non-zero, and leave the run unsealed",
    async () => {
      const bound = fixture.boundAllButOne;
      const reconcile = await fixture.run([VERIFY_CLI.reconcileCommandName], bound.runSelectors);
      const finish = await fixture.run(
        [VERIFY_CLI.finishCommandName],
        [...bound.runSelectors, flagOf(VERIFY_CLI.terminalStatusOption), bound.terminalStatus],
      );
      const status = await fixture.run([VERIFY_CLI.statusCommandName], bound.runSelectors);

      expect(reconcile.exitCode, reconcile.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      const reconcileResult = JSON.parse(reconcile.stdout);
      expect(reconcileResult[VERIFY_RECONCILIATION_RESULT_FIELD.UNACCOUNTED]).toStrictEqual([bound.unaccountedPath]);
      expect(reconcileResult[VERIFY_RECONCILIATION_RESULT_FIELD.RECONCILED]).toBe(false);

      expect(finish.exitCode, finish.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      const finishResult = JSON.parse(finish.stdout);
      expect(finishResult[VERIFY_RECONCILIATION_RESULT_FIELD.UNACCOUNTED]).toStrictEqual([bound.unaccountedPath]);
      expect(status.exitCode, status.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect((JSON.parse(status.stdout) as VerifyStatusReport).sealed).toBe(false);
    },
  );

  it(
    "finish-names-accounting-field: names an unjudged held path with judgedPaths and an unjudged deleted path with judgedDeletions, exits non-zero, and leaves the run unsealed",
    async () => {
      const bound = fixture.boundHeldAndDeleted;
      const finish = await fixture.run(
        [VERIFY_CLI.finishCommandName],
        [...bound.runSelectors, flagOf(VERIFY_CLI.terminalStatusOption), bound.terminalStatus],
      );
      const status = await fixture.run([VERIFY_CLI.statusCommandName], bound.runSelectors);

      expect(finish.exitCode, finish.stderr).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      const result = JSON.parse(finish.stdout);
      expect(new Set(result[VERIFY_RECONCILIATION_RESULT_FIELD.UNACCOUNTED])).toStrictEqual(
        new Set([bound.unaccountedPath, bound.unaccountedDeletedPath]),
      );
      expect(new Set(result[VERIFY_RECONCILE_REPORT_FIELD.ACCOUNTING_FIELDS])).toStrictEqual(
        new Set([
          {
            [VERIFY_ACCOUNTING_ENTRY_FIELD.PATH]: bound.unaccountedPath,
            [VERIFY_ACCOUNTING_ENTRY_FIELD.FIELD]: VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS,
          },
          {
            [VERIFY_ACCOUNTING_ENTRY_FIELD.PATH]: bound.unaccountedDeletedPath,
            [VERIFY_ACCOUNTING_ENTRY_FIELD.FIELD]: VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_DELETIONS,
          },
        ]),
      );
      expect(status.exitCode, status.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect((JSON.parse(status.stdout) as VerifyStatusReport).sealed).toBe(false);
    },
  );

  it(
    "evidence-help-names-fields: scope add and finding add help name every required payload field, nested fields, and allowed enumerated values",
    () => {
      const kinds: readonly [EvidenceHelpKind, readonly string[]][] = [
        [EVIDENCE_HELP_KIND.SCOPE, [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName]],
        [EVIDENCE_HELP_KIND.FINDING, [VERIFY_CLI.findingCommandName, VERIFY_CLI.addCommandName]],
      ];
      for (const [kind, commandPath] of kinds) {
        const help = helpOf(fixture.helps, commandPath);
        const types = registeredTypes(kind);
        expect(types.length).toBeGreaterThan(0);
        for (const verificationType of types) {
          const section = helpSectionLines(help, verificationType);
          expect(section.length, `${commandPath.join(" ")} help: ${verificationType}`).toBeGreaterThan(0);
          const cases = evidenceHelpCases(verificationType, kind);
          expect(cases.length).toBeGreaterThan(0);
          for (const helpCase of cases) {
            expect(evidenceRejectionReason(verificationType, kind, helpCase.payload)).toBeUndefined();
            expectRequiredFieldsNamed(section, helpCase);
            expectEnumeratedValuesListed(section, helpCase);
          }
        }
      }
      const scopeAccounting = helpSectionLines(
        helpOf(fixture.helps, [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName]),
        EVIDENCE_PAYLOAD_HELP.everyTypeHeading,
      );
      for (const field of Object.values(VERIFY_SCOPE_PAYLOAD_FIELD)) {
        expect(helpFieldLine(scopeAccounting, field)).toBeDefined();
      }
    },
  );

  it(
    "run-help-options-per-command: each run subcommand's help lists every option it accepts and no other, with --change only on start, list, and compare",
    async () => {
      const listedByCommand = fixture.helps.map((entry) => ({
        commandPath: entry.commandPath,
        flags: helpOptionFlags(helpOf(fixture.helps, entry.commandPath)),
      }));
      const everyFlag = [...new Set(listedByCommand.flatMap((entry) => entry.flags))];
      const value = sampleVerifyTestValue(arbitraryArgvSafeToken());
      for (const { commandPath, flags } of listedByCommand) {
        const listedArgv = flags.flatMap((flag) => [flag, value]);
        const commandArgv = [
          VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
          VERIFICATION_RUN_CLI_SURFACE.runCommandName,
          ...commandPath,
        ];
        const listed = await observeVerificationInvocation([...commandArgv, ...listedArgv]);
        for (const flag of flags) {
          expect(rejectsAsUnknownOption(listed.stderr, flag), `${commandPath.join(" ")} ${flag}`).toBe(false);
        }
        for (const flag of everyFlag.filter((candidate) => !flags.includes(candidate))) {
          const unlisted = await observeVerificationInvocation([...commandArgv, ...listedArgv, flag, value]);
          expect(rejectsAsUnknownOption(unlisted.stderr, flag), `${commandPath.join(" ")} ${flag}`).toBe(true);
        }
      }
      const changeFlag = flagOf(VERIFY_CLI.changeOption);
      const withChange = listedByCommand
        .filter((entry) => entry.flags.includes(changeFlag))
        .map((entry) => entry.commandPath.join(" "));
      expect(new Set(withChange)).toStrictEqual(
        new Set([VERIFY_CLI.startCommandName, VERIFY_CLI.listCommandName, VERIFY_CLI.compareCommandName]),
      );
    },
  );

  it("finish-help-accounting: finish help states that judgedPaths accounts for held paths and judgedDeletions for deleted paths", () => {
    const help = helpOf(fixture.helps, [VERIFY_CLI.finishCommandName]).replace(/\s+/g, " ");
    expect(help).toContain(`${VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS} accounts for a changed path the head holds`);
    expect(help).toContain(
      `${VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_DELETIONS} accounts for a path the changeset deletes`,
    );
  });

  it(
    "evidence-add-payload-source: requires exactly one of --payload and --run-payload, beside --idempotency-key, on scope add and finding add",
    async () => {
      const run = await fixture.startPayloadRun();
      const payloadName = await run.stageRunPayload();
      const observations = [];
      for (const commandPath of [VERIFY_CLI.scopeCommandName, VERIFY_CLI.findingCommandName]) {
        const add = [commandPath, VERIFY_CLI.addCommandName];
        observations.push({
          commandPath,
          neither: await run.run(add, [...run.runSelectors, ...run.idempotencyOption()]),
          both: await run.run(
            add,
            [
              ...run.runSelectors,
              flagOf(VERIFY_CLI.payloadOption),
              VERIFY_INPUT_SOURCE.STDIN,
              flagOf(VERIFY_CLI.runPayloadOption),
              payloadName,
              ...run.idempotencyOption(),
            ],
            run.scopeUnit,
          ),
          withoutKey: await run.run(add, [...run.runSelectors, flagOf(VERIFY_CLI.runPayloadOption), payloadName]),
        });
      }

      expect(run.start.exitCode, run.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      for (const observation of observations) {
        for (const rejected of [observation.neither, observation.both]) {
          expect(rejected.exitCode, observation.commandPath).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
          expect(rejected.stderr, observation.commandPath).toContain(VERIFY_CLI_ERROR.PAYLOAD_REQUIRED);
        }
        expect(observation.withoutKey.exitCode, observation.commandPath).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(observation.withoutKey.stderr, observation.commandPath).toContain(
          flagOf(VERIFY_CLI.idempotencyKeyOption),
        );
      }
    },
  );

  it(
    "run-payload-option-grammar: reads --run-payload, --payload from stdin or invocation directory, respects -C, accepts --run-payload on finding add and finish, and rejects conflicting finish sources",
    async () => {
      const run = await fixture.startPayloadRun();
      const payloadName = await run.stageRunPayload();
      const invocationName = samplePayloadFileName();
      const invocationDirectory = await run.stageInvocationDirectoryPayload(invocationName);
      const scopeAdd = [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName];

      const fromRunPayload = await run.run(scopeAdd, [
        ...run.runSelectors,
        flagOf(VERIFY_CLI.runPayloadOption),
        payloadName,
        ...run.idempotencyOption(),
      ]);
      const fromStdin = await run.run(
        scopeAdd,
        [
          ...run.runSelectors,
          flagOf(VERIFY_CLI.payloadOption),
          VERIFY_INPUT_SOURCE.STDIN,
          ...run.idempotencyOption(),
        ],
        run.scopeUnit,
      );
      const fromInvocationDirectory = await run.run(
        scopeAdd,
        [...run.runSelectors, flagOf(VERIFY_CLI.payloadOption), invocationName, ...run.idempotencyOption()],
        undefined,
        invocationDirectory,
      );
      const finishWithBoth = await run.run([VERIFY_CLI.finishCommandName], [
        ...run.runSelectors,
        flagOf(VERIFY_CLI.terminalStatusOption),
        JOURNAL_RUN_STATE_STATUS.REJECTED,
        flagOf(VERIFY_CLI.terminalMetadataOption),
        payloadName,
        flagOf(VERIFY_CLI.runPayloadOption),
        payloadName,
      ]);

      expect(run.start.exitCode, run.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      for (const added of [fromRunPayload, fromStdin, fromInvocationDirectory]) {
        expect(added.exitCode, added.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect((JSON.parse(added.stdout) as VerifyAppendReport).idempotent, added.stdout).toBe(false);
      }
      expect(finishWithBoth.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(finishWithBoth.stderr).toContain(VERIFY_CLI_ERROR.TERMINAL_METADATA_SOURCE_CONFLICT);

      const dashCRun = await fixture.startPayloadRun();
      const dashCInvocationName = samplePayloadFileName();
      const dashCInvocationDir = await dashCRun.stageInvocationDirectoryPayload(dashCInvocationName);
      const metadataName = await dashCRun.stageCheckoutPayload(dashCRun.terminalMetadata);
      const directoryOption = [SPX_GLOBAL_OPTIONS.directory.short, dashCInvocationDir];

      const addedUnderDashC = await dashCRun.run([VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName], [
        ...directoryOption,
        ...dashCRun.runSelectors,
        flagOf(VERIFY_CLI.payloadOption),
        dashCInvocationName,
        ...dashCRun.idempotencyOption(),
      ]);
      const finishedUnderDashC = await dashCRun.run([VERIFY_CLI.finishCommandName], [
        ...directoryOption,
        ...dashCRun.runSelectors,
        flagOf(VERIFY_CLI.terminalStatusOption),
        JOURNAL_RUN_STATE_STATUS.REJECTED,
        flagOf(VERIFY_CLI.terminalMetadataOption),
        metadataName,
      ]);

      expect(dashCRun.start.exitCode, dashCRun.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(addedUnderDashC.exitCode, addedUnderDashC.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect((JSON.parse(addedUnderDashC.stdout) as VerifyAppendReport).idempotent, addedUnderDashC.stdout).toBe(false);
      expect(finishedUnderDashC.exitCode, finishedUnderDashC.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const dashCReport = JSON.parse(finishedUnderDashC.stdout) as VerifyFinishReport;
      expect(dashCReport.sealed).toBe(true);
      expect(dashCReport.terminalMetadata).toEqual(JSON.parse(dashCRun.terminalMetadata));

      const runPayloadOnly = await fixture.startPayloadRun();
      const scopeName = await runPayloadOnly.stageRunPayload();
      const findingName = await runPayloadOnly.stageRunPayload(runPayloadOnly.finding);
      const runMetadataName = await runPayloadOnly.stageRunPayload(runPayloadOnly.terminalMetadata);

      const scopeAdded = await runPayloadOnly.run([VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName], [
        ...runPayloadOnly.runSelectors,
        flagOf(VERIFY_CLI.runPayloadOption),
        scopeName,
        ...runPayloadOnly.idempotencyOption(),
      ]);
      const findingAdded = await runPayloadOnly.run([VERIFY_CLI.findingCommandName, VERIFY_CLI.addCommandName], [
        ...runPayloadOnly.runSelectors,
        flagOf(VERIFY_CLI.runPayloadOption),
        findingName,
        ...runPayloadOnly.idempotencyOption(),
      ]);
      const finished = await runPayloadOnly.run([VERIFY_CLI.finishCommandName], [
        ...runPayloadOnly.runSelectors,
        flagOf(VERIFY_CLI.terminalStatusOption),
        JOURNAL_RUN_STATE_STATUS.REJECTED,
        flagOf(VERIFY_CLI.runPayloadOption),
        runMetadataName,
      ]);

      expect(runPayloadOnly.start.exitCode, runPayloadOnly.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      for (const added of [scopeAdded, findingAdded]) {
        expect(added.exitCode, added.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect((JSON.parse(added.stdout) as VerifyAppendReport).idempotent, added.stdout).toBe(false);
      }
      expect(finished.exitCode, finished.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const finishReport = JSON.parse(finished.stdout) as VerifyFinishReport;
      expect(finishReport.sealed).toBe(true);
      expect(finishReport.terminalMetadata).toEqual(JSON.parse(runPayloadOnly.terminalMetadata));
    },
  );

  it(
    "run-relative-payload-contained: rejects a --run-payload name resolving outside the run's payload directory on scope add, finding add, and finish",
    async () => {
      const run = await fixture.startPayloadRun();
      const { outsidePath, linkName } = await run.stageEscapingPayload();
      const attempts = [];
      for (const name of [`../${samplePayloadFileName()}`, outsidePath, linkName]) {
        for (const commandPath of [VERIFY_CLI.scopeCommandName, VERIFY_CLI.findingCommandName]) {
          attempts.push({
            label: `${commandPath} ${name}`,
            result: await run.run([commandPath, VERIFY_CLI.addCommandName], [
              ...run.runSelectors,
              flagOf(VERIFY_CLI.runPayloadOption),
              name,
              ...run.idempotencyOption(),
            ]),
          });
        }
        attempts.push({
          label: `${VERIFY_CLI.finishCommandName} ${name}`,
          result: await run.run([VERIFY_CLI.finishCommandName], [
            ...run.runSelectors,
            flagOf(VERIFY_CLI.terminalStatusOption),
            JOURNAL_RUN_STATE_STATUS.REJECTED,
            flagOf(VERIFY_CLI.runPayloadOption),
            name,
          ]),
        });
      }

      expect(run.start.exitCode, run.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      for (const attempt of attempts) {
        expect(attempt.result.exitCode, attempt.label).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(attempt.result.stderr, attempt.label).toContain(VERIFY_CLI_ERROR.RUN_PAYLOAD_REJECTED);
      }
    },
  );

  it(
    "payload-removal-diagnostic: writes a diagnostic naming the payload directory to stderr when removal fails while writing the structured result to stdout",
    async () => {
      const run = await fixture.startPayloadRun();
      const payloadDirectory = run.payloadDirectory();
      const scopeAdded = await run.run(
        [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName],
        [
          ...run.runSelectors,
          flagOf(VERIFY_CLI.payloadOption),
          VERIFY_INPUT_SOURCE.STDIN,
          ...run.idempotencyOption(),
        ],
        run.scopeUnit,
      );
      const finished = await withReadOnlyDirectory(
        dirname(payloadDirectory),
        async () =>
          run.run([VERIFY_CLI.finishCommandName], [
            ...run.runSelectors,
            flagOf(VERIFY_CLI.terminalStatusOption),
            JOURNAL_RUN_STATE_STATUS.REJECTED,
          ]),
      );

      expect(run.start.exitCode, run.start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(scopeAdded.exitCode, scopeAdded.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(finished.exitCode, finished.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect((JSON.parse(finished.stdout) as VerifyFinishReport).sealed).toBe(true);
      expect(finished.stderr).toContain(VERIFY_CLI.payloadRemovalDiagnostic);
      expect(finished.stderr).toContain(payloadDirectory);
      expect(await isDirectory(payloadDirectory)).toBe(true);
    },
  );

  it(
    "batch-seals-and-isolates: seals valid file-audit run, isolates malformed sibling with exit 1 and JSON on stdout, streams events to stderr, and rejects malformed stdin with exit 2",
    async () => {
      const payloadRun = await fixture.startPayloadRun();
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
      const manifestName = await payloadRun.stageCheckoutPayload(manifestContent);

      const batchRun = await payloadRun.run(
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

      const statusRun = await payloadRun.run([VERIFY_CLI.statusCommandName], [
        flagOf(VERIFY_CLI.verificationTypeOption),
        VERIFY_VERIFICATION_TYPE.AUDIT,
        flagOf(VERIFY_CLI.scopeTypeOption),
        VERIFY_SCOPE_TYPE.FILE,
        flagOf(VERIFY_CLI.scopeOption),
        scopeFile,
        flagOf(VERIFY_CLI.runOption),
        first.runToken,
      ]);
      expect(statusRun.exitCode, statusRun.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      const statusReport = JSON.parse(statusRun.stdout) as VerifyStatusReport;
      expect(statusReport.sealed).toBe(true);
      expect(statusReport.runToken).toBe(first.runToken);

      const preflightRejected = await payloadRun.run(
        [VERIFY_CLI.batchCommandName],
        [flagOf(VERIFY_CLI.manifestOption), VERIFY_INPUT_SOURCE.STDIN],
        "{ invalid-json",
      );
      expect(preflightRejected.exitCode).toBe(VERIFY_BATCH_EXIT_CODE.PREFLIGHT_ERROR);
      expect(preflightRejected.stdout).toHaveLength(0);
      expect(preflightRejected.stderr).toContain(VERIFY_BATCH_ERROR.ENVELOPE_INVALID);
    },
  );
});

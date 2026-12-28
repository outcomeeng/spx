import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  VERIFY_CLI_ERROR,
  VERIFY_CLI_EXIT_CODE,
  type VerifyAppendReport,
  type VerifyFinishReport,
  type VerifyStartReport,
  type VerifyStatusReport,
} from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import { VERIFY_RECONCILIATION_RESULT_FIELD } from "@/domains/verify/reconciliation";
import {
  evidenceValidatorFor,
  VERIFY_EXPECTATIONS_FIELD,
  VERIFY_EXPECTATIONS_SCHEMA_VERSION,
  VERIFY_INPUT_SOURCE,
  VERIFY_SCOPE_PAYLOAD_FIELD,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
  type VerifyVerificationType,
} from "@/domains/verify/verify";
import { SPX_GLOBAL_OPTIONS } from "@/interfaces/cli/product-context";
import { EVIDENCE_PAYLOAD_HELP, VERIFICATION_RUN_CLI_SURFACE, VERIFY_CLI } from "@/interfaces/cli/verify";
import { RUN_PAYLOAD_REPORTING_FIXTURE } from "@testing/fixtures/verify/record-run/run-payload-reporting";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import {
  arbitraryArgvSafeToken,
  sampleVerifyTestValue,
  VERIFY_TEST_GENERATOR,
  verifyNonNounLocalEvidenceCases,
} from "@testing/generators/verify/verify";
import {
  enumeratedValueCandidates,
  EVIDENCE_HELP_KIND,
  type EvidenceHelpCase,
  evidenceHelpCases,
  type EvidenceHelpKind,
  evidenceRejectionReason,
  helpAllowedValues,
  helpFieldLine,
  helpFieldName,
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
import {
  inspectVerificationEvidenceCommands,
  inspectVerificationRunCommandNames,
  inspectVerificationRunNounGroup,
  recordVerificationRunHandlerOptions,
} from "@testing/harnesses/verify/harness";
import {
  cliFlagOf,
  createBlockingRemovalFileSystem,
  createInMemoryVerifyCli,
  type InMemoryVerifyCli,
  VERIFY_RUN_SUBCOMMAND_PATHS,
} from "@testing/harnesses/verify/in-memory-cli";
import {
  sampleDirectoryName,
  sampleIdempotencyKey,
  samplePayloadFileName,
} from "@testing/harnesses/verify/payload-run";
import { observeVerificationInvocation } from "@testing/harnesses/verify/rejected-invocation";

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
    const name = helpFieldName(path);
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

async function startInMemoryPayloadRun(cli: InMemoryVerifyCli, scopeFile: string) {
  const selectors = [
    cliFlagOf(VERIFY_CLI.verificationTypeOption),
    VERIFY_VERIFICATION_TYPE.REVIEW,
    cliFlagOf(VERIFY_CLI.scopeTypeOption),
    VERIFY_SCOPE_TYPE.FILE,
    cliFlagOf(VERIFY_CLI.scopeOption),
    scopeFile,
  ];
  const start = await cli.runVerify(
    [VERIFY_CLI.startCommandName],
    [...selectors, cliFlagOf(VERIFY_CLI.inputOption), VERIFY_INPUT_SOURCE.STDIN],
    { input: scopeFile },
  );
  expect(start.exitCode, start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
  const report = JSON.parse(start.stdout) as VerifyStartReport;
  const scopeUnit = JSON.stringify(
    sampleVerifyTestValue(VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.REVIEW, scopeFile)),
  );
  const review = sampleVerifyTestValue(
    VERIFY_TEST_GENERATOR.judgedEvidenceTerminalCase(VERIFY_VERIFICATION_TYPE.REVIEW, scopeFile, [scopeFile]),
  );
  const judgment = JSON.stringify(review.payload);
  const finding = JSON.stringify(review.finding);
  const terminalMetadata = JSON.stringify(review.terminalMetadata);
  return {
    report,
    runSelectors: [...selectors, cliFlagOf(VERIFY_CLI.runOption), report.runToken],
    scopeUnit,
    judgment,
    finding,
    terminalMetadata,
    idempotencyOption: (): readonly string[] => [cliFlagOf(VERIFY_CLI.idempotencyKeyOption), sampleIdempotencyKey()],
    /** Record the judgment that holds `finding`, so the run admits it. */
    recordJudgment: async (): Promise<void> => {
      const added = await cli.runVerify(
        [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName],
        [
          ...selectors,
          cliFlagOf(VERIFY_CLI.runOption),
          report.runToken,
          cliFlagOf(VERIFY_CLI.payloadOption),
          VERIFY_INPUT_SOURCE.STDIN,
          cliFlagOf(VERIFY_CLI.idempotencyKeyOption),
          sampleIdempotencyKey(),
        ],
        { input: judgment },
      );
      expect(added.exitCode, added.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    },
    stageRunPayload: async (content = scopeUnit): Promise<string> => {
      const name = samplePayloadFileName();
      await cli.writeFile(join(report.payloadDirectory, name), content);
      return name;
    },
    stageInvocationDirectoryPayload: async (name: string, content = scopeUnit): Promise<string> => {
      const directory = join(cli.productDir, sampleDirectoryName());
      await cli.writeFile(join(directory, name), content);
      return directory;
    },
    stageCheckoutPayload: async (content = scopeUnit): Promise<string> => {
      const name = samplePayloadFileName();
      await cli.writeFile(join(cli.productDir, name), content);
      return name;
    },
  };
}

describe("record run compliance", () => {
  it("exposes the caller-driven verification-run lifecycle under the verification run noun group", () => {
    expect(inspectVerificationRunNounGroup()).toMatchObject({
      rootCommandPresent: true,
      childCommandNames: expect.arrayContaining([VERIFICATION_RUN_CLI_SURFACE.runCommandName]),
    });
  });

  // The lifecycle verb written directly below `spx verification`, outside the `run` noun group, is a
  // command the family does not declare; the diagnostic names the verb the caller wrote.
  it("rejects a caller-driven lifecycle verb outside the verification run noun group", async () => {
    const observation = await observeVerificationInvocation([
      VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      VERIFY_CLI.startCommandName,
    ]);

    expect(observation.rejected).toBe(true);
    expect(observation.exitCode).toBeGreaterThan(0);
    expect(observation.stderr).toContain(VERIFY_CLI.startCommandName);
    expect(observation.handlerInvocationCount).toBe(0);
  });

  it("keeps scope and finding evidence additions noun-local", () => {
    expect(inspectVerificationEvidenceCommands()).toMatchObject({
      runCommandPresent: true,
      scopeCommandPresent: true,
      findingCommandPresent: true,
      scopeAddCommandPresent: true,
      findingAddCommandPresent: true,
      scopeRequiredFlags: expect.arrayContaining([VERIFY_CLI.payloadOption, VERIFY_CLI.idempotencyKeyOption]),
      findingRequiredFlags: expect.arrayContaining([VERIFY_CLI.payloadOption, VERIFY_CLI.idempotencyKeyOption]),
      scopePayloadDescription: VERIFY_CLI.payloadOptionDescription,
      findingPayloadDescription: VERIFY_CLI.payloadOptionDescription,
      scopeIdempotencyDescription: VERIFY_CLI.idempotencyKeyOptionDescription,
      findingIdempotencyDescription: VERIFY_CLI.idempotencyKeyOptionDescription,
    });
    VERIFICATION_RUN_CLI_SURFACE.forbiddenRunHelpTerms.forEach((forbiddenHelpTerm) => {
      expect(inspectVerificationEvidenceCommands().scopePayloadDescription).not.toContain(forbiddenHelpTerm);
      expect(inspectVerificationEvidenceCommands().findingPayloadDescription).not.toContain(forbiddenHelpTerm);
    });
    expect(inspectVerificationRunCommandNames().rootCommandNames).not.toContain(
      VERIFICATION_RUN_CLI_SURFACE.forbiddenRootCommandName,
    );
    VERIFICATION_RUN_CLI_SURFACE.forbiddenRunCommandNames.forEach((forbiddenCommandName) => {
      expect(inspectVerificationRunCommandNames().verificationCommandNames).not.toContain(forbiddenCommandName);
    });
  });

  // Each evidence command written directly below `spx verification run`, outside its noun-local
  // resource, is a command the run group does not declare; the diagnostic names the command the
  // caller wrote.
  it.each(verifyNonNounLocalEvidenceCases())(
    "rejects the non-noun-local evidence command $rejectedCommandName",
    async ({ rejectedCommandName }) => {
      const observation = await observeVerificationInvocation([
        VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
        VERIFICATION_RUN_CLI_SURFACE.runCommandName,
        rejectedCommandName,
      ]);

      expect(observation.rejected).toBe(true);
      expect(observation.exitCode).toBeGreaterThan(0);
      expect(observation.stderr).toContain(rejectedCommandName);
      expect(observation.handlerInvocationCount).toBe(0);
    },
  );

  it("passes parsed verification-run selector options to lifecycle handlers", async () => {
    await recordVerificationRunHandlerOptions().then((observation) => {
      expect(observation.recording.startOptions).toEqual([{
        verificationType: observation.scenario.verificationType,
        scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
        scope: observation.scenario.scope,
        input: observation.inputSource,
      }]);
      expect(observation.recording.appendScopeOptions).toEqual([{
        verificationType: observation.scenario.verificationType,
        scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
        scope: observation.scenario.scope,
        run: observation.runToken,
        payload: observation.scopePayloadSource,
        idempotencyKey: observation.idempotencyKeys.first,
      }]);
      expect(observation.recording.appendFindingOptions).toEqual([{
        verificationType: observation.scenario.verificationType,
        scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
        scope: observation.scenario.scope,
        run: observation.runToken,
        payload: observation.findingPayloadSource,
        idempotencyKey: observation.idempotencyKeys.second,
      }]);
      expect(observation.recording.finishOptions).toEqual([{
        verificationType: observation.scenario.verificationType,
        scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
        scope: observation.scenario.scope,
        run: observation.runToken,
        terminalStatus: observation.terminalStatus,
        terminalMetadata: observation.terminalMetadataSource,
      }]);
      expect(observation.recording.inputOptions).toEqual([{
        verificationType: observation.scenario.verificationType,
        scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
        scope: observation.scenario.scope,
        run: observation.runToken,
      }]);
      expect(observation.recording.statusOptions).toEqual(observation.recording.inputOptions);
      expect(observation.recording.renderOptions).toEqual(observation.recording.inputOptions);
    });
  });

  it("paths rejects invocations missing required options or carrying --run or --input without modifying state", async () => {
    const cli = await createInMemoryVerifyCli();
    const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
    cli.repository.commit({ [RUN_PAYLOAD_REPORTING_FIXTURE.filePath]: commitMessage }, commitMessage);
    const drawnType = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.verificationType());
    const baseOptions: ReadonlyArray<readonly [string, string]> = [
      [VERIFY_CLI.verificationTypeOption, drawnType],
      [VERIFY_CLI.scopeTypeOption, VERIFY_SCOPE_TYPE.FILE],
      [VERIFY_CLI.scopeOption, RUN_PAYLOAD_REPORTING_FIXTURE.filePath],
    ];
    const stateBefore = await cli.snapshotTree();

    for (const omitted of [VERIFY_CLI.verificationTypeOption, VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeOption]) {
      const result = await cli.runVerify(
        [VERIFY_CLI.pathsCommandName],
        baseOptions
          .filter(([expression]) => expression !== omitted)
          .flatMap(([expression, value]) => [cliFlagOf(expression), value]),
      );
      expect(result.exitCode, omitted).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.stdout, omitted).toHaveLength(0);
      expect(result.stderr, omitted).toContain(cliFlagOf(omitted));
      expect(await cli.snapshotTree(), omitted).toEqual(stateBefore);
    }

    for (const forbidden of [VERIFY_CLI.runOption, VERIFY_CLI.inputOption]) {
      const result = await cli.runVerify(
        [VERIFY_CLI.pathsCommandName],
        [
          ...baseOptions,
          [forbidden, sampleVerifyTestValue(VERIFY_TEST_GENERATOR.changeIdentity())] as const,
        ].flatMap(([expression, value]) => [cliFlagOf(expression), value]),
      );
      expect(result.exitCode, forbidden).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(result.stdout, forbidden).toHaveLength(0);
      expect(result.stderr, forbidden).toContain(cliFlagOf(forbidden));
      expect(await cli.snapshotTree(), forbidden).toEqual(stateBefore);
    }
  });

  it("accepts --expectations on start, rejects it on reconcile and finish without sealing, and enforces reconcile option grammar", async () => {
    const cli = await createInMemoryVerifyCli();
    const baseCommit = cli.repository.headCommit();
    const comparison = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.runComparison());
    const changes: Record<string, string> = {};
    for (const file of comparison.files) changes[file.path] = file.content;
    const headCommit = cli.repository.commit(changes, sampleGeneratedValue(arbitraryDomainLiteral()));
    const expectationsFile = join(cli.productDir, samplePayloadFileName());
    await cli.writeFile(
      expectationsFile,
      JSON.stringify({ [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION }),
    );

    const selectors = [
      cliFlagOf(VERIFY_CLI.verificationTypeOption),
      VERIFY_VERIFICATION_TYPE.REVIEW,
      cliFlagOf(VERIFY_CLI.scopeTypeOption),
      VERIFY_SCOPE_TYPE.CHANGESET,
      cliFlagOf(VERIFY_CLI.scopeOption),
      `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${headCommit}`,
    ];
    const scopeIdentity = `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${headCommit}`;
    const evidence = sampleVerifyTestValue(
      VERIFY_TEST_GENERATOR.judgedEvidenceTerminalCase(
        VERIFY_VERIFICATION_TYPE.REVIEW,
        scopeIdentity,
        comparison.files.map((file) => file.path),
      ),
    );
    const expectationsFlag = cliFlagOf(VERIFY_CLI.expectationsOption);
    const inputFlag = cliFlagOf(VERIFY_CLI.inputOption);

    const start = await cli.runVerify(
      [VERIFY_CLI.startCommandName],
      [...selectors, inputFlag, VERIFY_INPUT_SOURCE.STDIN, expectationsFlag, expectationsFile],
      { input: JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())) },
    );
    expect(start.exitCode, start.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const { runToken } = JSON.parse(start.stdout) as VerifyStartReport;
    const runSelectors = [...selectors, cliFlagOf(VERIFY_CLI.runOption), runToken];

    const scopeAdded = await cli.runVerify(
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
    expect(scopeAdded.exitCode, scopeAdded.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);

    const reconciled = await cli.runVerify([VERIFY_CLI.reconcileCommandName], runSelectors);
    const withoutRun = await cli.runVerify([VERIFY_CLI.reconcileCommandName], selectors);
    const withInput = await cli.runVerify(
      [VERIFY_CLI.reconcileCommandName],
      [...runSelectors, inputFlag, VERIFY_INPUT_SOURCE.STDIN],
      { input: JSON.stringify(sampleVerifyTestValue(VERIFY_TEST_GENERATOR.inputPayload())) },
    );
    const reconcileWithExpectations = await cli.runVerify(
      [VERIFY_CLI.reconcileCommandName],
      [...runSelectors, expectationsFlag, expectationsFile],
    );
    const finishWithExpectations = await cli.runVerify(
      [VERIFY_CLI.finishCommandName],
      [
        ...runSelectors,
        cliFlagOf(VERIFY_CLI.terminalStatusOption),
        evidence.terminalStatus,
        expectationsFlag,
        expectationsFile,
      ],
    );
    const status = await cli.runVerify([VERIFY_CLI.statusCommandName], runSelectors);

    expect(reconciled.exitCode, reconciled.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(JSON.parse(reconciled.stdout)[VERIFY_RECONCILIATION_RESULT_FIELD.RECONCILED]).toBe(true);
    expect(withoutRun.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(withoutRun.stderr).toContain(cliFlagOf(VERIFY_CLI.runOption));
    expect(withInput.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(withInput.stderr).toContain(inputFlag);
    expect(reconcileWithExpectations.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(reconcileWithExpectations.stderr).toContain(expectationsFlag);
    expect(finishWithExpectations.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(finishWithExpectations.stderr).toContain(expectationsFlag);
    expect((JSON.parse(status.stdout) as VerifyStatusReport).sealed).toBe(false);
  });

  it("evidence-add-payload-source: requires exactly one of --payload and --run-payload, beside --idempotency-key, on scope add and finding add", async () => {
    const cli = await createInMemoryVerifyCli();
    const scopeFile = RUN_PAYLOAD_REPORTING_FIXTURE.filePath;
    const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
    cli.repository.commit({ [scopeFile]: commitMessage }, commitMessage);
    const run = await startInMemoryPayloadRun(cli, scopeFile);
    const payloadName = await run.stageRunPayload();

    for (const commandPath of [VERIFY_CLI.scopeCommandName, VERIFY_CLI.findingCommandName]) {
      const add = [commandPath, VERIFY_CLI.addCommandName];
      const neither = await cli.runVerify(add, [...run.runSelectors, ...run.idempotencyOption()]);
      const both = await cli.runVerify(
        add,
        [
          ...run.runSelectors,
          cliFlagOf(VERIFY_CLI.payloadOption),
          VERIFY_INPUT_SOURCE.STDIN,
          cliFlagOf(VERIFY_CLI.runPayloadOption),
          payloadName,
          ...run.idempotencyOption(),
        ],
        { input: run.scopeUnit },
      );
      const withoutKey = await cli.runVerify(add, [
        ...run.runSelectors,
        cliFlagOf(VERIFY_CLI.runPayloadOption),
        payloadName,
      ]);

      for (const rejected of [neither, both]) {
        expect(rejected.exitCode, commandPath).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
        expect(rejected.stderr, commandPath).toContain(VERIFY_CLI_ERROR.PAYLOAD_REQUIRED);
      }
      expect(withoutKey.exitCode, commandPath).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect(withoutKey.stderr, commandPath).toContain(cliFlagOf(VERIFY_CLI.idempotencyKeyOption));
    }
  });

  it("run-payload-option-grammar: reads --run-payload, --payload from stdin or invocation directory, respects -C, accepts --run-payload on finding add and finish, and rejects conflicting finish sources", async () => {
    const cli = await createInMemoryVerifyCli();
    const scopeFile = RUN_PAYLOAD_REPORTING_FIXTURE.filePath;
    const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
    cli.repository.commit({ [scopeFile]: commitMessage }, commitMessage);

    const run = await startInMemoryPayloadRun(cli, scopeFile);
    const payloadName = await run.stageRunPayload();
    const invocationName = samplePayloadFileName();
    const invocationDirectory = await run.stageInvocationDirectoryPayload(invocationName);
    const scopeAdd = [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName];

    const fromRunPayload = await cli.runVerify(scopeAdd, [
      ...run.runSelectors,
      cliFlagOf(VERIFY_CLI.runPayloadOption),
      payloadName,
      ...run.idempotencyOption(),
    ]);
    const fromStdin = await cli.runVerify(
      scopeAdd,
      [...run.runSelectors, cliFlagOf(VERIFY_CLI.payloadOption), VERIFY_INPUT_SOURCE.STDIN, ...run.idempotencyOption()],
      { input: run.scopeUnit },
    );
    const fromInvocationDirectory = await cli.runVerify(
      scopeAdd,
      [...run.runSelectors, cliFlagOf(VERIFY_CLI.payloadOption), invocationName, ...run.idempotencyOption()],
      { cwd: invocationDirectory },
    );
    const finishWithBoth = await cli.runVerify([VERIFY_CLI.finishCommandName], [
      ...run.runSelectors,
      cliFlagOf(VERIFY_CLI.terminalStatusOption),
      JOURNAL_RUN_STATE_STATUS.REJECTED,
      cliFlagOf(VERIFY_CLI.terminalMetadataOption),
      payloadName,
      cliFlagOf(VERIFY_CLI.runPayloadOption),
      payloadName,
    ]);

    for (const added of [fromRunPayload, fromStdin, fromInvocationDirectory]) {
      expect(added.exitCode, added.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect((JSON.parse(added.stdout) as VerifyAppendReport).idempotent, added.stdout).toBe(false);
    }
    expect(finishWithBoth.exitCode).not.toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(finishWithBoth.stderr).toContain(VERIFY_CLI_ERROR.TERMINAL_METADATA_SOURCE_CONFLICT);

    // `-C <dir>` resolves `--payload` against `<dir>`, while `--terminal-metadata` resolves against process cwd.
    const dashCRun = await startInMemoryPayloadRun(cli, scopeFile);
    const dashCInvocationName = samplePayloadFileName();
    const dashCInvocationDir = await dashCRun.stageInvocationDirectoryPayload(
      dashCInvocationName,
      dashCRun.judgment,
    );
    const metadataName = await dashCRun.stageCheckoutPayload(dashCRun.terminalMetadata);
    const directoryOption = [SPX_GLOBAL_OPTIONS.directory.short, dashCInvocationDir];

    const addedUnderDashC = await cli.run([
      ...directoryOption,
      VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      VERIFICATION_RUN_CLI_SURFACE.runCommandName,
      VERIFY_CLI.scopeCommandName,
      VERIFY_CLI.addCommandName,
      ...dashCRun.runSelectors,
      cliFlagOf(VERIFY_CLI.payloadOption),
      dashCInvocationName,
      ...dashCRun.idempotencyOption(),
    ]);
    const dashCRunFinding = await cli.runVerify(
      [VERIFY_CLI.findingCommandName, VERIFY_CLI.addCommandName],
      [
        ...dashCRun.runSelectors,
        cliFlagOf(VERIFY_CLI.payloadOption),
        VERIFY_INPUT_SOURCE.STDIN,
        ...dashCRun.idempotencyOption(),
      ],
      { input: dashCRun.finding },
    );
    const finishedUnderDashC = await cli.run([
      ...directoryOption,
      VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      VERIFICATION_RUN_CLI_SURFACE.runCommandName,
      VERIFY_CLI.finishCommandName,
      ...dashCRun.runSelectors,
      cliFlagOf(VERIFY_CLI.terminalStatusOption),
      JOURNAL_RUN_STATE_STATUS.REJECTED,
      cliFlagOf(VERIFY_CLI.terminalMetadataOption),
      metadataName,
    ]);

    expect(addedUnderDashC.exitCode, addedUnderDashC.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect((JSON.parse(addedUnderDashC.stdout) as VerifyAppendReport).idempotent, addedUnderDashC.stdout).toBe(false);
    expect(dashCRunFinding.exitCode, dashCRunFinding.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect(finishedUnderDashC.exitCode, finishedUnderDashC.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const dashCReport = JSON.parse(finishedUnderDashC.stdout) as VerifyFinishReport;
    expect(dashCReport.sealed).toBe(true);
    expect(dashCReport.terminalMetadata).toEqual(JSON.parse(dashCRun.terminalMetadata));

    // `--run-payload` works across scope add, finding add, and finish.
    const runPayloadOnly = await startInMemoryPayloadRun(cli, scopeFile);
    const scopeName = await runPayloadOnly.stageRunPayload(runPayloadOnly.judgment);
    const findingName = await runPayloadOnly.stageRunPayload(runPayloadOnly.finding);
    const runMetadataName = await runPayloadOnly.stageRunPayload(runPayloadOnly.terminalMetadata);

    const scopeAdded = await cli.runVerify([VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName], [
      ...runPayloadOnly.runSelectors,
      cliFlagOf(VERIFY_CLI.runPayloadOption),
      scopeName,
      ...runPayloadOnly.idempotencyOption(),
    ]);
    const findingAdded = await cli.runVerify([VERIFY_CLI.findingCommandName, VERIFY_CLI.addCommandName], [
      ...runPayloadOnly.runSelectors,
      cliFlagOf(VERIFY_CLI.runPayloadOption),
      findingName,
      ...runPayloadOnly.idempotencyOption(),
    ]);
    const finished = await cli.runVerify([VERIFY_CLI.finishCommandName], [
      ...runPayloadOnly.runSelectors,
      cliFlagOf(VERIFY_CLI.terminalStatusOption),
      JOURNAL_RUN_STATE_STATUS.REJECTED,
      cliFlagOf(VERIFY_CLI.runPayloadOption),
      runMetadataName,
    ]);

    for (const added of [scopeAdded, findingAdded]) {
      expect(added.exitCode, added.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect((JSON.parse(added.stdout) as VerifyAppendReport).idempotent, added.stdout).toBe(false);
    }
    expect(finished.exitCode, finished.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const finishReport = JSON.parse(finished.stdout) as VerifyFinishReport;
    expect(finishReport.sealed).toBe(true);
    expect(finishReport.terminalMetadata).toEqual(JSON.parse(runPayloadOnly.terminalMetadata));
  });

  it("run-payload-option-grammar: finding add reads --payload from stdin and from a file of the invocation directory -C names", async () => {
    const cli = await createInMemoryVerifyCli();
    const scopeFile = RUN_PAYLOAD_REPORTING_FIXTURE.filePath;
    const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
    cli.repository.commit({ [scopeFile]: commitMessage }, commitMessage);
    // A judged finding is recorded once, so each source records it on a run of its own.
    const run = await startInMemoryPayloadRun(cli, scopeFile);
    await run.recordJudgment();
    const fileRun = await startInMemoryPayloadRun(cli, scopeFile);
    await fileRun.recordJudgment();
    const fileName = samplePayloadFileName();
    const invocationDirectory = await fileRun.stageInvocationDirectoryPayload(fileName, fileRun.finding);
    const findingAdd = [VERIFY_CLI.findingCommandName, VERIFY_CLI.addCommandName];

    const fromStdin = await cli.runVerify(
      findingAdd,
      [...run.runSelectors, cliFlagOf(VERIFY_CLI.payloadOption), VERIFY_INPUT_SOURCE.STDIN, ...run.idempotencyOption()],
      { input: run.finding },
    );
    const fromInvocationDirectory = await cli.run([
      SPX_GLOBAL_OPTIONS.directory.short,
      invocationDirectory,
      VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      VERIFICATION_RUN_CLI_SURFACE.runCommandName,
      ...findingAdd,
      ...fileRun.runSelectors,
      cliFlagOf(VERIFY_CLI.payloadOption),
      fileName,
      ...fileRun.idempotencyOption(),
    ]);

    for (const added of [fromStdin, fromInvocationDirectory]) {
      expect(added.exitCode, added.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
      expect((JSON.parse(added.stdout) as VerifyAppendReport).idempotent, added.stdout).toBe(false);
    }
  });

  it("payload-removal-diagnostic: writes a diagnostic naming the payload directory to stderr when removal fails while writing the structured result to stdout", async () => {
    const cli = await createInMemoryVerifyCli();
    const scopeFile = RUN_PAYLOAD_REPORTING_FIXTURE.filePath;
    const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
    cli.repository.commit({ [scopeFile]: commitMessage }, commitMessage);
    const run = await startInMemoryPayloadRun(cli, scopeFile);
    const payloadDirectory = run.report.payloadDirectory;

    await run.recordJudgment();
    const runFinding = await cli.runVerify(
      [VERIFY_CLI.findingCommandName, VERIFY_CLI.addCommandName],
      [
        ...run.runSelectors,
        cliFlagOf(VERIFY_CLI.payloadOption),
        VERIFY_INPUT_SOURCE.STDIN,
        ...run.idempotencyOption(),
      ],
      { input: run.finding },
    );
    expect(runFinding.exitCode, runFinding.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    const metadataName = await run.stageRunPayload(run.terminalMetadata);

    const blockingFs = createBlockingRemovalFileSystem(cli.fs, payloadDirectory);
    const finished = await cli.runVerify(
      [VERIFY_CLI.finishCommandName],
      [
        ...run.runSelectors,
        cliFlagOf(VERIFY_CLI.terminalStatusOption),
        JOURNAL_RUN_STATE_STATUS.REJECTED,
        cliFlagOf(VERIFY_CLI.runPayloadOption),
        metadataName,
      ],
      { fs: blockingFs },
    );

    expect(finished.exitCode, finished.stderr).toBe(VERIFY_CLI_EXIT_CODE.OK);
    expect((JSON.parse(finished.stdout) as VerifyFinishReport).sealed).toBe(true);
    expect(finished.stderr).toContain(VERIFY_CLI.payloadRemovalDiagnostic);
    expect(finished.stderr).toContain(payloadDirectory);
    expect((await cli.fs.lstat(payloadDirectory)).isDirectory()).toBe(true);
  });

  it("evidence-help-names-fields: scope add and finding add help name every required payload field, nested fields, and allowed enumerated values", async () => {
    const cli = await createInMemoryVerifyCli();
    const kinds: readonly [EvidenceHelpKind, readonly string[]][] = [
      [EVIDENCE_HELP_KIND.SCOPE, [VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName]],
      [EVIDENCE_HELP_KIND.FINDING, [VERIFY_CLI.findingCommandName, VERIFY_CLI.addCommandName]],
    ];
    for (const [kind, commandPath] of kinds) {
      const help = cli.captureSubcommandHelp(commandPath);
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
      cli.captureSubcommandHelp([VERIFY_CLI.scopeCommandName, VERIFY_CLI.addCommandName]),
      EVIDENCE_PAYLOAD_HELP.everyTypeHeading,
    );
    for (const field of Object.values(VERIFY_SCOPE_PAYLOAD_FIELD)) {
      expect(helpFieldLine(scopeAccounting, field)).toBeDefined();
    }
  });

  it("run-help-options-per-command: each run subcommand's help lists every option it accepts and no other, with --change only on start, list, and compare", async () => {
    const cli = await createInMemoryVerifyCli();
    const listedByCommand = VERIFY_RUN_SUBCOMMAND_PATHS.map((commandPath) => ({
      commandPath,
      flags: helpOptionFlags(cli.captureSubcommandHelp(commandPath)),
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
    const changeFlag = cliFlagOf(VERIFY_CLI.changeOption);
    const withChange = listedByCommand
      .filter((entry) => entry.flags.includes(changeFlag))
      .map((entry) => entry.commandPath.join(" "));
    expect(new Set(withChange)).toStrictEqual(
      new Set([VERIFY_CLI.startCommandName, VERIFY_CLI.listCommandName, VERIFY_CLI.compareCommandName]),
    );
  });

  it("finish-help-accounting: finish help states that judgedPaths accounts for held paths and judgedDeletions for deleted paths", async () => {
    const cli = await createInMemoryVerifyCli();
    const help = cli.captureSubcommandHelp([VERIFY_CLI.finishCommandName]).replace(/\s+/g, " ");
    expect(help).toContain(`${VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS} accounts for a changed path the head holds`);
    expect(help).toContain(
      `${VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_DELETIONS} accounts for a path the changeset deletes`,
    );
  });
});

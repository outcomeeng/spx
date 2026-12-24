import { CommanderError } from "commander";
import { describe, expect, it } from "vitest";

import { VERIFY_BATCH_ERROR, verifyBatchSealCommand } from "@/commands/verify/batch-seal";
import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  BATCH_SEAL_MANIFEST_FIELD,
  BATCH_SEAL_RESULT_STATUS,
  BATCH_SEAL_SCHEMA_VERSION,
  type BatchSealReport,
} from "@/domains/verify/batch-seal";
import { VERIFY_INPUT_SOURCE, VERIFY_SCOPE_TYPE, VERIFY_VERIFICATION_TYPE } from "@/domains/verify/verify";
import type { Domain } from "@/interfaces/cli/domain";
import { SPX_COMMANDER_PARSE_SOURCE } from "@/interfaces/cli/product-context";
import { createCliProgram } from "@/interfaces/cli/program";
import {
  registerVerifyCommands,
  VERIFICATION_RUN_CLI_SURFACE,
  VERIFY_CLI,
  type VerifyCliHandlers,
} from "@/interfaces/cli/verify";
import { STATE_STORE_TEXT_ENCODING } from "@/lib/state-store";
import { arbitraryDomainLiteral, arbitrarySourceFilePath } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { helpOptionFlags, rejectsAsUnknownOption } from "@testing/harnesses/verify/evidence-help";
import { createInMemoryVerifyCli } from "@testing/harnesses/verify/in-memory-cli";
import { createInMemoryVerifyRepository, inMemoryRealpath } from "@testing/harnesses/verify/in-memory-repository";
import { samplePayloadFileName } from "@testing/harnesses/verify/payload-run";
import { observeVerificationInvocation } from "@testing/harnesses/verify/rejected-invocation";

function flagOf(optionExpression: string): string {
  const [flag] = optionExpression.split(" ");
  return flag;
}

async function runVerifyProgram(
  argv: readonly string[],
  productDir: string,
  handlers?: VerifyCliHandlers,
): Promise<{ readonly stdout: string; readonly stderr: string; readonly exitCode: number | undefined }> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  let exitCode: number | undefined;
  const domain: Domain = {
    name: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
    description: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
    register: (program, invocation) => registerVerifyCommands(program, invocation, handlers),
  };
  const program = createCliProgram({
    domains: [domain],
    processCwd: () => productDir,
    setExitCode: (code) => {
      exitCode = code;
    },
    writeStderr: (chunk) => stderr.push(chunk),
    writeStdout: (chunk) => stdout.push(chunk),
  });
  program.exitOverride();
  program.configureOutput({
    writeOut: (chunk) => stdout.push(chunk),
    writeErr: (chunk) => stderr.push(chunk),
  });
  try {
    await program.parseAsync([...argv], { from: SPX_COMMANDER_PARSE_SOURCE });
  } catch (error) {
    if (error instanceof CommanderError) {
      exitCode = error.exitCode;
    } else {
      throw error;
    }
  }
  return { stdout: stdout.join(""), stderr: stderr.join(""), exitCode };
}

function createBatchOnlyHandlers(
  batch: VerifyCliHandlers[typeof VERIFY_CLI.batchCommandName],
): VerifyCliHandlers {
  const unused = async () => ({ exitCode: VERIFY_CLI_EXIT_CODE.OK, output: "{}" });
  return {
    appendFinding: unused,
    appendScope: unused,
    batch,
    compare: unused,
    executeRun: async () => ({ exitCode: VERIFY_CLI_EXIT_CODE.OK }),
    finish: unused,
    input: unused,
    inputInspect: unused,
    list: unused,
    paths: unused,
    reconcile: unused,
    render: unused,
    start: unused,
    status: unused,
  };
}

describe("record-run batch sealing surface compliance (L1 in-memory)", () => {
  it("batch-command-surface: wires spx verification run batch --manifest <file|stdin> with stdout JSON, stderr event stream, and exit codes 0, 1, and 2", async () => {
    const filePath = sampleGeneratedValue(arbitrarySourceFilePath());
    const inputText = sampleGeneratedValue(arbitraryDomainLiteral());
    const auditScope = sampleGeneratedValue(
      VERIFY_TEST_GENERATOR.unjudgedScopeUnit(VERIFY_VERIFICATION_TYPE.AUDIT, filePath),
    );
    const invalidStatus = sampleGeneratedValue(arbitraryDomainLiteral());

    const runScenario = async (manifestSource: string, manifestContent: string) => {
      const { repository, fs } = createInMemoryVerifyRepository();
      await fs.mkdir(repository.productDir, { recursive: true });
      repository.commit({ [filePath]: inputText }, sampleGeneratedValue(arbitraryDomainLiteral()));
      const handlers = createBatchOnlyHandlers((options, cliDeps) =>
        verifyBatchSealCommand(options, {
          ...cliDeps,
          cwd: repository.productDir,
          git: repository.git,
          processEnv: {},
          fs,
          realpath: inMemoryRealpath,
          readInputSource: async (source) => {
            if (source === VERIFY_INPUT_SOURCE.STDIN || source.endsWith(`/${manifestSource}`)) {
              return new TextEncoder().encode(manifestContent);
            }
            return new TextEncoder().encode(await fs.readFile(source, STATE_STORE_TEXT_ENCODING));
          },
        })
      );
      return runVerifyProgram(
        [
          VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
          VERIFICATION_RUN_CLI_SURFACE.runCommandName,
          VERIFY_CLI.batchCommandName,
          flagOf(VERIFY_CLI.manifestOption),
          manifestSource,
        ],
        repository.productDir,
        handlers,
      );
    };

    // 1. All entries seal -> exit 0, JSON report on stdout, backend event stream on stderr.
    const validManifest = JSON.stringify({
      [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
      [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [
        {
          [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: filePath,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: inputText,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: auditScope }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
        },
      ],
    });
    const allSealed = await runScenario(samplePayloadFileName(), validManifest);
    expect(allSealed.exitCode, allSealed.stderr).toBe(0);
    const allSealedReport = JSON.parse(allSealed.stdout) as BatchSealReport;
    expect(allSealedReport.sealed).toBe(1);
    expect(allSealedReport.failed).toBe(0);
    expect(allSealed.stderr.length).toBeGreaterThan(0);

    // 2. Partial failure via stdin -> exit 1, structured JSON report still on stdout, event stream on stderr.
    const partialManifest = JSON.stringify({
      [BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION]: BATCH_SEAL_SCHEMA_VERSION,
      [BATCH_SEAL_MANIFEST_FIELD.RUNS]: [
        {
          [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: filePath,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: inputText,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: auditScope }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: JOURNAL_RUN_STATE_STATUS.APPROVED,
        },
        {
          [BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE]: VERIFY_VERIFICATION_TYPE.AUDIT,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE]: VERIFY_SCOPE_TYPE.FILE,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPE]: filePath,
          [BATCH_SEAL_MANIFEST_FIELD.INPUT]: inputText,
          [BATCH_SEAL_MANIFEST_FIELD.SCOPES]: [{ [BATCH_SEAL_MANIFEST_FIELD.PAYLOAD]: auditScope }],
          [BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS]: invalidStatus,
        },
      ],
    });
    const partial = await runScenario(VERIFY_INPUT_SOURCE.STDIN, partialManifest);
    expect(partial.exitCode).toBe(1);
    const partialReport = JSON.parse(partial.stdout) as BatchSealReport;
    expect(partialReport.sealed).toBe(1);
    expect(partialReport.failed).toBe(1);
    expect(partialReport.results[0]?.status).toBe(BATCH_SEAL_RESULT_STATUS.SEALED);
    expect(partialReport.results[1]?.status).toBe(BATCH_SEAL_RESULT_STATUS.FAILED);
    expect(partial.stderr.length).toBeGreaterThan(0);

    // 3. Pre-flight envelope rejection -> exit 2, empty stdout, diagnostic on stderr.
    const invalidEnvelope = await runScenario(VERIFY_INPUT_SOURCE.STDIN, "{ malformed");
    expect(invalidEnvelope.exitCode).toBe(2);
    expect(invalidEnvelope.stdout).toHaveLength(0);
    expect(invalidEnvelope.stderr).toContain(VERIFY_BATCH_ERROR.ENVELOPE_INVALID);
  });

  it("batch-command-surface: exits 2 with a diagnostic on stderr and empty stdout for a manifest file it cannot read", async () => {
    const cli = await createInMemoryVerifyCli();

    const unreadable = await cli.runVerify([VERIFY_CLI.batchCommandName], [
      flagOf(VERIFY_CLI.manifestOption),
      samplePayloadFileName(),
    ]);

    expect(unreadable.exitCode).toBe(2);
    expect(unreadable.stdout).toHaveLength(0);
    expect(unreadable.stderr).toContain(VERIFY_BATCH_ERROR.MANIFEST_READ_FAILED);
  });

  it("batch-help-documents-manifest: documents --manifest <file|stdin>, envelope fields, and exit codes 0, 1, 2 with no foreign options", async () => {
    const { repository } = createInMemoryVerifyRepository();
    const helpChunks: string[] = [];
    const domain: Domain = {
      name: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      description: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
      register: (program, invocation) => registerVerifyCommands(program, invocation),
    };
    const program = createCliProgram({
      domains: [domain],
      processCwd: () => repository.productDir,
      setExitCode: () => undefined,
      writeStderr: () => undefined,
      writeStdout: (chunk) => helpChunks.push(chunk),
    });
    const verificationCommand = program.commands.find(
      (cmd) => cmd.name() === VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
    );
    const runCommand = verificationCommand?.commands.find(
      (cmd) => cmd.name() === VERIFICATION_RUN_CLI_SURFACE.runCommandName,
    );
    const batchCommand = runCommand?.commands.find((cmd) => cmd.name() === VERIFY_CLI.batchCommandName);
    expect(batchCommand).toBeDefined();
    batchCommand?.configureOutput({ writeOut: (chunk) => helpChunks.push(chunk) });
    batchCommand?.outputHelp();
    const helpText = helpChunks.join("");

    expect(helpText).toContain(VERIFY_CLI.manifestOption);
    expect(helpText).toContain(BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION);
    expect(helpText).toContain(BATCH_SEAL_MANIFEST_FIELD.DEFAULTS);
    expect(helpText).toContain(BATCH_SEAL_MANIFEST_FIELD.RUNS);
    for (const exitCode of [0, 1, 2]) expect(helpText).toContain(`${exitCode.toString()}:`);

    // Only --manifest is listed in Options; options from other run subcommands are rejected.
    expect(helpOptionFlags(helpText)).toEqual([flagOf(VERIFY_CLI.manifestOption)]);
    const token = sampleGeneratedValue(VERIFY_TEST_GENERATOR.idempotencyKey());
    for (
      const foreignOption of [
        VERIFY_CLI.verificationTypeOption,
        VERIFY_CLI.scopeTypeOption,
        VERIFY_CLI.scopeOption,
        VERIFY_CLI.runOption,
        VERIFY_CLI.changeOption,
        VERIFY_CLI.inputOption,
        VERIFY_CLI.payloadOption,
      ]
    ) {
      const flag = flagOf(foreignOption);
      const observation = await observeVerificationInvocation([
        VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
        VERIFICATION_RUN_CLI_SURFACE.runCommandName,
        VERIFY_CLI.batchCommandName,
        flagOf(VERIFY_CLI.manifestOption),
        VERIFY_INPUT_SOURCE.STDIN,
        flag,
        token,
      ]);
      expect(rejectsAsUnknownOption(observation.stderr, flag), flag).toBe(true);
    }
  });
});

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { type Command, InvalidArgumentError } from "commander";

import { JOURNAL_CLI_RUN_LIMIT, type JournalStreamBinding } from "@/commands/journal/cli";
import {
  EXECUTABLE_VERIFICATION_TYPES,
  type ExecuteRunCliDeps,
  type ExecuteRunCliOptions,
  executeRunCommand,
  type ExecuteRunCommandResult,
  executeRunFailureDiagnostic,
  type ImportShardsCliDeps,
  type ImportShardsCliOptions,
  importShardsCommand,
  type ImportShardsCommandResult,
} from "@/commands/verification-exec";
import {
  VERIFY_BATCH_EXIT_CODE,
  type VerifyBatchSealCliOptions,
  verifyBatchSealCommand,
  type VerifyBatchSealDeps,
} from "@/commands/verify/batch-seal";
import {
  type VerifyChangeRunsCliOptions,
  verifyChangeRunsCommand,
  type VerifyChangeRunsDeps,
  type VerifyRunComparisonCliOptions,
  verifyRunComparisonCommand,
} from "@/commands/verify/change-runs";
import {
  VERIFY_CLI_EXIT_CODE,
  type VerifyAppendCliOptions,
  verifyAppendFindingCommand,
  verifyAppendScopeCommand,
  type VerifyCliDeps,
  type VerifyFinishCliOptions,
  verifyFinishCommand,
  type VerifyFinishCommandResult,
  type VerifyInputCliOptions,
  verifyInputCommand,
  type VerifyPathsCliOptions,
  verifyPathsCommand,
  type VerifyReconcileCliOptions,
  verifyReconcileCommand,
  type VerifyRenderCliOptions,
  verifyRenderCommand,
  type VerifyStartCliOptions,
  verifyStartCommand,
  type VerifyStatusCliOptions,
  verifyStatusCommand,
} from "@/commands/verify/cli";
import {
  type VerifyInputInspectCliOptions,
  verifyInputInspectCommand,
  type VerifyInputInspectDeps,
} from "@/commands/verify/input-inspect";
import type { CliCommandResult } from "@/config/types";
import { BATCH_SEAL_MANIFEST_FIELD, BATCH_SEAL_SCHEMA_VERSION } from "@/domains/verify/batch-seal";
import {
  EVIDENCE_FIELD_PRESENCE,
  EVIDENCE_PAYLOAD_FIELDS,
  evidenceFieldName,
  type EvidencePayloadField,
  type EvidencePayloadKind,
  SCOPE_ACCOUNTING_FIELDS,
} from "@/domains/verify/payload-fields";
import {
  VERIFY_CONTENT_OPTION,
  VERIFY_EVIDENCE_KIND,
  VERIFY_INPUT_SOURCE,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERB,
  VERIFY_VERIFICATION_TYPE,
  VERIFY_VERIFIER_KIND,
} from "@/domains/verify/verify";
import type { Domain } from "@/interfaces/cli/domain";
import type { CliInvocation, CliIo } from "@/interfaces/cli/product-context";
import {
  authoredText,
  externalValue,
  jsonDocument,
  renderTerminalText,
  terminal,
} from "@/lib/terminal-text/terminal-text";

import { createJournalStreamBinding, stderrStreamSink } from "./lib/journal-stream-binding";
import { PATH_OPERAND_CLI_SURFACE, recursiveOptionFlags } from "./lib/path-operands";
import { reportCliResult } from "./lib/stream-report";

export const VERIFICATION_RUN_CLI_SURFACE = {
  addCommandName: "add",
  findingResourceCommandName: "finding",
  forbiddenRootCommandName: "verify",
  forbiddenRunHelpTerms: ["Append", "append"],
  forbiddenRunCommandNames: ["journal", "event", "append-scope", "append-finding"],
  rootCommandName: "verification",
  runCommandName: "run",
  scopeResourceCommandName: "scope",
} as const;

/** The `spx verification input inspect <path>` command path, beside the run-producing command paths. */
export const VERIFICATION_INPUT_CLI_SURFACE = {
  inspectCommandName: "inspect",
  inspectDescription: "Report one product file's canonical product-relative path and content digests",
  operand: "<path>",
  operandDescription: "Product file to inspect, as a path the invocation directory or the worktree root resolves",
  resourceCommandName: "input",
  resourceDescription: "Inspect a verification input before any run exists",
} as const;

/**
 * The spx-driven `spx verification <type> run [paths…]` command surface. Each executable verification
 * type is a noun command carrying the `run` verb; positional path operands narrow the run, and the
 * shared recursive modifier of `PATH_OPERAND_CLI_SURFACE` widens a node operand to its subtree as it
 * does for `spx test`. A verification type is never a verb command path, so the verb spellings of
 * the type nouns are the names this surface forbids.
 */
export const EXECUTE_RUN_CLI_SURFACE = {
  forbiddenTypeVerbCommandNames: ["validate", "eval"],
  runVerbName: VERIFICATION_RUN_CLI_SURFACE.runCommandName,
  runVerbDescription: "Execute an spx-driven verification of this type and record the run it drives",
  typeNounDescription: "An spx-driven verification type",
  pathOperand: "[paths...]",
  pathOperandDescription: "Product path operands narrowing the run; omit to run the whole spec tree",
  recursiveDescription: PATH_OPERAND_CLI_SURFACE.recursiveDescription,
  shardOptionFlags: "--shard <index/total>",
  shardOptionDescription: "Run only the deterministic 1-based shard partition <index>/<total>",
  exportDirOptionFlags: "--export-dir <dir>",
  exportDirOptionDescription: "Export the newly sealed run into <dir> using non-hidden bundle files",
  importShardsVerbName: "import-shards",
  importShardsDescription: "Validate and restore exported shard bundles into the branch-scoped journal store",
  importShardsDirOperand: "<dir>",
  importShardsDirDescription: "Directory containing exported shard bundles",
  expectShardsOptionFlags: "--expect-shards <total>",
  expectShardsOptionDescription: "Total number of shard bundles expected (1..total)",
} as const;

export const VERIFY_CLI = {
  addCommandName: VERIFICATION_RUN_CLI_SURFACE.addCommandName,
  commandName: VERIFICATION_RUN_CLI_SURFACE.rootCommandName,
  description: "Record and replay a typed verification run",
  pathsCommandName: VERIFY_VERB.PATHS,
  pathsCommandDescription: "Report, without writing, the directories a run of one verification type and scope writes",
  startCommandName: VERIFY_VERB.START,
  startCommandDescription: "Start a changeset- or file-scoped verification run and report its run locator",
  inputCommandName: VERIFY_VERB.INPUT,
  findingCommandName: VERIFICATION_RUN_CLI_SURFACE.findingResourceCommandName,
  runCommandName: VERIFICATION_RUN_CLI_SURFACE.runCommandName,
  scopeCommandName: VERIFICATION_RUN_CLI_SURFACE.scopeResourceCommandName,
  reconcileCommandName: VERIFY_VERB.RECONCILE,
  reconcileCommandDescription:
    "Report the changed paths a run's evidence leaves unaccounted, unexpected, or drifted; exits zero exactly when the run reconciles",
  finishCommandName: VERIFY_VERB.FINISH,
  statusCommandName: VERIFY_VERB.STATUS,
  renderCommandName: VERIFY_VERB.RENDER,
  listCommandName: VERIFY_VERB.LIST,
  listCommandDescription:
    "List the verification runs recorded for one Change, or those that name no Change, grouped by verification type",
  batchCommandName: VERIFY_VERB.BATCH,
  batchCommandDescription: "Seal a batch of verification runs sequentially from one structured JSON manifest",
  manifestOption: "--manifest <file|stdin>",
  manifestOptionDescription:
    "Batch manifest source; stdin or a file path from the invocation directory holding a JSON batch manifest",
  verificationTypeOption: "--verification-type <type>",
  scopeTypeOption: "--scope-type <scope-type>",
  scopeOption: "--scope <scope>",
  scopeTypeOptionDescription: `Scope type; ${VERIFY_SCOPE_TYPE.CHANGESET} or ${VERIFY_SCOPE_TYPE.FILE}`,
  scopeOptionDescription: "Scope identity; <base>..<head> or a product-relative file path",
  inputOption: "--input <input-source>",
  changeOption: "--change <owner/repo#N>",
  changeOptionDescription: "Change the run serves, in the canonical owner/repo#N form; omit when it serves none",
  expectationsOption: "--expectations <expectations-source>",
  expectationsOptionDescription:
    "Expectations source a changeset-scoped run is bound to; stdin or a file path holding a JSON document carrying schemaVersion and optional additionalPaths",
  expectContentSha256Option: `${VERIFY_CONTENT_OPTION.EXPECT_SHA256} <sha256>`,
  expectContentSha256OptionDescription:
    "Lowercase hexadecimal SHA-256 the input's bytes must have under the content normalization; the run is not opened when they differ",
  contentNormalizationOption: `${VERIFY_CONTENT_OPTION.CONTENT_NORMALIZATION} <normalization>`,
  contentNormalizationOptionDescription:
    "Content normalization the digest is taken under; none or utf8-universal-newlines, none when omitted",
  checkFileOption: `${VERIFY_CONTENT_OPTION.CHECK_FILE} <file>`,
  checkFileOptionDescription:
    "File whose content identity is set against the digest recorded at start, resolved against the invocation directory",
  verifierOption: "--verifier <kind:id>",
  verifierOptionDescription:
    `Verifier that judges the run, as <kind>:<id> with kind ${VERIFY_VERIFIER_KIND.PERSON} or ${VERIFY_VERIFIER_KIND.AGENT}; omit when none is named`,
  listChangeOptionDescription:
    "Change whose runs are listed, in the canonical owner/repo#N form; exactly one of it and --without-change",
  withoutChangeOption: "--without-change",
  withoutChangeOptionDescription:
    "List the runs that name no Change, the last started first, and report how many there are as total",
  limitOption: "--limit <count>",
  limitOptionDescription:
    `Maximum number of runs listed with --without-change (default: ${JOURNAL_CLI_RUN_LIMIT.DEFAULT})`,
  compareCommandName: VERIFY_VERB.COMPARE,
  compareCommandDescription:
    "Compare two runs of one Change by whether each file both runs judged changed between their head commits",
  compareChangeOptionDescription: "Change both compared runs serve, in the canonical owner/repo#N form",
  compareRunOptionDescription: "Run token of a compared run; given twice, the earlier run first and the later second",
  compareRunCount: 2,
  compareRunCountError: "spx verification run compare requires --run exactly twice, naming two runs of the Change",
  runOption: "--run <token>",
  payloadOption: "--payload <payload-source>",
  payloadOptionDescription:
    "Evidence payload source; stdin or a file path from the invocation directory; exactly one of it and --run-payload",
  runPayloadOption: "--run-payload <name>",
  runPayloadOptionDescription:
    "Name of a file in the run's payload directory holding the evidence payload; exactly one of it and --payload",
  finishRunPayloadOptionDescription:
    "Name of a file in the run's payload directory holding the terminal metadata; at most one of it and --terminal-metadata",
  payloadRemovalDiagnostic:
    "spx verification run finish: the sealed run's payload directory remains until the next start removes it:",
  idempotencyKeyOption: "--idempotency-key <key>",
  idempotencyKeyOptionDescription: "Caller-supplied idempotency key for the evidence add",
  terminalMetadataOption: "--terminal-metadata <payload-source>",
  terminalStatusOption: "--terminal-status <status>",
} as const;

const CLI_SOURCE_ENCODING = "utf8";

/**
 * The layout of the payload-field help after `scope add` and `finding add`: a heading line per
 * verification type, then one indented line per field holding its dotted path, a colon, and its
 * parts — value, allowed values, constraint, and presence — joined by the parts separator.
 */
export const EVIDENCE_PAYLOAD_HELP = {
  sectionIndent: "  ",
  fieldIndent: "    ",
  headingSuffix: ":",
  fieldNameSuffix: ": ",
  partsSeparator: "; ",
  allowedValuesPrefix: "one of ",
  valuesSeparator: ", ",
  accountsPrefix: "accounts for ",
  everyTypeHeading: "every verification type",
  lineSeparator: "\n",
} as const;

/** One help line naming a payload field, its value, its allowed values, and its presence. */
function payloadFieldHelpLine(field: EvidencePayloadField, accounts?: string): string {
  const parts: string[] = [field.value];
  if (field.values !== undefined) {
    parts.push(
      `${EVIDENCE_PAYLOAD_HELP.allowedValuesPrefix}${field.values.join(EVIDENCE_PAYLOAD_HELP.valuesSeparator)}`,
    );
  }
  if (field.constraint !== undefined) parts.push(field.constraint);
  if (field.presence === EVIDENCE_FIELD_PRESENCE.OPTIONAL) parts.push(EVIDENCE_FIELD_PRESENCE.OPTIONAL);
  if (field.presence === EVIDENCE_FIELD_PRESENCE.CONDITIONAL && field.condition !== undefined) {
    parts.push(`${EVIDENCE_FIELD_PRESENCE.REQUIRED} ${field.condition}`);
  }
  if (accounts !== undefined) parts.push(`${EVIDENCE_PAYLOAD_HELP.accountsPrefix}${accounts}`);
  return `${EVIDENCE_PAYLOAD_HELP.fieldIndent}${evidenceFieldName(field)}${EVIDENCE_PAYLOAD_HELP.fieldNameSuffix}${
    parts.join(EVIDENCE_PAYLOAD_HELP.partsSeparator)
  }`;
}

function payloadHelpHeading(heading: string): string {
  return `${EVIDENCE_PAYLOAD_HELP.sectionIndent}${heading}${EVIDENCE_PAYLOAD_HELP.headingSuffix}`;
}

/**
 * The help text after `scope add` or `finding add`: for each verification type whose validators
 * the run lifecycle registers, every payload field its validator reads, by the dotted path a
 * rejection names it by, and for scope evidence the type-neutral fields that account for a
 * changeset run's changed paths.
 */
export function renderEvidencePayloadHelp(kind: EvidencePayloadKind): string {
  const lines = [
    "",
    "Payload fields by verification type, each by the dotted path a rejection names; a field is required unless marked otherwise:",
  ];
  for (const [verificationType, fields] of Object.entries(EVIDENCE_PAYLOAD_FIELDS)) {
    lines.push(payloadHelpHeading(verificationType));
    for (const field of fields[kind]) lines.push(payloadFieldHelpLine(field));
  }
  if (kind === VERIFY_EVIDENCE_KIND.SCOPE) {
    lines.push(payloadHelpHeading(EVIDENCE_PAYLOAD_HELP.everyTypeHeading));
    for (const field of SCOPE_ACCOUNTING_FIELDS) lines.push(payloadFieldHelpLine(field, field.accounts));
  }
  return lines.join(EVIDENCE_PAYLOAD_HELP.lineSeparator);
}

/** The help text after `finish`: the scope-unit field that accounts for each changed path of a bound run. */
export function renderFinishAccountingHelp(): string {
  const accounting = SCOPE_ACCOUNTING_FIELDS.map((field) =>
    `${evidenceFieldName(field)} ${EVIDENCE_PAYLOAD_HELP.accountsPrefix}${field.accounts}`
  )
    .join(", and its ");
  return [
    "",
    `Scope accounting: a changeset run bound to expectations seals only when its scope evidence accounts for every changed path. A scope unit's ${accounting}. A finish that leaves a path unaccounted names, for each such path, the field that would account for it, and seals nothing.`,
  ].join(EVIDENCE_PAYLOAD_HELP.lineSeparator);
}

/** The help text after `batch`: the JSON manifest envelope fields, source shapes, and exit codes. */
export function renderBatchManifestHelp(): string {
  return [
    "",
    "Manifest envelope (JSON object):",
    `  ${BATCH_SEAL_MANIFEST_FIELD.SCHEMA_VERSION}: ${BATCH_SEAL_SCHEMA_VERSION.toString()} (required)`,
    `  ${BATCH_SEAL_MANIFEST_FIELD.DEFAULTS}: optional shared object (${BATCH_SEAL_MANIFEST_FIELD.CHANGE}, ${BATCH_SEAL_MANIFEST_FIELD.VERIFIER}, ${BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE}, ${BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE}, ${BATCH_SEAL_MANIFEST_FIELD.CONTENT_NORMALIZATION})`,
    `  ${BATCH_SEAL_MANIFEST_FIELD.RUNS}: non-empty array of run entries (${BATCH_SEAL_MANIFEST_FIELD.ID}?, ${BATCH_SEAL_MANIFEST_FIELD.VERIFICATION_TYPE}, ${BATCH_SEAL_MANIFEST_FIELD.SCOPE_TYPE}, ${BATCH_SEAL_MANIFEST_FIELD.SCOPE}, ${BATCH_SEAL_MANIFEST_FIELD.INPUT}, ${BATCH_SEAL_MANIFEST_FIELD.EXPECT_CONTENT_SHA256}?, ${BATCH_SEAL_MANIFEST_FIELD.CONTENT_NORMALIZATION}?, ${BATCH_SEAL_MANIFEST_FIELD.EXPECTATIONS}?, ${BATCH_SEAL_MANIFEST_FIELD.SCOPES}?, ${BATCH_SEAL_MANIFEST_FIELD.FINDINGS}?, ${BATCH_SEAL_MANIFEST_FIELD.TERMINAL_STATUS}, ${BATCH_SEAL_MANIFEST_FIELD.TERMINAL_METADATA}?)`,
    "  Content sources accept inline text/JSON or { \"file\": \"<path>\" } resolved relative to the invocation directory.",
    "",
    "Exit codes:",
    `  ${VERIFY_BATCH_EXIT_CODE.OK.toString()}: all runs sealed (JSON report on stdout)`,
    `  ${VERIFY_BATCH_EXIT_CODE.PARTIAL_FAILURE.toString()}: one or more runs failed while valid siblings sealed (JSON report on stdout)`,
    `  ${VERIFY_BATCH_EXIT_CODE.PREFLIGHT_ERROR.toString()}: pre-flight manifest read or envelope rejection (zero runs opened, diagnostic on stderr, empty stdout)`,
  ].join(EVIDENCE_PAYLOAD_HELP.lineSeparator);
}

interface VerifySharedCliOptions {
  readonly verificationType: string;
  readonly scopeType: string;
  readonly scope: string;
}

interface VerifyStartActionOptions extends VerifySharedCliOptions {
  readonly input: string;
  readonly change?: string;
  readonly expectations?: string;
  readonly verifier?: string;
  readonly expectContentSha256?: string;
  readonly contentNormalization?: string;
}

interface VerifyInputActionOptions extends VerifySharedCliOptions {
  readonly run: string;
  readonly checkFile?: string;
  readonly contentNormalization?: string;
}

interface VerifyAppendActionOptions extends VerifySharedCliOptions {
  readonly run: string;
  readonly payload?: string;
  readonly runPayload?: string;
  readonly idempotencyKey: string;
}

interface VerifyFinishActionOptions extends VerifySharedCliOptions {
  readonly run: string;
  readonly terminalStatus: string;
  readonly terminalMetadata?: string;
  readonly runPayload?: string;
}

interface VerifyRunActionOptions extends VerifySharedCliOptions {
  readonly run: string;
}

interface VerifyListActionOptions {
  readonly change?: string;
  readonly withoutChange?: boolean;
  readonly limit?: string;
}

interface VerifyCompareActionOptions {
  readonly change: string;
  readonly run: readonly string[];
}

interface VerifyBatchActionOptions {
  readonly manifest: string;
}

interface ExecuteRunActionOptions {
  readonly recursive?: boolean;
  readonly shard?: string;
  readonly exportDir?: string;
}

interface ImportShardsActionOptions {
  readonly expectShards: string;
  readonly recursive?: boolean;
}

export interface VerifyCliHandlers {
  readonly appendFinding: (options: VerifyAppendCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
  readonly appendScope: (options: VerifyAppendCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
  readonly batch: (options: VerifyBatchSealCliOptions, deps: VerifyBatchSealDeps) => Promise<CliCommandResult>;
  readonly compare: (options: VerifyRunComparisonCliOptions, deps: VerifyChangeRunsDeps) => Promise<CliCommandResult>;
  readonly executeRun: (options: ExecuteRunCliOptions, deps: ExecuteRunCliDeps) => Promise<ExecuteRunCommandResult>;
  readonly importShards?: (
    options: ImportShardsCliOptions,
    deps: ImportShardsCliDeps,
  ) => Promise<ImportShardsCommandResult>;
  readonly finish: (options: VerifyFinishCliOptions, deps: VerifyCliDeps) => Promise<VerifyFinishCommandResult>;
  readonly input: (options: VerifyInputCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
  readonly inputInspect: (
    options: VerifyInputInspectCliOptions,
    deps: VerifyInputInspectDeps,
  ) => Promise<CliCommandResult>;
  readonly list: (options: VerifyChangeRunsCliOptions, deps: VerifyChangeRunsDeps) => Promise<CliCommandResult>;
  readonly paths: (options: VerifyPathsCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
  readonly reconcile: (options: VerifyReconcileCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
  readonly render: (options: VerifyRenderCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
  readonly start: (options: VerifyStartCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
  readonly status: (options: VerifyStatusCliOptions, deps: VerifyCliDeps) => Promise<CliCommandResult>;
}

const DEFAULT_VERIFY_CLI_HANDLERS: VerifyCliHandlers = {
  appendFinding: verifyAppendFindingCommand,
  appendScope: verifyAppendScopeCommand,
  batch: verifyBatchSealCommand,
  compare: verifyRunComparisonCommand,
  executeRun: executeRunCommand,
  importShards: importShardsCommand,
  finish: verifyFinishCommand,
  input: verifyInputCommand,
  inputInspect: verifyInputInspectCommand,
  list: verifyChangeRunsCommand,
  paths: verifyPathsCommand,
  reconcile: verifyReconcileCommand,
  render: verifyRenderCommand,
  start: verifyStartCommand,
  status: verifyStatusCommand,
};

async function readStdinBytes(): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  return Buffer.concat(chunks);
}

/** Host byte readers `registerVerifyCommands` uses for `stdin` and file-path sources; injectable for in-memory tests. */
export interface VerifyCliSourceReaders {
  readonly readFileBytes: (path: string) => Promise<Uint8Array>;
  readonly readStdinBytes: () => Promise<Uint8Array>;
}

const DEFAULT_VERIFY_CLI_SOURCE_READERS: VerifyCliSourceReaders = {
  readFileBytes: (path: string) => readFile(path),
  readStdinBytes,
};

export const verifyDomain: Domain = {
  name: VERIFY_CLI.commandName,
  description: VERIFY_CLI.description,
  register: (program: Command, invocation: CliInvocation) => registerVerifyCommands(program, invocation),
};

export function registerVerifyCommands(
  program: Command,
  invocation: CliInvocation,
  handlers: VerifyCliHandlers = DEFAULT_VERIFY_CLI_HANDLERS,
  sourceReaders: VerifyCliSourceReaders = DEFAULT_VERIFY_CLI_SOURCE_READERS,
): void {
  const readSourceBytes = (source: string): Promise<Uint8Array> =>
    source === VERIFY_INPUT_SOURCE.STDIN ? sourceReaders.readStdinBytes() : sourceReaders.readFileBytes(source);
  const readSourceText = async (source: string): Promise<string> =>
    new TextDecoder(CLI_SOURCE_ENCODING, { ignoreBOM: true }).decode(await readSourceBytes(source));
  // Every command path in the family writes a single structured JSON result to stdout, so the run's
  // event stream goes to stderr under the local backend rather than sharing the result channel.
  const journalBinding = (): JournalStreamBinding =>
    createJournalStreamBinding(invocation.io, stderrStreamSink(invocation.io));
  const deps = () => ({
    cwd: invocation.resolveEffectiveInvocationDir(),
    readInputSource: readSourceBytes,
    readCheckFile: (path: string) => sourceReaders.readFileBytes(path),
    readPayloadSource: readSourceText,
    journalBinding: journalBinding(),
  });
  // The evidence verbs read a `--payload` file path from the effective invocation directory, so `-C <path>`
  // addresses the same file a caller names from `<path>`; `stdin` and absolute paths read as written. Every
  // other payload source, `--terminal-metadata` among them, reads a relative path from the process directory.
  const evidenceDeps = () => {
    const base = deps();
    return {
      ...base,
      readPayloadSource: (source: string) =>
        readSourceText(source === VERIFY_INPUT_SOURCE.STDIN ? source : resolve(base.cwd, source)),
    };
  };
  const command = program.command(VERIFY_CLI.commandName).description(VERIFY_CLI.description);
  registerExecuteRunCommands(command, invocation, handlers, journalBinding);
  const runCommand = command
    .command(VERIFY_CLI.runCommandName)
    .description("Manage a typed verification run lifecycle");

  // The report writes nothing: the handler reads only the invocation directory from the shared deps
  // and never touches the journal binding or the source readers.
  runCommand
    .command(VERIFY_CLI.pathsCommandName)
    .description(VERIFY_CLI.pathsCommandDescription)
    .requiredOption(VERIFY_CLI.verificationTypeOption, "Verification type of the run")
    .requiredOption(VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeTypeOptionDescription)
    .requiredOption(VERIFY_CLI.scopeOption, VERIFY_CLI.scopeOptionDescription)
    .action(async (options: VerifySharedCliOptions) => {
      reportCliResult(await handlers.paths(options, deps()), invocation.io);
    });

  runCommand
    .command(VERIFY_CLI.startCommandName)
    .description(VERIFY_CLI.startCommandDescription)
    .requiredOption(VERIFY_CLI.verificationTypeOption, "Verification type recorded for the run")
    .requiredOption(VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeTypeOptionDescription)
    .requiredOption(VERIFY_CLI.scopeOption, VERIFY_CLI.scopeOptionDescription)
    .requiredOption(VERIFY_CLI.inputOption, "Verification input source; stdin or a file path")
    .option(VERIFY_CLI.changeOption, VERIFY_CLI.changeOptionDescription)
    .option(VERIFY_CLI.expectationsOption, VERIFY_CLI.expectationsOptionDescription)
    .option(VERIFY_CLI.verifierOption, VERIFY_CLI.verifierOptionDescription)
    .option(VERIFY_CLI.expectContentSha256Option, VERIFY_CLI.expectContentSha256OptionDescription)
    .option(VERIFY_CLI.contentNormalizationOption, VERIFY_CLI.contentNormalizationOptionDescription)
    .action(async (options: VerifyStartActionOptions) => {
      reportCliResult(await handlers.start(options, deps()), invocation.io);
    });

  runCommand
    .command(VERIFY_CLI.inputCommandName)
    .description("Replay the verification input recorded at start")
    .requiredOption(VERIFY_CLI.verificationTypeOption, "Verification type recorded for the run")
    .requiredOption(VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeTypeOptionDescription)
    .requiredOption(VERIFY_CLI.scopeOption, VERIFY_CLI.scopeOptionDescription)
    .requiredOption(VERIFY_CLI.runOption, "Run token reported by start")
    .option(VERIFY_CLI.checkFileOption, VERIFY_CLI.checkFileOptionDescription)
    .option(VERIFY_CLI.contentNormalizationOption, VERIFY_CLI.contentNormalizationOptionDescription)
    .action(async (options: VerifyInputActionOptions) => {
      reportCliResult(await handlers.input(options, deps()), invocation.io);
    });

  const scopeCommand = runCommand
    .command(VERIFY_CLI.scopeCommandName)
    .description("Manage inspected scope evidence for a started verification run");

  scopeCommand
    .command(VERIFY_CLI.addCommandName)
    .description("Record the inspected scope for a started run")
    .addHelpText("after", renderEvidencePayloadHelp(VERIFY_EVIDENCE_KIND.SCOPE))
    .requiredOption(VERIFY_CLI.verificationTypeOption, "Verification type recorded for the run")
    .requiredOption(VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeTypeOptionDescription)
    .requiredOption(VERIFY_CLI.scopeOption, VERIFY_CLI.scopeOptionDescription)
    .requiredOption(VERIFY_CLI.runOption, "Run token reported by start")
    .option(VERIFY_CLI.payloadOption, VERIFY_CLI.payloadOptionDescription)
    .option(VERIFY_CLI.runPayloadOption, VERIFY_CLI.runPayloadOptionDescription)
    .requiredOption(VERIFY_CLI.idempotencyKeyOption, VERIFY_CLI.idempotencyKeyOptionDescription)
    .action(async (options: VerifyAppendActionOptions) => {
      reportCliResult(await handlers.appendScope(options, evidenceDeps()), invocation.io);
    });

  const findingCommand = runCommand
    .command(VERIFY_CLI.findingCommandName)
    .description("Manage finding evidence for a started verification run");

  findingCommand
    .command(VERIFY_CLI.addCommandName)
    .description("Record a validated verification finding for a started run")
    .addHelpText("after", renderEvidencePayloadHelp(VERIFY_EVIDENCE_KIND.FINDING))
    .requiredOption(VERIFY_CLI.verificationTypeOption, "Verification type recorded for the run")
    .requiredOption(VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeTypeOptionDescription)
    .requiredOption(VERIFY_CLI.scopeOption, VERIFY_CLI.scopeOptionDescription)
    .requiredOption(VERIFY_CLI.runOption, "Run token reported by start")
    .option(VERIFY_CLI.payloadOption, VERIFY_CLI.payloadOptionDescription)
    .option(VERIFY_CLI.runPayloadOption, VERIFY_CLI.runPayloadOptionDescription)
    .requiredOption(VERIFY_CLI.idempotencyKeyOption, VERIFY_CLI.idempotencyKeyOptionDescription)
    .action(async (options: VerifyAppendActionOptions) => {
      reportCliResult(await handlers.appendFinding(options, evidenceDeps()), invocation.io);
    });

  runCommand
    .command(VERIFY_CLI.reconcileCommandName)
    .description(VERIFY_CLI.reconcileCommandDescription)
    .requiredOption(VERIFY_CLI.verificationTypeOption, "Verification type recorded for the run")
    .requiredOption(VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeTypeOptionDescription)
    .requiredOption(VERIFY_CLI.scopeOption, VERIFY_CLI.scopeOptionDescription)
    .requiredOption(VERIFY_CLI.runOption, "Run token reported by start")
    .action(async (options: VerifyRunActionOptions) => {
      reportCliResult(await handlers.reconcile(options, deps()), invocation.io);
    });

  runCommand
    .command(VERIFY_CLI.finishCommandName)
    .description("Record terminal completion, seal the run journal, and report its terminal projection")
    .addHelpText("after", renderFinishAccountingHelp())
    .requiredOption(VERIFY_CLI.verificationTypeOption, "Verification type recorded for the run")
    .requiredOption(VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeTypeOptionDescription)
    .requiredOption(VERIFY_CLI.scopeOption, VERIFY_CLI.scopeOptionDescription)
    .requiredOption(VERIFY_CLI.runOption, "Run token reported by start")
    .requiredOption(VERIFY_CLI.terminalStatusOption, "Terminal status recorded before sealing")
    .option(VERIFY_CLI.terminalMetadataOption, "Verification-type terminal metadata source; stdin or a file path")
    .option(VERIFY_CLI.runPayloadOption, VERIFY_CLI.finishRunPayloadOptionDescription)
    .action(async (options: VerifyFinishActionOptions) => {
      const result = await handlers.finish(options, deps());
      reportCliResult(result, invocation.io);
      if (result.payloadRemovalFailure !== undefined) {
        const { directory, reason } = result.payloadRemovalFailure;
        invocation.io.writeStderr(
          renderTerminalText(
            terminal`${authoredText(VERIFY_CLI.payloadRemovalDiagnostic)} ${externalValue(directory)}: ${
              externalValue(reason)
            }\n`,
          ),
        );
      }
    });

  runCommand
    .command(VERIFY_CLI.statusCommandName)
    .description("Report the run's resumable status projected from its journal history")
    .requiredOption(VERIFY_CLI.verificationTypeOption, "Verification type recorded for the run")
    .requiredOption(VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeTypeOptionDescription)
    .requiredOption(VERIFY_CLI.scopeOption, VERIFY_CLI.scopeOptionDescription)
    .requiredOption(VERIFY_CLI.runOption, "Run token reported by start")
    .action(async (options: VerifyRunActionOptions) => {
      reportCliResult(await handlers.status(options, deps()), invocation.io);
    });

  runCommand
    .command(VERIFY_CLI.renderCommandName)
    .description("Render the run's journal projection with its authoritative finding count")
    .requiredOption(VERIFY_CLI.verificationTypeOption, "Verification type recorded for the run")
    .requiredOption(VERIFY_CLI.scopeTypeOption, VERIFY_CLI.scopeTypeOptionDescription)
    .requiredOption(VERIFY_CLI.scopeOption, VERIFY_CLI.scopeOptionDescription)
    .requiredOption(VERIFY_CLI.runOption, "Run token reported by start")
    .action(async (options: VerifyRunActionOptions) => {
      reportCliResult(await handlers.render(options, deps()), invocation.io);
    });

  // The listing reads every branch scope of the store and appends to no journal, so it takes only
  // the invocation directory and binds no journal event stream.
  runCommand
    .command(VERIFY_CLI.listCommandName)
    .description(VERIFY_CLI.listCommandDescription)
    .option(VERIFY_CLI.changeOption, VERIFY_CLI.listChangeOptionDescription)
    .option(VERIFY_CLI.withoutChangeOption, VERIFY_CLI.withoutChangeOptionDescription)
    .option(VERIFY_CLI.limitOption, VERIFY_CLI.limitOptionDescription)
    .action(async (options: VerifyListActionOptions) => {
      reportCliResult(
        await handlers.list(options, { cwd: invocation.resolveEffectiveInvocationDir() }),
        invocation.io,
      );
    });

  // The comparison reads two runs' event histories and the judged paths' blobs at their head
  // commits; like the listing it appends to no journal, so it binds no journal event stream.
  runCommand
    .command(VERIFY_CLI.compareCommandName)
    .description(VERIFY_CLI.compareCommandDescription)
    .requiredOption(VERIFY_CLI.changeOption, VERIFY_CLI.compareChangeOptionDescription)
    .requiredOption(VERIFY_CLI.runOption, VERIFY_CLI.compareRunOptionDescription, collectComparedRunToken)
    .action(async (options: VerifyCompareActionOptions, compareCommand: Command) => {
      if (options.run.length !== VERIFY_CLI.compareRunCount) {
        compareCommand.error(VERIFY_CLI.compareRunCountError);
      }
      const [firstRun, secondRun] = options.run;
      reportCliResult(
        await handlers.compare(
          { change: options.change, firstRun, secondRun },
          { cwd: invocation.resolveEffectiveInvocationDir() },
        ),
        invocation.io,
      );
    });

  // Batch sealing drives each valid entry strictly sequentially in-process over the same
  // stderr-routed journal stream binding, emitting only the structured JSON batch report on stdout.
  runCommand
    .command(VERIFY_CLI.batchCommandName)
    .description(VERIFY_CLI.batchCommandDescription)
    .addHelpText("after", renderBatchManifestHelp())
    .requiredOption(VERIFY_CLI.manifestOption, VERIFY_CLI.manifestOptionDescription)
    .action(async (options: VerifyBatchActionOptions) => {
      reportCliResult(await handlers.batch(options, deps()), invocation.io);
    });

  // The inspection reads one product file and appends to no journal, so it takes only the
  // invocation directory and binds no journal event stream.
  command
    .command(VERIFICATION_INPUT_CLI_SURFACE.resourceCommandName)
    .description(VERIFICATION_INPUT_CLI_SURFACE.resourceDescription)
    .command(VERIFICATION_INPUT_CLI_SURFACE.inspectCommandName)
    .description(VERIFICATION_INPUT_CLI_SURFACE.inspectDescription)
    .argument(VERIFICATION_INPUT_CLI_SURFACE.operand, VERIFICATION_INPUT_CLI_SURFACE.operandDescription)
    .action(async (operand: string) => {
      reportCliResult(
        await handlers.inputInspect({ operand }, { cwd: invocation.resolveEffectiveInvocationDir() }),
        invocation.io,
      );
    });
}

/**
 * Accumulate each `--run` value of a comparison in the order given. A value beyond the second is a
 * usage error, so a comparison never silently drops a run token the caller named.
 */
function collectComparedRunToken(value: string, previous: readonly string[] | undefined): readonly string[] {
  const tokens = previous ?? [];
  if (tokens.length >= VERIFY_CLI.compareRunCount) {
    throw new InvalidArgumentError(VERIFY_CLI.compareRunCountError);
  }
  return [...tokens, value];
}

/**
 * Register one noun command per executable verification type, each carrying the `run` verb over
 * positional path operands. The structured result is serialized to standard output through the
 * primitive's JSON composition whatever the exit code, the handler's composed warning and diagnostic
 * go to standard error, and the run's local event stream stays on standard error so a caller parses
 * one JSON result on stdout. A failure the handler propagates is rendered as
 * the run-failed diagnostic with the error exit code, so no run failure escapes the process boundary.
 */
function registerExecuteRunCommands(
  command: Command,
  invocation: CliInvocation,
  handlers: VerifyCliHandlers,
  journalBinding: () => JournalStreamBinding,
): void {
  const deps = (): ExecuteRunCliDeps => ({
    cwd: invocation.resolveEffectiveInvocationDir(),
    recorder: { journalBinding: journalBinding() },
  });
  for (const verificationType of EXECUTABLE_VERIFICATION_TYPES) {
    const typeCommand = command
      .command(verificationType)
      .description(EXECUTE_RUN_CLI_SURFACE.typeNounDescription);
    typeCommand
      .command(EXECUTE_RUN_CLI_SURFACE.runVerbName)
      .description(EXECUTE_RUN_CLI_SURFACE.runVerbDescription)
      .argument(EXECUTE_RUN_CLI_SURFACE.pathOperand, EXECUTE_RUN_CLI_SURFACE.pathOperandDescription)
      .option(recursiveOptionFlags(), EXECUTE_RUN_CLI_SURFACE.recursiveDescription)
      .option(EXECUTE_RUN_CLI_SURFACE.shardOptionFlags, EXECUTE_RUN_CLI_SURFACE.shardOptionDescription)
      .option(EXECUTE_RUN_CLI_SURFACE.exportDirOptionFlags, EXECUTE_RUN_CLI_SURFACE.exportDirOptionDescription)
      .action(async (operands: readonly string[], options: ExecuteRunActionOptions) => {
        const result = await executeRunOrFailure(
          handlers,
          {
            verificationType,
            operands,
            recursive: options.recursive === true,
            ...(options.shard === undefined ? {} : { shard: options.shard }),
            ...(options.exportDir === undefined ? {} : { exportDir: options.exportDir }),
          },
          deps(),
        );
        reportExecuteRunResult(result, invocation.io);
      });
    if (verificationType === VERIFY_VERIFICATION_TYPE.TEST) {
      typeCommand
        .command(EXECUTE_RUN_CLI_SURFACE.importShardsVerbName)
        .description(EXECUTE_RUN_CLI_SURFACE.importShardsDescription)
        .argument(EXECUTE_RUN_CLI_SURFACE.importShardsDirOperand, EXECUTE_RUN_CLI_SURFACE.importShardsDirDescription)
        .argument(EXECUTE_RUN_CLI_SURFACE.pathOperand, EXECUTE_RUN_CLI_SURFACE.pathOperandDescription)
        .requiredOption(
          EXECUTE_RUN_CLI_SURFACE.expectShardsOptionFlags,
          EXECUTE_RUN_CLI_SURFACE.expectShardsOptionDescription,
        )
        .option(recursiveOptionFlags(), EXECUTE_RUN_CLI_SURFACE.recursiveDescription)
        .action(async (dir: string, operands: readonly string[], options: ImportShardsActionOptions) => {
          const expectShards = Number(options.expectShards);
          const handler = handlers.importShards ?? importShardsCommand;
          let result: ImportShardsCommandResult;
          try {
            result = await handler(
              { dir, expectShards, operands, recursive: options.recursive === true },
              { cwd: invocation.resolveEffectiveInvocationDir() },
            );
          } catch (error) {
            result = { exitCode: VERIFY_CLI_EXIT_CODE.ERROR, diagnostic: executeRunFailureDiagnostic(error) };
          }
          reportImportShardsResult(result, invocation.io);
        });
    }
  }
}

/** Runs the execute-run handler, turning a propagated failure into the run-failed result. */
async function executeRunOrFailure(
  handlers: VerifyCliHandlers,
  options: ExecuteRunCliOptions,
  deps: ExecuteRunCliDeps,
): Promise<ExecuteRunCommandResult> {
  try {
    return await handlers.executeRun(options, deps);
  } catch (error) {
    return { exitCode: VERIFY_CLI_EXIT_CODE.ERROR, diagnostic: executeRunFailureDiagnostic(error) };
  }
}

function reportExecuteRunResult(result: ExecuteRunCommandResult, io: CliIo): void {
  if (result.warning !== undefined) {
    io.writeStderr(renderTerminalText(terminal`${result.warning}\n`));
  }
  if (result.report !== undefined) {
    io.writeStdout(renderTerminalText(terminal`${jsonDocument(result.report)}\n`));
  }
  if (result.diagnostic !== undefined) {
    io.writeStderr(renderTerminalText(terminal`${result.diagnostic}\n`));
  }
  io.setExitCode(result.exitCode);
}

function reportImportShardsResult(result: ImportShardsCommandResult, io: CliIo): void {
  if (result.report !== undefined) {
    io.writeStdout(renderTerminalText(terminal`${jsonDocument(result.report)}\n`));
  }
  if (result.diagnostic !== undefined) {
    io.writeStderr(renderTerminalText(terminal`${result.diagnostic}\n`));
  }
  io.setExitCode(result.exitCode);
}

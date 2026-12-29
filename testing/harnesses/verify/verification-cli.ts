/**
 * In-memory Level 1 CLI harnesses for `spx verification` family compliance and conformance tests:
 * full-program command surface inspection, store read counting, empty-store fixtures, headless-run
 * comparison fixtures, and ambiguous-run-token comparison fixtures, all backed by the real
 * Commander descriptor and real verify command handlers over in-memory collaborators.
 *
 * @module testing/harnesses/verify/verification-cli
 */

import { join, relative, sep } from "node:path";

import type { Command } from "commander";

import { VERIFY_CLI_EXIT_CODE, type VerifyStartReport } from "@/commands/verify/cli";
import type { VerifyRunComparisonReport } from "@/domains/verify/change-runs";
import {
  VERIFY_INPUT_SOURCE,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { createCliProgram } from "@/interfaces/cli/program";
import { VERIFY_CLI, verifyDomain } from "@/interfaces/cli/verify";
import {
  branchScopesDir,
  compareAsciiStrings,
  runFileName,
  STATE_STORE_TEXT_ENCODING,
  type StateStoreFileSystem,
} from "@/lib/state-store";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { CHANGE_RUNS_TEST_GENERATOR } from "@testing/generators/verify/change-runs";
import { VERIFY_TEST_GENERATOR } from "@testing/generators/verify/verify";
import { createDelegatingStateStoreFileSystem } from "@testing/harnesses/state/in-memory-file-system";
import {
  cliFlagOf,
  createInMemoryVerifyCli,
  createNonGitDependencies,
  type InMemoryStartedVerificationRun,
  type InMemoryVerifyCli,
} from "@testing/harnesses/verify/in-memory-cli";

/** Parse the structured JSON comparison report printed by `spx verification run compare`. */
export function parseRunComparisonJson(stdout: string): VerifyRunComparisonReport {
  return JSON.parse(stdout) as VerifyRunComparisonReport;
}

/** One top-level CLI command's names, aliases, subtree tokens, leaf paths, command arguments, and option sets. */
export interface RootCommandSurface {
  readonly name: string;
  readonly tokens: readonly string[];
  readonly subtreeCommandTokens: readonly string[];
  readonly subtreeLeafPaths: readonly string[];
  readonly subtreeAliases: readonly string[];
  readonly subtreeCommandArguments: Readonly<Record<string, readonly string[]>>;
  readonly subcommandOptionSets: readonly (readonly string[])[];
}

/** Observed top-level command tree of the real CLI program and the standalone `verifyDomain` registration. */
export interface CliVerificationSurface {
  readonly verifyDomainRootTokens: readonly string[];
  readonly rootProgramOptions: readonly string[];
  readonly rootProgramHasAction: boolean;
  readonly allRootCommandTokens: readonly string[];
  readonly allRootCommands: readonly RootCommandSurface[];
}

function directCommandTokens(command: Command): readonly string[] {
  return [command.name(), ...command.aliases()];
}

function directOptionFlags(command: Command): readonly string[] {
  return command.options.flatMap((option) =>
    [option.short, option.long].filter((flag): flag is string => flag !== undefined)
  );
}

function collectSubtreeCommandTokens(command: Command): readonly string[] {
  return [
    ...directCommandTokens(command),
    ...command.commands.flatMap((child) => collectSubtreeCommandTokens(child)),
  ];
}

function collectSubtreeLeafPaths(command: Command, prefix: readonly string[] = []): readonly string[] {
  const path = [...prefix, command.name()];
  if (command.commands.length === 0) return [path.join(" ")];
  return command.commands.flatMap((child) => collectSubtreeLeafPaths(child, path));
}

function collectSubtreeAliases(command: Command): readonly string[] {
  return [
    ...command.aliases(),
    ...command.commands.flatMap((child) => collectSubtreeAliases(child)),
  ];
}

function formatRegisteredArgument(
  argument: Command["registeredArguments"][number],
): string {
  const inner = argument.variadic ? `${argument.name()}...` : argument.name();
  return argument.required ? `<${inner}>` : `[${inner}]`;
}

function collectSubtreeCommandArguments(
  command: Command,
  prefix: readonly string[] = [],
): Readonly<Record<string, readonly string[]>> {
  const path = [...prefix, command.name()];
  const entries: (readonly [string, readonly string[]])[] = [
    [path.join(" "), command.registeredArguments.map(formatRegisteredArgument)],
    ...command.commands.flatMap((child) => Object.entries(collectSubtreeCommandArguments(child, path))),
  ];
  entries.sort(([left], [right]) => compareAsciiStrings(left, right));
  return Object.fromEntries(entries);
}

function collectSubtreeOptionSets(command: Command): readonly (readonly string[])[] {
  return [
    directOptionFlags(command),
    ...command.commands.flatMap((child) => collectSubtreeOptionSets(child)),
  ];
}

/** Inspect the real `createCliProgram()` command tree and the standalone `verifyDomain` registration. */
export function inspectCliVerificationSurface(): CliVerificationSurface {
  const fullProgram = createCliProgram();
  const rootProgramOptions = [...directOptionFlags(fullProgram)].sort(compareAsciiStrings);
  const rootProgramWithAction = fullProgram as Command & { readonly _actionHandler?: unknown };
  const rootProgramHasAction = rootProgramWithAction._actionHandler !== null
    && rootProgramWithAction._actionHandler !== undefined;
  const allRootCommands: RootCommandSurface[] = fullProgram.commands.map((command) => ({
    name: command.name(),
    tokens: directCommandTokens(command),
    subtreeCommandTokens: collectSubtreeCommandTokens(command),
    subtreeLeafPaths: [...collectSubtreeLeafPaths(command)].sort(compareAsciiStrings),
    subtreeAliases: collectSubtreeAliases(command),
    subtreeCommandArguments: collectSubtreeCommandArguments(command),
    subcommandOptionSets: collectSubtreeOptionSets(command),
  }));
  const allRootCommandTokens = allRootCommands
    .flatMap((command) => command.tokens)
    .sort(compareAsciiStrings);

  const verifyOnlyProgram = createCliProgram({ domains: [verifyDomain] });
  const verifyDomainRootTokens = verifyOnlyProgram.commands.flatMap((command) => directCommandTokens(command));

  return {
    verifyDomainRootTokens,
    rootProgramOptions,
    rootProgramHasAction,
    allRootCommandTokens,
    allRootCommands,
  };
}

/** A file system wrapper that counts every read, write, and removal it serves. */
export interface VerificationStoreReadCounter {
  readonly fs: StateStoreFileSystem;
  readCount(): number;
  writeCount(): number;
  removalCount(): number;
}

/** Wrap `fs` so every read, write, and removal call increments its counter while delegating unchanged. */
export function createVerificationStoreReadCounter(fs: StateStoreFileSystem): VerificationStoreReadCounter {
  let reads = 0;
  let writes = 0;
  let removals = 0;
  return {
    fs: createDelegatingStateStoreFileSystem(fs, {
      readdir: async (path, options) => {
        reads += 1;
        return fs.readdir(path, options);
      },
      readFile: async (path, encoding) => {
        reads += 1;
        return fs.readFile(path, encoding);
      },
      mkdir: async (path, options) => {
        writes += 1;
        return fs.mkdir(path, options);
      },
      writeFile: async (path, data, options) => {
        writes += 1;
        return fs.writeFile(path, data, options);
      },
      appendFile: async (path, data) => {
        writes += 1;
        return fs.appendFile(path, data);
      },
      link: async (existingPath, newPath) => {
        writes += 1;
        return fs.link(existingPath, newPath);
      },
      rename: async (from, to) => {
        writes += 1;
        return fs.rename(from, to);
      },
      rm: async (path, options) => {
        removals += 1;
        return fs.rm(path, options);
      },
    }),
    readCount: () => reads,
    writeCount: () => writes,
    removalCount: () => removals,
  };
}

/** In-memory CLI fixture whose branch-scope store holds zero runs. */
export interface EmptyVerifyCliFixture {
  readonly cli: InMemoryVerifyCli;
  readonly change: string;
  readonly storeRoot: string;
}

/** Build an in-memory CLI fixture with no recorded verification runs in the store. */
export async function createEmptyVerifyCliFixture(): Promise<EmptyVerifyCliFixture> {
  const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
  const cli = await createInMemoryVerifyCli();
  return {
    cli,
    change: scenario.change,
    storeRoot: branchScopesDir(cli.productDir),
  };
}

/** In-memory CLI fixture holding one headed changeset run, one headed file run, and one headless file run of the same Change. */
export interface HeadlessRunComparisonCliFixture {
  readonly cli: InMemoryVerifyCli;
  readonly change: string;
  readonly headedRun: InMemoryStartedVerificationRun;
  readonly headedFileRun: InMemoryStartedVerificationRun;
  readonly headlessRun: InMemoryStartedVerificationRun;
  readonly storeBefore: Readonly<Record<string, string>>;
}

/** Build an in-memory CLI fixture with a headed changeset run, a headed file run, and a headless file run of one Change. */
export async function createHeadlessRunComparisonCliFixture(): Promise<HeadlessRunComparisonCliFixture> {
  const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
  const cli = await createInMemoryVerifyCli();
  const nonGit = createNonGitDependencies();

  const headlessStart = await cli.runVerify(
    [VERIFY_CLI.startCommandName],
    [
      cliFlagOf(VERIFY_CLI.verificationTypeOption),
      VERIFY_VERIFICATION_TYPE.REVIEW,
      cliFlagOf(VERIFY_CLI.scopeTypeOption),
      VERIFY_SCOPE_TYPE.FILE,
      cliFlagOf(VERIFY_CLI.scopeOption),
      scenario.filePath,
      cliFlagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
      cliFlagOf(VERIFY_CLI.changeOption),
      scenario.change,
    ],
    { input: JSON.stringify(sampleGeneratedValue(VERIFY_TEST_GENERATOR.inputPayload())), git: nonGit },
  );
  if (headlessStart.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`verification-cli harness: headless start failed: ${headlessStart.stderr}`);
  }
  const headlessReport = JSON.parse(headlessStart.stdout) as VerifyStartReport;
  const [headlessBranchSlug] = relative(branchScopesDir(cli.productDir), headlessReport.locator.storageNamespace)
    .split(sep);

  const baseCommit = cli.repository.headCommit();
  const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
  const headCommit = cli.repository.commit({ [scenario.filePath]: commitMessage }, commitMessage);
  const headedStart = await cli.runVerify(
    [VERIFY_CLI.startCommandName],
    [
      cliFlagOf(VERIFY_CLI.verificationTypeOption),
      VERIFY_VERIFICATION_TYPE.REVIEW,
      cliFlagOf(VERIFY_CLI.scopeTypeOption),
      VERIFY_SCOPE_TYPE.CHANGESET,
      cliFlagOf(VERIFY_CLI.scopeOption),
      `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${headCommit}`,
      cliFlagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
      cliFlagOf(VERIFY_CLI.changeOption),
      scenario.change,
    ],
    { input: JSON.stringify(sampleGeneratedValue(VERIFY_TEST_GENERATOR.inputPayload())) },
  );
  if (headedStart.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`verification-cli harness: headed start failed: ${headedStart.stderr}`);
  }
  const headedReport = JSON.parse(headedStart.stdout) as VerifyStartReport;
  const [headedBranchSlug] = relative(branchScopesDir(cli.productDir), headedReport.locator.storageNamespace)
    .split(sep);

  const headedFileStart = await cli.runVerify(
    [VERIFY_CLI.startCommandName],
    [
      cliFlagOf(VERIFY_CLI.verificationTypeOption),
      VERIFY_VERIFICATION_TYPE.REVIEW,
      cliFlagOf(VERIFY_CLI.scopeTypeOption),
      VERIFY_SCOPE_TYPE.FILE,
      cliFlagOf(VERIFY_CLI.scopeOption),
      scenario.filePath,
      cliFlagOf(VERIFY_CLI.inputOption),
      VERIFY_INPUT_SOURCE.STDIN,
      cliFlagOf(VERIFY_CLI.changeOption),
      scenario.change,
    ],
    { input: JSON.stringify(sampleGeneratedValue(VERIFY_TEST_GENERATOR.inputPayload())) },
  );
  if (headedFileStart.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`verification-cli harness: headed file start failed: ${headedFileStart.stderr}`);
  }
  const headedFileReport = JSON.parse(headedFileStart.stdout) as VerifyStartReport;
  const [headedFileBranchSlug] = relative(branchScopesDir(cli.productDir), headedFileReport.locator.storageNamespace)
    .split(sep);

  return {
    cli,
    change: scenario.change,
    headedRun: { runToken: headedReport.runToken, branchSlug: headedBranchSlug },
    headedFileRun: { runToken: headedFileReport.runToken, branchSlug: headedFileBranchSlug },
    headlessRun: { runToken: headlessReport.runToken, branchSlug: headlessBranchSlug },
    storeBefore: await cli.snapshotBranchScopes(),
  };
}

/** In-memory CLI fixture holding one Change with one ambiguous run token present in two branch scopes. */
export interface AmbiguousRunComparisonCliFixture {
  readonly cli: InMemoryVerifyCli;
  readonly change: string;
  readonly ambiguousRunToken: string;
  readonly distinctRunToken: string;
  readonly branchSlugs: readonly string[];
  readonly storeRoot: string;
}

/**
 * Build an in-memory CLI fixture for one Change where one run token matches two recorded runs
 * across two distinct branch scopes beside a second unambiguous run of the same Change.
 */
export async function createAmbiguousRunComparisonCliFixture(): Promise<AmbiguousRunComparisonCliFixture> {
  const scenario = sampleGeneratedValue(CHANGE_RUNS_TEST_GENERATOR.scenario());
  const cli = await createInMemoryVerifyCli();
  const baseCommit = cli.repository.headCommit();
  const commitMessage = sampleGeneratedValue(arbitraryDomainLiteral());
  const headCommit = cli.repository.commit({ [scenario.filePath]: commitMessage }, commitMessage);
  const scopeIdentity = `${baseCommit}${VERIFY_SCOPE_SEPARATOR}${headCommit}`;
  const startOptions = [
    cliFlagOf(VERIFY_CLI.verificationTypeOption),
    VERIFY_VERIFICATION_TYPE.REVIEW,
    cliFlagOf(VERIFY_CLI.scopeTypeOption),
    VERIFY_SCOPE_TYPE.CHANGESET,
    cliFlagOf(VERIFY_CLI.scopeOption),
    scopeIdentity,
    cliFlagOf(VERIFY_CLI.inputOption),
    VERIFY_INPUT_SOURCE.STDIN,
    cliFlagOf(VERIFY_CLI.changeOption),
    scenario.change,
  ];

  cli.repository.checkoutNewBranch(scenario.firstBranch);
  const firstStart = await cli.runVerify([VERIFY_CLI.startCommandName], startOptions, {
    input: JSON.stringify(sampleGeneratedValue(VERIFY_TEST_GENERATOR.inputPayload())),
  });
  if (firstStart.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`verification-cli harness: first start failed: ${firstStart.stderr}`);
  }
  const firstReport = JSON.parse(firstStart.stdout) as VerifyStartReport;

  cli.repository.checkoutNewBranch(scenario.secondBranch);
  const secondStart = await cli.runVerify([VERIFY_CLI.startCommandName], startOptions, {
    input: JSON.stringify(sampleGeneratedValue(VERIFY_TEST_GENERATOR.inputPayload())),
  });
  if (secondStart.exitCode !== VERIFY_CLI_EXIT_CODE.OK) {
    throw new Error(`verification-cli harness: second start failed: ${secondStart.stderr}`);
  }
  const secondReport = JSON.parse(secondStart.stdout) as VerifyStartReport;

  // Duplicate the first run's journal files (the run file and its sequence/marker sidecars) into
  // the second branch scope so the same run token resolves to two recorded runs of the Change.
  const firstRunPrefix = runFileName(firstReport.runToken);
  const firstEntries = await cli.fs.readdir(firstReport.locator.storageNamespace, { withFileTypes: true });
  await cli.fs.mkdir(secondReport.locator.storageNamespace, { recursive: true });
  for (const entry of firstEntries) {
    if (!entry.isFile() || !entry.name.startsWith(firstRunPrefix)) continue;
    const sourcePath = join(firstReport.locator.storageNamespace, entry.name);
    const duplicatePath = join(secondReport.locator.storageNamespace, entry.name);
    const content = await cli.fs.readFile(sourcePath, STATE_STORE_TEXT_ENCODING);
    await cli.fs.writeFile(duplicatePath, content);
  }

  const storeRoot = branchScopesDir(cli.productDir);
  const [firstBranchSlug] = relative(storeRoot, firstReport.locator.storageNamespace).split(sep);
  const [secondBranchSlug] = relative(storeRoot, secondReport.locator.storageNamespace).split(sep);
  if (firstBranchSlug === secondBranchSlug) {
    throw new Error(
      `verification-cli harness: expected distinct branch slugs, got ${firstBranchSlug} (first=${firstReport.locator.storageNamespace}, second=${secondReport.locator.storageNamespace})`,
    );
  }
  const branchSlugs = [firstBranchSlug, secondBranchSlug].sort(compareAsciiStrings);

  return {
    cli,
    change: scenario.change,
    ambiguousRunToken: firstReport.runToken,
    distinctRunToken: secondReport.runToken,
    branchSlugs,
    storeRoot,
  };
}

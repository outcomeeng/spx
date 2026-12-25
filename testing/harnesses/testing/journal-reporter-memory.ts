/**
 * In-memory journal-reporter and Vitest-resolution harness for level-1 tests:
 * recording sinks, spy/scenario run starters, in-memory product package/lockfile lookup,
 * and contract loaders — with zero filesystem imports.
 *
 * @module testing/harnesses/testing/journal-reporter-memory
 */

import { join, posix } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Reporter, TestCase, TestModule, Vitest } from "vitest/node";

import {
  createJournalReporter,
  createProductVitestNodeApiLoader,
  createVitestRunStarter,
  findProductLockfile,
  type JournalReporter,
  type JournalReporterFileSystem,
  type JournalRunOutcome,
  realRootOf,
  runTestsStreaming,
  VITEST_NODE_API_ENTRY,
  VITEST_PACKAGE_NAME,
  type VitestNodeApi,
  type VitestNodeApiLoader,
  type VitestNodeApiResolution,
  type VitestRunStart,
  type VitestRunStarter,
  type VitestRunStartOptions,
} from "@/test/languages/journal-reporter";
import { READ_RECORDER_META_KEY } from "@/test/languages/read-recorder";
import {
  JOURNAL_RUN_TERMINAL_STATUS,
  type JournalRunInvocation,
  type JournalRunRequest,
  type JournalRunTerminalStatus,
  type TestFinding,
  type TestRunEvidenceSink,
  type TestScopeUnit,
} from "@/test/languages/types";
import { runTestsStreaming as descriptorRunTestsStreaming } from "@/test/languages/typescript";
import { CONFIG_TEST_GENERATOR } from "@testing/generators/config/descriptors";
import { arbitraryDomainLiteral } from "@testing/generators/literal/literal";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { sampleStateStoreTestValue, STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import type { GeneratedRunCase, GeneratedRunScenario } from "@testing/generators/testing/journal-reporter";
import {
  absoluteReadPath,
  JOURNAL_REPORTER_TEST_GENERATOR,
  loadedReadPaths,
  openedReadPaths,
} from "@testing/generators/testing/journal-reporter";

const PACKAGE_DEPENDENCIES_DIRECTORY = "node_modules";
const PACKAGE_MANIFEST_FILENAME = "package.json";
const STARTED_RUN: VitestRunStart = { started: true };

/** One recorded append against a recording evidence sink, preserving invocation order. */
export type RecordedSinkCall =
  | { readonly kind: "scope"; readonly unit: TestScopeUnit }
  | { readonly kind: "finding"; readonly finding: TestFinding };

export interface RecordingEvidenceSink extends TestRunEvidenceSink {
  readonly calls: readonly RecordedSinkCall[];
  readonly scopes: readonly TestScopeUnit[];
  readonly findings: readonly TestFinding[];
}

export function createRecordingEvidenceSink(): RecordingEvidenceSink {
  const calls: RecordedSinkCall[] = [];
  const scopes: TestScopeUnit[] = [];
  const findings: TestFinding[] = [];
  return {
    appendScope(unit: TestScopeUnit): void {
      scopes.push(unit);
      calls.push({ kind: "scope", unit });
    },
    appendFinding(finding: TestFinding): void {
      findings.push(finding);
      calls.push({ kind: "finding", finding });
    },
    get calls(): readonly RecordedSinkCall[] {
      return calls;
    },
    get scopes(): readonly TestScopeUnit[] {
      return scopes;
    },
    get findings(): readonly TestFinding[] {
      return findings;
    },
  };
}

export interface AsyncRecordingEvidenceSink extends TestRunEvidenceSink {
  readonly scopes: readonly TestScopeUnit[];
  readonly findings: readonly TestFinding[];
}

export function createAsyncRecordingEvidenceSink(): AsyncRecordingEvidenceSink {
  const scopes: TestScopeUnit[] = [];
  const findings: TestFinding[] = [];
  return {
    async appendScope(unit: TestScopeUnit): Promise<void> {
      await delay(0);
      scopes.push(unit);
    },
    async appendFinding(finding: TestFinding): Promise<void> {
      await delay(0);
      findings.push(finding);
    },
    get scopes(): readonly TestScopeUnit[] {
      return scopes;
    },
    get findings(): readonly TestFinding[] {
      return findings;
    },
  };
}

export interface RejectingEvidenceSink extends TestRunEvidenceSink {
  readonly issuedFailures: readonly Error[];
}

export function createRejectingEvidenceSink(message: string): RejectingEvidenceSink {
  const issuedFailures: Error[] = [];
  const reject = (): Promise<void> => {
    const failure = new Error(message);
    issuedFailures.push(failure);
    return Promise.reject(failure);
  };
  return {
    appendScope: reject,
    appendFinding: reject,
    get issuedFailures(): readonly Error[] {
      return issuedFailures;
    },
  };
}

export interface SpyVitestRunStarter extends VitestRunStarter {
  readonly startedRuns: readonly VitestRunStartOptions[];
}

export function createSpyVitestRunStarter(): SpyVitestRunStarter {
  const startedRuns: VitestRunStartOptions[] = [];
  return {
    start(options: VitestRunStartOptions): Promise<VitestRunStart> {
      startedRuns.push(options);
      return Promise.resolve(STARTED_RUN);
    },
    get startedRuns(): readonly VitestRunStartOptions[] {
      return startedRuns;
    },
  };
}

function scenarioRootedAt(scenario: GeneratedRunScenario, productRoot: string): GeneratedRunScenario {
  return { ...scenario, reads: { ...scenario.reads, productRoot } };
}

export function createScenarioDrivingVitestRunStarter(
  scenario: GeneratedRunScenario,
  reason: JournalRunTerminalStatus,
): SpyVitestRunStarter {
  const startedRuns: VitestRunStartOptions[] = [];
  return {
    async start(options: VitestRunStartOptions): Promise<VitestRunStart> {
      startedRuns.push(options);
      for (const reporter of options.reporters) {
        await driveReporterOverScenario(reporter, scenarioRootedAt(scenario, options.productDir), reason);
      }
      return STARTED_RUN;
    },
    get startedRuns(): readonly VitestRunStartOptions[] {
      return startedRuns;
    },
  };
}

export interface ContractVitestNodeApiLoader extends VitestNodeApiLoader {
  readonly resolvedProductDirs: readonly string[];
  readonly loadedSpecifiers: readonly string[];
  specifierFor(productDir: string): string;
}

const CONTRACT_NODE_API_ENTRY_SEGMENTS = [
  PACKAGE_DEPENDENCIES_DIRECTORY,
  VITEST_PACKAGE_NAME,
  `${VITEST_NODE_API_ENTRY}.js`,
] as const;

function reportersOf(options: Parameters<VitestNodeApi["createVitest"]>[1]): readonly Reporter[] {
  const declared = options.reporters;
  if (declared === undefined) return [];
  const entries = Array.isArray(declared) ? declared : [declared];
  return entries.filter((entry): entry is Reporter => typeof entry === "object" && !Array.isArray(entry));
}

function createContractVitestNodeApi(scenario: GeneratedRunScenario, reason: JournalRunTerminalStatus): VitestNodeApi {
  const drive = async (options: Parameters<VitestNodeApi["createVitest"]>[1]): Promise<void> => {
    for (const reporter of reportersOf(options)) {
      const runRoot = options.root;
      await driveReporterOverScenario(
        reporter,
        runRoot === undefined ? scenario : scenarioRootedAt(scenario, runRoot),
        reason,
      );
    }
  };
  return {
    createVitest: async (_mode, options) =>
      ({
        projects: [],
        start: async () => drive(options),
        close: () => Promise.resolve(),
      }) as unknown as Vitest,
    startVitest: async (_mode, _cliFilters, options = {}) => {
      await drive(options);
      return { close: () => Promise.resolve() } as unknown as Vitest;
    },
  };
}

export function createContractVitestNodeApiLoader(
  scenario: GeneratedRunScenario,
  reason: JournalRunTerminalStatus,
): ContractVitestNodeApiLoader {
  const resolvedProductDirs: string[] = [];
  const loadedSpecifiers: string[] = [];
  const specifierFor = (productDir: string): string => join(productDir, ...CONTRACT_NODE_API_ENTRY_SEGMENTS);
  return {
    specifierFor,
    resolve(productDir: string): VitestNodeApiResolution {
      resolvedProductDirs.push(productDir);
      return { resolved: true, specifier: specifierFor(productDir) };
    },
    load(specifier: string): Promise<VitestNodeApi> {
      loadedSpecifiers.push(specifier);
      return Promise.resolve(createContractVitestNodeApi(scenario, reason));
    },
    get resolvedProductDirs(): readonly string[] {
      return resolvedProductDirs;
    },
    get loadedSpecifiers(): readonly string[] {
      return loadedSpecifiers;
    },
  };
}

export interface InterleavedSinkObservation {
  readonly sink: RecordingEvidenceSink;
  readonly appended: readonly RecordedSinkCall[];
}

export function observeInterleavedSinkAppends(
  scopes: readonly TestScopeUnit[],
  findings: readonly TestFinding[],
): InterleavedSinkObservation {
  const sink = createRecordingEvidenceSink();
  const appended: RecordedSinkCall[] = [];
  for (let i = 0; i < Math.max(scopes.length, findings.length); i += 1) {
    if (i < scopes.length) {
      const unit = scopes[i];
      sink.appendScope(unit);
      appended.push({ kind: "scope", unit });
    }
    if (i < findings.length) {
      const finding = findings[i];
      sink.appendFinding(finding);
      appended.push({ kind: "finding", finding });
    }
  }
  return { sink, appended };
}

export interface AsyncAppendTimingObservation<T> {
  readonly beforeAwait: readonly T[];
  readonly afterMicrotask: readonly T[];
  readonly afterAwait: readonly T[];
}

export interface AsyncSinkTimingObservation {
  readonly scope: AsyncAppendTimingObservation<TestScopeUnit>;
  readonly finding: AsyncAppendTimingObservation<TestFinding>;
}

export async function observeAsyncSinkAppendTiming(
  unit: TestScopeUnit,
  finding: TestFinding,
): Promise<AsyncSinkTimingObservation> {
  const sink = createAsyncRecordingEvidenceSink();

  const scopePending = sink.appendScope(unit);
  const scopeBeforeAwait = [...sink.scopes];
  await Promise.resolve();
  const scopeAfterMicrotask = [...sink.scopes];
  await scopePending;
  const scopeAfterAwait = [...sink.scopes];

  const findingPending = sink.appendFinding(finding);
  const findingBeforeAwait = [...sink.findings];
  await Promise.resolve();
  const findingAfterMicrotask = [...sink.findings];
  await findingPending;
  const findingAfterAwait = [...sink.findings];

  return {
    scope: { beforeAwait: scopeBeforeAwait, afterMicrotask: scopeAfterMicrotask, afterAwait: scopeAfterAwait },
    finding: { beforeAwait: findingBeforeAwait, afterMicrotask: findingAfterMicrotask, afterAwait: findingAfterAwait },
  };
}

function buildTestModuleDouble(
  scenario: GeneratedRunScenario,
  options: { readonly projectRoot?: string; readonly diagnostic?: TestModule["diagnostic"] } = {},
): TestModule {
  return {
    moduleId: scenario.moduleId,
    project: { config: { root: options.projectRoot ?? scenario.reads.productRoot } },
    diagnostic: options.diagnostic ?? (() => ({
      importDurations: Object.fromEntries(loadedReadPaths(scenario.reads).map((path) => [path, {}])),
    })),
    meta: () => ({ [READ_RECORDER_META_KEY]: openedReadPaths(scenario.reads) }),
  } as unknown as TestModule;
}

function buildReporterForScenario(
  sink: TestRunEvidenceSink,
  scenario: GeneratedRunScenario,
  realProductRoot?: string,
): JournalReporter {
  const { lockfile } = scenario.reads;
  return createJournalReporter(sink, {
    ...(lockfile === undefined ? {} : { lockfilePath: absoluteReadPath(scenario.reads, lockfile) }),
    ...(realProductRoot === undefined ? {} : { realProductRoot }),
  });
}

function buildTestCaseDouble(moduleId: string, runCase: GeneratedRunCase): TestCase {
  return {
    module: { moduleId },
    fullName: runCase.testName,
    result: () => ({ state: runCase.state, errors: runCase.errors.map((message) => ({ message })) }),
  } as unknown as TestCase;
}

export async function driveReporterOverScenario(
  reporter: Reporter,
  scenario: GeneratedRunScenario,
  reason: JournalRunTerminalStatus,
  moduleOptions: Parameters<typeof buildTestModuleDouble>[1] = {},
): Promise<void> {
  const testModule = buildTestModuleDouble(scenario, moduleOptions);
  await reporter.onTestModuleStart?.(testModule);
  for (const runCase of scenario.cases) {
    await reporter.onTestCaseResult?.(buildTestCaseDouble(scenario.moduleId, runCase));
  }
  await reporter.onTestModuleEnd?.(testModule);
  await reporter.onTestRunEnd?.([testModule], [], reason);
}

export interface ReporterMappingObservation {
  readonly scopes: readonly TestScopeUnit[];
  readonly findings: readonly TestFinding[];
  readonly terminalStatus: JournalRunTerminalStatus | undefined;
}

export async function observeJournalReporterMapping(
  scenario: GeneratedRunScenario,
  reason: JournalRunTerminalStatus,
): Promise<ReporterMappingObservation> {
  const sink = createRecordingEvidenceSink();
  const reporter = buildReporterForScenario(sink, scenario);
  await driveReporterOverScenario(reporter, scenario, reason);
  return { scopes: sink.scopes, findings: sink.findings, terminalStatus: reporter.terminalStatus };
}

export const DIAGNOSTIC_UNAVAILABILITY = {
  RAISES: "raises",
  NO_DURATIONS: "no-durations",
} as const;
export type DiagnosticUnavailability = (typeof DIAGNOSTIC_UNAVAILABILITY)[keyof typeof DIAGNOSTIC_UNAVAILABILITY];

export async function observeJournalReporterWithUnavailableDiagnostic(
  scenario: GeneratedRunScenario,
  unavailability: DiagnosticUnavailability,
): Promise<readonly TestScopeUnit[]> {
  const sink = createRecordingEvidenceSink();
  const reporter = buildReporterForScenario(sink, scenario);
  const diagnostic = unavailability === DIAGNOSTIC_UNAVAILABILITY.RAISES
    ? () => {
      throw new Error(sampleGeneratedValue(arbitraryDomainLiteral()));
    }
    : () => ({});
  await driveReporterOverScenario(
    reporter,
    scenario,
    JOURNAL_RUN_TERMINAL_STATUS.PASSED,
    { diagnostic: diagnostic as unknown as TestModule["diagnostic"] },
  );
  return sink.scopes;
}

export interface SymlinkedProductRoots {
  readonly realRoot: string;
  readonly linkRoot: string;
  readonly fs: Pick<JournalReporterFileSystem, "realpathSync">;
}

const SYMLINKED_PRODUCT_DIRECTORY = "product";
const SYMLINKED_PRODUCT_LINK = "link";

export function withSymlinkedProductRoot<T>(callback: (roots: SymlinkedProductRoots) => Promise<T>): Promise<T> {
  const base = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const realRoot = posix.join(base, SYMLINKED_PRODUCT_DIRECTORY);
  const linkRoot = posix.join(base, SYMLINKED_PRODUCT_LINK);
  const fs: Pick<JournalReporterFileSystem, "realpathSync"> = {
    realpathSync: (path) => (path === linkRoot ? realRoot : path),
  };
  return callback({ realRoot, linkRoot, fs });
}

export interface SymlinkedRootObservation {
  readonly realRootScenario: GeneratedRunScenario;
  readonly scopes: readonly TestScopeUnit[];
}

export async function observeJournalReporterOverSymlinkedRoot(
  scenario: GeneratedRunScenario,
  roots: SymlinkedProductRoots,
): Promise<SymlinkedRootObservation> {
  const realRootScenario: GeneratedRunScenario = {
    ...scenario,
    reads: { ...scenario.reads, productRoot: roots.realRoot },
  };
  const sink = createRecordingEvidenceSink();
  const reporter = buildReporterForScenario(sink, realRootScenario, realRootOf(roots.linkRoot, roots.fs));
  await driveReporterOverScenario(reporter, realRootScenario, JOURNAL_RUN_TERMINAL_STATUS.PASSED, {
    projectRoot: roots.linkRoot,
  });
  return { realRootScenario, scopes: sink.scopes };
}

export interface CaseResultSnapshot {
  readonly runCase: GeneratedRunCase;
  readonly findings: readonly TestFinding[];
}

export interface ReporterPerHookObservation {
  readonly scopesBeforeModuleEnd: readonly TestScopeUnit[];
  readonly scopesAfterModuleEnd: readonly TestScopeUnit[];
  readonly caseSnapshots: readonly CaseResultSnapshot[];
}

export async function observeReporterPerHook(scenario: GeneratedRunScenario): Promise<ReporterPerHookObservation> {
  const sink = createRecordingEvidenceSink();
  const reporter = buildReporterForScenario(sink, scenario);
  const testModule = buildTestModuleDouble(scenario);
  await reporter.onTestModuleStart?.(testModule);
  const caseSnapshots: CaseResultSnapshot[] = [];
  for (const runCase of scenario.cases) {
    await reporter.onTestCaseResult?.(buildTestCaseDouble(scenario.moduleId, runCase));
    caseSnapshots.push({ runCase, findings: [...sink.findings] });
  }
  const scopesBeforeModuleEnd = [...sink.scopes];
  await reporter.onTestModuleEnd?.(testModule);
  return { scopesBeforeModuleEnd, scopesAfterModuleEnd: [...sink.scopes], caseSnapshots };
}

export interface ReporterAsyncSinkObservation {
  readonly scopesAfterModuleEnd: readonly TestScopeUnit[];
  readonly findingsAfterCases: readonly TestFinding[];
}

export async function observeReporterWithAsyncSink(
  scenario: GeneratedRunScenario,
): Promise<ReporterAsyncSinkObservation> {
  const sink = createAsyncRecordingEvidenceSink();
  const reporter = buildReporterForScenario(sink, scenario);
  const testModule = buildTestModuleDouble(scenario);
  await reporter.onTestModuleStart?.(testModule);
  for (const runCase of scenario.cases) {
    await reporter.onTestCaseResult?.(buildTestCaseDouble(scenario.moduleId, runCase));
  }
  const findingsAfterCases = [...sink.findings];
  await reporter.onTestModuleEnd?.(testModule);
  return { scopesAfterModuleEnd: [...sink.scopes], findingsAfterCases };
}

async function driveReporterCatchingHookRejections(
  reporter: Reporter,
  scenario: GeneratedRunScenario,
  reason: JournalRunTerminalStatus,
): Promise<number> {
  let caught = 0;
  const fire = async (hook: () => unknown): Promise<void> => {
    try {
      await hook();
    } catch {
      caught += 1;
    }
  };
  const testModule = buildTestModuleDouble(scenario);
  await fire(() => reporter.onTestModuleStart?.(testModule));
  for (const runCase of scenario.cases) {
    await fire(() => reporter.onTestCaseResult?.(buildTestCaseDouble(scenario.moduleId, runCase)));
  }
  await fire(() => reporter.onTestModuleEnd?.(testModule));
  await fire(() => reporter.onTestRunEnd?.([testModule], [], reason));
  return caught;
}

export interface RejectingSinkRunObservation {
  readonly issuedFailures: readonly Error[];
  readonly hookRejectionsCaught: number;
  readonly rejection: unknown;
  readonly resolved: JournalRunOutcome | undefined;
}

export async function observeStreamingRunWithRejectingSink(
  scenario: GeneratedRunScenario,
  reason: JournalRunTerminalStatus,
): Promise<RejectingSinkRunObservation> {
  const sink = createRejectingEvidenceSink(sampleGeneratedValue(arbitraryDomainLiteral()));
  let hookRejectionsCaught = 0;
  const starter: VitestRunStarter = {
    async start(options: VitestRunStartOptions): Promise<VitestRunStart> {
      for (const reporter of options.reporters) {
        hookRejectionsCaught += await driveReporterCatchingHookRejections(reporter, scenario, reason);
      }
      return STARTED_RUN;
    },
  };
  let rejection: unknown;
  let resolved: JournalRunOutcome | undefined;
  try {
    resolved = await runTestsStreaming(sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest()), {
      sink,
      starter,
      findLockfile: () => undefined,
      findVitestEntry: () => undefined,
      resolveRealRoot: (root) => root,
    });
  } catch (error: unknown) {
    rejection = error;
  }
  return { issuedFailures: sink.issuedFailures, hookRejectionsCaught, rejection, resolved };
}

export async function observeStreamingRunStart(
  request: JournalRunRequest,
): Promise<readonly VitestRunStartOptions[]> {
  const starter = createSpyVitestRunStarter();
  await runTestsStreaming(request, {
    sink: createRecordingEvidenceSink(),
    starter,
    findLockfile: () => undefined,
    findVitestEntry: () => undefined,
    resolveRealRoot: (root) => root,
  });
  return starter.startedRuns;
}

const PRODUCT_SUPPLIED_VERSION = "0.0.0-product-supplied";
const ESM_PACKAGE_TYPE = "module";

export interface RecordedVitestStart {
  readonly mode: string;
  readonly files: readonly string[];
  readonly root: string;
}

const NODE_API_EXPORT_SUBPATH = `./${VITEST_NODE_API_ENTRY}`;
const NODE_API_ENTRY_FILENAME = `${VITEST_NODE_API_ENTRY}.js`;
const PACKAGE_ROOT_EXPORT_SUBPATH = ".";
const PACKAGE_ROOT_ENTRY = "./index.js";
const MALFORMED_MANIFEST_TEXT = "{";
const REQUIRE_CONDITION = "require";
const PRESENT_NODE_API_ENTRY_SOURCE = "export {};\n";
const NODE_API_TYPES_FILENAME = `${VITEST_NODE_API_ENTRY}.d.ts`;

const UNCONDITIONAL_NODE_API_EXPORTS: Readonly<Record<string, unknown>> = {
  [NODE_API_EXPORT_SUBPATH]: `./${NODE_API_ENTRY_FILENAME}`,
};
const IMPORT_CONDITIONED_NODE_API_EXPORTS: Readonly<Record<string, unknown>> = {
  [NODE_API_EXPORT_SUBPATH]: {
    import: `./${NODE_API_ENTRY_FILENAME}`,
    types: `./${NODE_API_TYPES_FILENAME}`,
  },
};
const PATTERN_NODE_API_EXPORTS: Readonly<Record<string, unknown>> = {
  "./*": "./*.js",
};

function productVitestManifest(exports: Readonly<Record<string, unknown>>): string {
  return JSON.stringify({
    name: VITEST_PACKAGE_NAME,
    version: PRODUCT_SUPPLIED_VERSION,
    type: ESM_PACKAGE_TYPE,
    exports,
  });
}

function createInMemoryJournalFs(files: ReadonlyMap<string, string>): JournalReporterFileSystem {
  return {
    existsSync: (path) => files.has(posix.normalize(path)),
    readFileSync: (path) => {
      const text = files.get(posix.normalize(path));
      if (text === undefined) throw new Error(`ENOENT: ${path}`);
      return text;
    },
    realpathSync: (path) => posix.normalize(path),
  };
}

export interface UnresolvableNodeApiObservation {
  readonly request: JournalRunRequest;
  readonly resolution: VitestNodeApiResolution;
  readonly sink: RecordingEvidenceSink;
  readonly invocation: JournalRunInvocation;
}

export interface ProductsWithoutNodeApiObservation {
  readonly withoutNodeExport: UnresolvableNodeApiObservation;
  readonly nodeEntryMissing: UnresolvableNodeApiObservation;
  readonly requireOnlyNodeExport: UnresolvableNodeApiObservation;
  readonly malformedManifest: {
    readonly request: JournalRunRequest;
    readonly resolutionError: unknown;
  };
}

async function observeUnresolvableNodeApi(
  manifestText: string,
  entrySource?: string,
): Promise<UnresolvableNodeApiObservation> {
  const testPaths = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest()).testPaths;
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const packageDir = posix.join(productDir, PACKAGE_DEPENDENCIES_DIRECTORY, VITEST_PACKAGE_NAME);
  const files = new Map<string, string>([
    [posix.join(packageDir, PACKAGE_MANIFEST_FILENAME), manifestText],
  ]);
  if (entrySource !== undefined) {
    files.set(posix.join(packageDir, NODE_API_ENTRY_FILENAME), entrySource);
  }
  const fs = createInMemoryJournalFs(files);
  const loader = createProductVitestNodeApiLoader(fs, () => Promise.reject(new Error("should not load")));
  const request: JournalRunRequest = { productDir, testPaths };
  const resolution = loader.resolve(productDir);
  const sink = createRecordingEvidenceSink();
  const invocation = await descriptorRunTestsStreaming(request, {
    sink,
    starter: createVitestRunStarter(loader),
    isLanguagePresent: () => true,
    findLockfile: () => undefined,
    findVitestEntry: () => undefined,
    resolveRealRoot: (root) => root,
  });
  return { request, resolution, sink, invocation };
}

export async function observeProductsWithoutNodeApi(): Promise<ProductsWithoutNodeApiObservation> {
  const withoutNodeExport = await observeUnresolvableNodeApi(
    productVitestManifest({ [PACKAGE_ROOT_EXPORT_SUBPATH]: PACKAGE_ROOT_ENTRY }),
  );
  const nodeEntryMissing = await observeUnresolvableNodeApi(
    productVitestManifest({ [NODE_API_EXPORT_SUBPATH]: `./${NODE_API_ENTRY_FILENAME}` }),
  );
  const requireOnlyNodeExport = await observeUnresolvableNodeApi(
    productVitestManifest({ [NODE_API_EXPORT_SUBPATH]: { [REQUIRE_CONDITION]: `./${NODE_API_ENTRY_FILENAME}` } }),
    PRESENT_NODE_API_ENTRY_SOURCE,
  );
  const testPaths = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest()).testPaths;
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const packageDir = posix.join(productDir, PACKAGE_DEPENDENCIES_DIRECTORY, VITEST_PACKAGE_NAME);
  const fs = createInMemoryJournalFs(
    new Map([[posix.join(packageDir, PACKAGE_MANIFEST_FILENAME), MALFORMED_MANIFEST_TEXT]]),
  );
  const loader = createProductVitestNodeApiLoader(fs, () => Promise.reject(new Error("should not load")));
  const request: JournalRunRequest = { productDir, testPaths };
  let resolutionError: unknown;
  try {
    loader.resolve(productDir);
  } catch (error: unknown) {
    resolutionError = error;
  }
  return {
    withoutNodeExport,
    nodeEntryMissing,
    requireOnlyNodeExport,
    malformedManifest: { request, resolutionError },
  };
}

export interface ProductResolvedStreamingRunObservation {
  readonly request: JournalRunRequest;
  readonly scenario: GeneratedRunScenario;
  readonly reason: JournalRunTerminalStatus;
  readonly loader: ContractVitestNodeApiLoader;
  readonly sink: RecordingEvidenceSink;
  readonly invocation: JournalRunInvocation;
}

export async function observeProductResolvedStreamingRun(): Promise<ProductResolvedStreamingRunObservation> {
  const scenario = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.mixedRunScenario());
  const request = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest());
  const reason = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.terminalStatus());
  const loader = createContractVitestNodeApiLoader(scenario, reason);
  const sink = createRecordingEvidenceSink();
  const invocation = await descriptorRunTestsStreaming(request, {
    sink,
    starter: createVitestRunStarter(loader),
    isLanguagePresent: () => true,
    findLockfile: () => undefined,
    findVitestEntry: () => undefined,
    resolveRealRoot: (root) => root,
  });
  return { request, scenario, reason, loader, sink, invocation };
}

export interface ProductSuppliedVitestRunObservation {
  readonly request: JournalRunRequest;
  readonly reason: JournalRunTerminalStatus;
  readonly productSuppliedEntryPath: string;
  readonly resolution: VitestNodeApiResolution;
  readonly sink: RecordingEvidenceSink;
  readonly invocation: JournalRunInvocation;
  readonly recordedStart: RecordedVitestStart;
}

async function observeSuppliedVitestRun(
  packageHostDir: string,
  reason: JournalRunTerminalStatus,
  nodeApiExports: Readonly<Record<string, unknown>>,
  runProductDir: string = packageHostDir,
): Promise<ProductSuppliedVitestRunObservation> {
  const testPaths = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest()).testPaths;
  const packageDir = posix.join(packageHostDir, PACKAGE_DEPENDENCIES_DIRECTORY, VITEST_PACKAGE_NAME);
  const entryPath = posix.join(packageDir, NODE_API_ENTRY_FILENAME);
  const files = new Map<string, string>([
    [posix.join(packageDir, PACKAGE_MANIFEST_FILENAME), productVitestManifest(nodeApiExports)],
    [entryPath, PRESENT_NODE_API_ENTRY_SOURCE],
  ]);
  const fs = createInMemoryJournalFs(files);
  let recordedStart: RecordedVitestStart | undefined;
  const loader = createProductVitestNodeApiLoader(fs, async (specifier) => {
    if (specifier !== entryPath) throw new Error(`unexpected specifier: ${specifier}`);
    return {
      createVitest: async (mode, options) =>
        ({
          projects: [],
          start: async (cliFilters?: readonly string[]) => {
            recordedStart = { mode, files: [...(cliFilters ?? [])], root: options.root ?? "" };
            for (const reporter of reportersOf(options)) {
              await reporter.onTestRunEnd?.([], [], reason);
            }
          },
          close: () => Promise.resolve(),
        }) as unknown as Vitest,
      startVitest: async (mode, cliFilters, options = {}) => {
        recordedStart = { mode, files: [...(cliFilters ?? [])], root: options.root ?? "" };
        for (const reporter of reportersOf(options)) {
          await reporter.onTestRunEnd?.([], [], reason);
        }
        return { close: () => Promise.resolve() } as unknown as Vitest;
      },
    };
  });
  const request: JournalRunRequest = { productDir: runProductDir, testPaths };
  const resolution = loader.resolve(runProductDir);
  const sink = createRecordingEvidenceSink();
  const invocation = await descriptorRunTestsStreaming(request, {
    sink,
    starter: createVitestRunStarter(loader),
    isLanguagePresent: () => true,
    findLockfile: () => undefined,
    findVitestEntry: () => undefined,
    resolveRealRoot: (root) => root,
  });
  if (recordedStart === undefined) throw new Error("expected product-supplied startVitest to run");
  return { request, reason, productSuppliedEntryPath: entryPath, resolution, sink, invocation, recordedStart };
}

export function observeProductSuppliedVitestRun(): Promise<ProductSuppliedVitestRunObservation> {
  const reason = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.terminalStatus());
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  return observeSuppliedVitestRun(productDir, reason, UNCONDITIONAL_NODE_API_EXPORTS);
}

export function observePatternExportedVitestRun(): Promise<ProductSuppliedVitestRunObservation> {
  const reason = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.terminalStatus());
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  return observeSuppliedVitestRun(productDir, reason, PATTERN_NODE_API_EXPORTS);
}

export function observeImportConditionedVitestRun(): Promise<ProductSuppliedVitestRunObservation> {
  const reason = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.terminalStatus());
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  return observeSuppliedVitestRun(productDir, reason, IMPORT_CONDITIONED_NODE_API_EXPORTS);
}

export function observeHoistedVitestRun(): Promise<ProductSuppliedVitestRunObservation> {
  const reason = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.terminalStatus());
  const workspaceDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const memberDirectoryName = sampleGeneratedValue(CONFIG_TEST_GENERATOR.key());
  const productDir = posix.join(workspaceDir, memberDirectoryName);
  return observeSuppliedVitestRun(workspaceDir, reason, UNCONDITIONAL_NODE_API_EXPORTS, productDir);
}

export interface RunnerlessStreamingRunObservation {
  readonly request: JournalRunRequest;
  readonly resolution: VitestNodeApiResolution;
  readonly sink: RecordingEvidenceSink;
  readonly invocation: JournalRunInvocation;
}

export async function observeRunnerlessStreamingRun(): Promise<RunnerlessStreamingRunObservation> {
  const testPaths = sampleGeneratedValue(JOURNAL_REPORTER_TEST_GENERATOR.runRequest()).testPaths;
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const fs = createInMemoryJournalFs(new Map());
  const loader = createProductVitestNodeApiLoader(fs, () => Promise.reject(new Error("should not load")));
  const request: JournalRunRequest = { productDir, testPaths };
  const resolution = loader.resolve(productDir);
  const sink = createRecordingEvidenceSink();
  const invocation = await descriptorRunTestsStreaming(request, {
    sink,
    starter: createVitestRunStarter(loader),
    isLanguagePresent: () => true,
    findLockfile: () => undefined,
    findVitestEntry: () => undefined,
    resolveRealRoot: (root) => root,
  });
  return { request, resolution, sink, invocation };
}

export interface ProductLockfileLookupObservation {
  readonly realProductDir: string;
  readonly found: string | undefined;
}

export async function observeProductLockfileLookup(
  presentNames: readonly string[],
): Promise<ProductLockfileLookupObservation> {
  const productDir = sampleStateStoreTestValue(STATE_STORE_TEST_GENERATOR.productRoot());
  const files = new Map<string, string>(
    presentNames.map((name) => [posix.join(productDir, name), sampleGeneratedValue(arbitraryDomainLiteral())]),
  );
  const fs = createInMemoryJournalFs(files);
  return { realProductDir: productDir, found: findProductLockfile(productDir, fs) };
}

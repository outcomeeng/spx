/**
 * Shard bundle export (`--export-dir`) and import (`spx verification test import-shards`)
 * using strictly non-hidden bundle files and the appendable-journal-store contract.
 */
import { createHash } from "node:crypto";
import { dirname, isAbsolute, join, relative, sep } from "node:path";

import { discoverTestFiles } from "@/commands/test";
import type { ExecuteRunProductRoot } from "@/commands/verification-exec/cli";
import { VERIFY_CLI_EXIT_CODE } from "@/commands/verify/cli";
import { journalRunFilePath } from "@/domains/journal/run-scope";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  DEFAULT_SHARD_STRATUM,
  partitionAllTestPathsByStratum,
  type ShardSpec,
} from "@/domains/verification-exec/sharding";
import {
  headCommitOf,
  projectVerifyRun,
  type RunLocator,
  validateTestScope,
  VERIFY_APPEND_EVENT_FIELD,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import { checkJournalEventConformance, type JournalEvent } from "@/lib/agent-run-journal";
import { appendableJournalCreationMarkerPath, appendableJournalSealMarkerPath } from "@/lib/appendable-journal-store";
import { toMessage } from "@/lib/error-message";
import {
  defaultGitDependencies,
  detectGitCommonDirProductRoot,
  detectWorktreeProductRoot,
  getHeadSha,
  type GitDependencies,
} from "@/lib/git/root";
import {
  compareAsciiStrings,
  defaultStateStoreFileSystem,
  ERROR_CODE_NOT_FOUND,
  hasErrorCode,
  resolveVerificationBranchSlug,
  runFileName,
  type StateStoreFileSystem,
  validateScopeToken,
} from "@/lib/state-store";
import { authoredText, externalValue, terminal, type TerminalText } from "@/lib/terminal-text/terminal-text";
import { resolveTargetedTestFiles } from "@/lib/test-targeting";
import { type TestingRegistry, testingRegistry } from "@/test/registry";

export const SHARD_BUNDLE_SCHEMA_VERSION = 1;

export const SHARD_BUNDLE_FILES = {
  MANIFEST: "manifest.json",
  SEALED_MARKER: "sealed.marker",
  CREATED_MARKER: "created.marker",
} as const;

export const IMPORT_SHARDS_ERROR = {
  INVALID_EXPECT_SHARDS: "spx verification test import-shards requires --expect-shards <total> >= 1",
  UNRESOLVED_OPERANDS: "spx verification test import-shards matched no discovered test file for",
  HEAD_UNRESOLVED: "spx verification test import-shards could not resolve HEAD commit",
  BUNDLE_COUNT_MISMATCH: "spx verification test import-shards expected shard bundles matching --expect-shards:",
  MISSING_BUNDLE_FILE: "spx verification test import-shards missing required bundle file:",
  INVALID_MANIFEST: "spx verification test import-shards invalid manifest.json:",
  SHA256_MISMATCH: "spx verification test import-shards SHA-256 mismatch for",
  INVALID_JSONL: "spx verification test import-shards invalid or truncated JSONL in",
  UNSEALED_OR_FAILED_RUN: "spx verification test import-shards requires sealed passed run in",
  STALE_HEAD_COMMIT: "spx verification test import-shards stale or mismatched headCommit in",
  DUPLICATE_SHARD_INDEX: "spx verification test import-shards duplicate shard index:",
  EMPTY_NONEMPTY_PARTITION: "spx verification test import-shards empty scope evidence for non-empty shard:",
  SCOPE_MISMATCH: "spx verification test import-shards scope module mismatch in shard:",
  MISSING_SHARD_INDICES: "spx verification test import-shards missing shard indices",
  SUBSET_COVERAGE: "spx verification test import-shards restored modules do not match full expected scope",
} as const;

/** Serializable manifest stored as `manifest.json` inside each exported shard bundle. */
export interface ShardBundleManifest {
  readonly schemaVersion: number;
  readonly runToken: string;
  readonly headCommit?: string;
  readonly productDir?: string;
  readonly branchSlug: string;
  readonly shard?: ShardSpec;
  readonly expectedTestPaths: readonly string[];
  readonly sealed: true;
  readonly sha256: string;
}

export interface ExportShardBundleInput {
  readonly run: RunLocator;
  readonly exportDir: string;
  readonly shard?: ShardSpec;
  readonly expectedTestPaths: readonly string[];
  readonly fs?: StateStoreFileSystem;
}

export interface ImportShardsCliOptions {
  readonly dir: string;
  readonly expectShards: number;
  readonly operands: readonly string[];
  readonly recursive: boolean;
}

export interface ImportShardsCliDeps {
  readonly cwd: string;
  readonly resolveProductDir?: (cwd: string) => Promise<ExecuteRunProductRoot>;
  readonly discoverTestFiles?: (productDir: string) => Promise<readonly string[]>;
  readonly registry?: TestingRegistry;
  readonly fs?: StateStoreFileSystem;
  readonly git?: GitDependencies;
  readonly processEnv?: NodeJS.ProcessEnv;
}

export interface ImportShardsReport {
  readonly restoredCount: number;
  readonly totalShards: number;
  readonly runTokens: readonly string[];
  readonly expectedModuleCount: number;
}

export interface ImportShardsCommandResult {
  readonly exitCode: number;
  readonly report?: ImportShardsReport;
  readonly diagnostic?: TerminalText;
}

/** Classify a test file into its shard stratum via the testing registry. */
export function classifyTestPathStratum(
  filePath: string,
  registry: TestingRegistry = testingRegistry,
): string {
  for (const language of registry.languages) {
    if (language.matchesTestFile(filePath)) {
      return language.shardStratum?.(filePath) ?? DEFAULT_SHARD_STRATUM;
    }
  }
  return DEFAULT_SHARD_STRATUM;
}

function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sha256Hex(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function parseStrictJournalLines(jsonlContent: string): readonly JournalEvent[] | undefined {
  const events: JournalEvent[] = [];
  for (const rawLine of jsonlContent.split("\n")) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
    if (!checkJournalEventConformance(parsed).ok) {
      return undefined;
    }
    events.push(parsed as JournalEvent);
  }
  return events.length > 0 ? events : undefined;
}

function diagnosticError(prefix: string, detail?: string): ImportShardsCommandResult {
  return {
    exitCode: VERIFY_CLI_EXIT_CODE.ERROR,
    diagnostic: detail === undefined
      ? authoredText(prefix)
      : terminal`${authoredText(prefix)} ${externalValue(detail)}`,
  };
}

/** Export a single newly sealed verification run to `<exportDir>` with strictly non-hidden files. */
export async function exportShardBundle(input: ExportShardBundleInput): Promise<void> {
  const fs = input.fs ?? defaultStateStoreFileSystem;
  const runPath = input.run.runTarget;
  const jsonlContent = await fs.readFile(runPath, "utf8");
  const sealedContent = await fs.readFile(appendableJournalSealMarkerPath(runPath), "utf8");
  const createdContent = await fs.readFile(appendableJournalCreationMarkerPath(runPath), "utf8");
  const events = parseStrictJournalLines(jsonlContent);
  const headCommit = events === undefined ? undefined : headCommitOf(events);

  const spxMarkerIndex = runPath.indexOf("/.spx/");
  const sourceProductDir = spxMarkerIndex > 0 ? runPath.slice(0, spxMarkerIndex) : undefined;

  const manifest: ShardBundleManifest = {
    schemaVersion: SHARD_BUNDLE_SCHEMA_VERSION,
    runToken: input.run.runToken,
    ...(headCommit === undefined ? {} : { headCommit }),
    ...(sourceProductDir === undefined ? {} : { productDir: sourceProductDir }),
    branchSlug: input.run.storageNamespace,
    ...(input.shard === undefined ? {} : { shard: input.shard }),
    expectedTestPaths: [...input.expectedTestPaths],
    sealed: true,
    sha256: sha256Hex(jsonlContent),
  };

  await fs.mkdir(input.exportDir, { recursive: true });
  await fs.writeFile(join(input.exportDir, SHARD_BUNDLE_FILES.MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  await fs.writeFile(join(input.exportDir, runFileName(input.run.runToken)), jsonlContent);
  await fs.writeFile(join(input.exportDir, SHARD_BUNDLE_FILES.SEALED_MARKER), sealedContent);
  await fs.writeFile(join(input.exportDir, SHARD_BUNDLE_FILES.CREATED_MARKER), createdContent);
}

async function readFileIfPresent(fs: StateStoreFileSystem, path: string): Promise<string | undefined> {
  try {
    return await fs.readFile(path, "utf8");
  } catch (error) {
    if (hasErrorCode(error, ERROR_CODE_NOT_FOUND)) return undefined;
    throw error;
  }
}

async function discoverBundleDirectories(
  fs: StateStoreFileSystem,
  rootDir: string,
): Promise<readonly string[]> {
  const directManifest = await readFileIfPresent(fs, join(rootDir, SHARD_BUNDLE_FILES.MANIFEST));
  if (directManifest !== undefined) {
    return [rootDir];
  }
  const entries = await fs.readdir(rootDir, { withFileTypes: true });
  const directories: string[] = [];
  for (const entry of entries) {
    if (entry.isFile()) continue;
    const candidate = join(rootDir, entry.name);
    if ((await fs.lstat(candidate)).isDirectory()) {
      directories.push(candidate);
    }
  }
  return directories.sort(compareAsciiStrings);
}

function validateManifest(raw: string): ShardBundleManifest | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!isJsonRecord(parsed)) return undefined;
  if (parsed.schemaVersion !== SHARD_BUNDLE_SCHEMA_VERSION) return undefined;
  if (parsed.sealed !== true) return undefined;
  if (typeof parsed.runToken !== "string" || !validateScopeToken(parsed.runToken).ok) return undefined;
  if (typeof parsed.branchSlug !== "string" || parsed.branchSlug.length === 0) return undefined;
  if (typeof parsed.sha256 !== "string" || parsed.sha256.length === 0) return undefined;
  if (!Array.isArray(parsed.expectedTestPaths) || !parsed.expectedTestPaths.every((p) => typeof p === "string")) {
    return undefined;
  }
  if (parsed.headCommit !== undefined && typeof parsed.headCommit !== "string") return undefined;
  if (parsed.productDir !== undefined && typeof parsed.productDir !== "string") return undefined;
  if (!isJsonRecord(parsed.shard)) return undefined;
  const { index, total } = parsed.shard;
  if (
    typeof index !== "number"
    || typeof total !== "number"
    || !Number.isInteger(index)
    || !Number.isInteger(total)
    || index < 1
    || total < 1
    || index > total
  ) {
    return undefined;
  }
  return parsed as unknown as ShardBundleManifest;
}

function normalizeModuleId(
  moduleId: string,
  sourceProductDir: string | undefined,
  targetProductDir: string,
): string {
  if (!isAbsolute(moduleId)) return moduleId;
  const root = sourceProductDir !== undefined && moduleId.startsWith(`${sourceProductDir}/`)
    ? sourceProductDir
    : moduleId.startsWith(`${targetProductDir}/`)
    ? targetProductDir
    : undefined;
  if (root === undefined) return moduleId;
  return relative(root, moduleId).split(sep).join("/");
}

function recordedModulesFromEvents(
  events: readonly JournalEvent[],
  sourceProductDir: string | undefined,
  targetProductDir: string,
): ReadonlySet<string> {
  const modules = new Set<string>();
  for (const event of events) {
    if (event.type !== VERIFY_APPEND_EVENT_TYPE.SCOPE || !isJsonRecord(event.data)) continue;
    const scope = validateTestScope(event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD]);
    if (scope.ok) modules.add(normalizeModuleId(scope.value.moduleId, sourceProductDir, targetProductDir));
  }
  return modules;
}

function setsEqual(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  if (left.size !== right.size) return false;
  for (const item of left) {
    if (!right.has(item)) return false;
  }
  return true;
}

interface ValidatedShardBundle {
  readonly manifest: ShardBundleManifest;
  readonly jsonlContent: string;
  readonly sealedContent: string;
  readonly recordedModules: ReadonlySet<string>;
}

type BundleValidationOutcome =
  | { readonly ok: true; readonly bundle: ValidatedShardBundle }
  | { readonly ok: false; readonly failure: ImportShardsCommandResult };

async function validateOneShardBundle(params: {
  readonly fs: StateStoreFileSystem;
  readonly bundleDir: string;
  readonly expectShards: number;
  readonly currentHead: string | null;
  readonly targetProductDir: string;
  readonly expectedPartitions: readonly (readonly string[])[];
  readonly seenIndices: Set<number>;
}): Promise<BundleValidationOutcome> {
  const { fs, bundleDir, expectShards, currentHead, targetProductDir, expectedPartitions, seenIndices } = params;
  const manifestRaw = await readFileIfPresent(fs, join(bundleDir, SHARD_BUNDLE_FILES.MANIFEST));
  if (manifestRaw === undefined) {
    return {
      ok: false,
      failure: diagnosticError(IMPORT_SHARDS_ERROR.MISSING_BUNDLE_FILE, join(bundleDir, SHARD_BUNDLE_FILES.MANIFEST)),
    };
  }
  const sealedContent = await readFileIfPresent(fs, join(bundleDir, SHARD_BUNDLE_FILES.SEALED_MARKER));
  if (sealedContent === undefined) {
    return {
      ok: false,
      failure: diagnosticError(
        IMPORT_SHARDS_ERROR.MISSING_BUNDLE_FILE,
        join(bundleDir, SHARD_BUNDLE_FILES.SEALED_MARKER),
      ),
    };
  }
  const createdContent = await readFileIfPresent(fs, join(bundleDir, SHARD_BUNDLE_FILES.CREATED_MARKER));
  if (createdContent === undefined) {
    return {
      ok: false,
      failure: diagnosticError(
        IMPORT_SHARDS_ERROR.MISSING_BUNDLE_FILE,
        join(bundleDir, SHARD_BUNDLE_FILES.CREATED_MARKER),
      ),
    };
  }
  const manifest = validateManifest(manifestRaw);
  if (manifest === undefined || manifest.shard === undefined || manifest.shard.total !== expectShards) {
    return { ok: false, failure: diagnosticError(IMPORT_SHARDS_ERROR.INVALID_MANIFEST, bundleDir) };
  }
  if (seenIndices.has(manifest.shard.index)) {
    return {
      ok: false,
      failure: diagnosticError(IMPORT_SHARDS_ERROR.DUPLICATE_SHARD_INDEX, String(manifest.shard.index)),
    };
  }
  seenIndices.add(manifest.shard.index);

  const jsonlPath = join(bundleDir, runFileName(manifest.runToken));
  const jsonlContent = await readFileIfPresent(fs, jsonlPath);
  if (jsonlContent === undefined) {
    return { ok: false, failure: diagnosticError(IMPORT_SHARDS_ERROR.MISSING_BUNDLE_FILE, jsonlPath) };
  }
  if (sha256Hex(jsonlContent) !== manifest.sha256) {
    return { ok: false, failure: diagnosticError(IMPORT_SHARDS_ERROR.SHA256_MISMATCH, jsonlPath) };
  }
  const events = parseStrictJournalLines(jsonlContent);
  if (events === undefined) {
    return { ok: false, failure: diagnosticError(IMPORT_SHARDS_ERROR.INVALID_JSONL, jsonlPath) };
  }
  const projection = projectVerifyRun(events);
  if (!projection.sealed || projection.terminalStatus !== JOURNAL_RUN_STATE_STATUS.PASSED) {
    return { ok: false, failure: diagnosticError(IMPORT_SHARDS_ERROR.UNSEALED_OR_FAILED_RUN, jsonlPath) };
  }
  const eventHeadCommit = headCommitOf(events);
  if (currentHead !== null && (manifest.headCommit !== currentHead || eventHeadCommit !== currentHead)) {
    return { ok: false, failure: diagnosticError(IMPORT_SHARDS_ERROR.STALE_HEAD_COMMIT, jsonlPath) };
  }

  const expectedPartition = new Set(expectedPartitions[manifest.shard.index - 1] ?? []);
  const recordedModules = recordedModulesFromEvents(events, manifest.productDir, targetProductDir);
  if (expectedPartition.size > 0 && recordedModules.size === 0) {
    return {
      ok: false,
      failure: diagnosticError(IMPORT_SHARDS_ERROR.EMPTY_NONEMPTY_PARTITION, String(manifest.shard.index)),
    };
  }
  if (!setsEqual(recordedModules, expectedPartition)) {
    return { ok: false, failure: diagnosticError(IMPORT_SHARDS_ERROR.SCOPE_MISMATCH, String(manifest.shard.index)) };
  }
  return { ok: true, bundle: { manifest, jsonlContent, sealedContent, recordedModules } };
}

function rewriteBundleJsonlForTarget(
  jsonlContent: string,
  sourceProductDir: string | undefined,
  targetProductDir: string,
): string {
  if (sourceProductDir === undefined || sourceProductDir === targetProductDir) {
    return jsonlContent;
  }
  return jsonlContent
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (trimmed.length === 0) return line;
      const event = JSON.parse(trimmed) as JournalEvent;
      if (event.type !== VERIFY_APPEND_EVENT_TYPE.SCOPE || !isJsonRecord(event.data)) return line;
      const payload = event.data[VERIFY_APPEND_EVENT_FIELD.PAYLOAD];
      if (!isJsonRecord(payload) || typeof payload.moduleId !== "string") return line;
      const normalized = normalizeModuleId(payload.moduleId, sourceProductDir, targetProductDir);
      if (normalized === payload.moduleId) return line;
      return JSON.stringify({
        ...event,
        data: { ...event.data, [VERIFY_APPEND_EVENT_FIELD.PAYLOAD]: { ...payload, moduleId: normalized } },
      });
    })
    .join("\n");
}

async function restoreShardBundles(params: {
  readonly fs: StateStoreFileSystem;
  readonly productDir: string;
  readonly worktreeProductDir: string;
  readonly branchSlug: string;
  readonly bundles: readonly ValidatedShardBundle[];
}): Promise<string | undefined> {
  for (const bundle of params.bundles) {
    const runPathResult = journalRunFilePath({
      productDir: params.productDir,
      branchSlug: params.branchSlug,
      type: VERIFY_VERIFICATION_TYPE.TEST,
      runToken: bundle.manifest.runToken,
    });
    if (!runPathResult.ok) return runPathResult.error;
    const targetRunPath = runPathResult.value;
    await params.fs.mkdir(dirname(targetRunPath), { recursive: true });
    const contentToWrite = rewriteBundleJsonlForTarget(
      bundle.jsonlContent,
      bundle.manifest.productDir,
      params.worktreeProductDir,
    );
    await params.fs.writeFile(targetRunPath, contentToWrite);
    const creationMarkerPath = appendableJournalCreationMarkerPath(targetRunPath);
    await params.fs.rm(creationMarkerPath, { force: true });
    await params.fs.link(targetRunPath, creationMarkerPath);
    await params.fs.writeFile(appendableJournalSealMarkerPath(targetRunPath), bundle.sealedContent);
  }
  return undefined;
}

async function validateAllShardBundles(params: {
  readonly fs: StateStoreFileSystem;
  readonly bundleDirs: readonly string[];
  readonly expectShards: number;
  readonly currentHead: string | null;
  readonly targetProductDir: string;
  readonly expectedPartitions: readonly (readonly string[])[];
  readonly expectedAllPaths: readonly string[];
}): Promise<
  | { readonly ok: true; readonly bundles: readonly ValidatedShardBundle[] }
  | { readonly ok: false; readonly failure: ImportShardsCommandResult }
> {
  const seenIndices = new Set<number>();
  const bundles: ValidatedShardBundle[] = [];
  const allRecordedModules = new Set<string>();

  for (const bundleDir of params.bundleDirs) {
    const outcome = await validateOneShardBundle({
      fs: params.fs,
      bundleDir,
      expectShards: params.expectShards,
      currentHead: params.currentHead,
      targetProductDir: params.targetProductDir,
      expectedPartitions: params.expectedPartitions,
      seenIndices,
    });
    if (!outcome.ok) return outcome;
    for (const moduleId of outcome.bundle.recordedModules) {
      allRecordedModules.add(moduleId);
    }
    bundles.push(outcome.bundle);
  }

  if (seenIndices.size !== params.expectShards) {
    return { ok: false, failure: diagnosticError(IMPORT_SHARDS_ERROR.MISSING_SHARD_INDICES) };
  }
  if (!setsEqual(allRecordedModules, new Set(params.expectedAllPaths))) {
    return { ok: false, failure: diagnosticError(IMPORT_SHARDS_ERROR.SUBSET_COVERAGE) };
  }
  return { ok: true, bundles };
}

/** Validate and restore `expectShards` exported shard bundles into the branch-scoped journal store. */
export async function importShardsCommand(
  options: ImportShardsCliOptions,
  deps: ImportShardsCliDeps,
): Promise<ImportShardsCommandResult> {
  if (!Number.isInteger(options.expectShards) || options.expectShards < 1) {
    return diagnosticError(IMPORT_SHARDS_ERROR.INVALID_EXPECT_SHARDS, String(options.expectShards));
  }
  const fs = deps.fs ?? defaultStateStoreFileSystem;
  const git = deps.git ?? defaultGitDependencies;
  const root = await (deps.resolveProductDir ?? detectWorktreeProductRoot)(deps.cwd);
  const productDir = root.productDir;
  const commonRoot = root.isGitRepo ? await detectGitCommonDirProductRoot(productDir, git) : root;
  const currentHead = root.isGitRepo ? await getHeadSha(productDir, git) : null;
  if (root.isGitRepo && currentHead === null) {
    return diagnosticError(IMPORT_SHARDS_ERROR.HEAD_UNRESOLVED);
  }
  const branchSlug = await resolveVerificationBranchSlug({
    cwd: productDir,
    isGitRepo: root.isGitRepo,
    git,
    branchOverride: (deps.processEnv ?? process.env).SPX_VERIFY_BRANCH,
  });

  const discovered = await (deps.discoverTestFiles ?? discoverTestFiles)(productDir);
  const resolution = resolveTargetedTestFiles(
    discovered,
    { operands: options.operands, recursive: options.recursive },
    { productDir },
  );
  if (resolution.unresolved.length > 0) {
    return diagnosticError(IMPORT_SHARDS_ERROR.UNRESOLVED_OPERANDS, resolution.unresolved.join(", "));
  }
  const expectedAllPaths = options.operands.length === 0 ? discovered : resolution.selected;
  const expectedPartitions = partitionAllTestPathsByStratum(
    expectedAllPaths,
    (filePath) => classifyTestPathStratum(filePath, deps.registry ?? testingRegistry),
    options.expectShards,
  );

  let bundleDirs: readonly string[];
  try {
    bundleDirs = await discoverBundleDirectories(fs, options.dir);
  } catch (error) {
    return diagnosticError(IMPORT_SHARDS_ERROR.BUNDLE_COUNT_MISMATCH, toMessage(error));
  }
  if (bundleDirs.length !== options.expectShards) {
    return diagnosticError(
      IMPORT_SHARDS_ERROR.BUNDLE_COUNT_MISMATCH,
      `${bundleDirs.length} !== ${options.expectShards}`,
    );
  }

  const validation = await validateAllShardBundles({
    fs,
    bundleDirs,
    expectShards: options.expectShards,
    currentHead,
    targetProductDir: productDir,
    expectedPartitions,
    expectedAllPaths,
  });
  if (!validation.ok) return validation.failure;

  const restoreError = await restoreShardBundles({
    fs,
    productDir: commonRoot.productDir,
    worktreeProductDir: productDir,
    branchSlug,
    bundles: validation.bundles,
  });
  if (restoreError !== undefined) {
    return diagnosticError(restoreError);
  }

  return {
    exitCode: VERIFY_CLI_EXIT_CODE.OK,
    report: {
      restoredCount: validation.bundles.length,
      totalShards: options.expectShards,
      runTokens: validation.bundles.map((bundle) => bundle.manifest.runToken),
      expectedModuleCount: expectedAllPaths.length,
    },
  };
}

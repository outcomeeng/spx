/**
 * Level-1 harness for the compact-recovery directive: shipped-tree states held in memory, and the
 * `session-start` hook run over an in-memory worktree pool.
 *
 * @module testing/harnesses/hooks/compact-recovery
 */

import { join } from "node:path";

import { DEFAULT_METHODOLOGY_SOURCE, type MethodologyConfig } from "@/config/methodology";
import type { Result } from "@/config/types";
import {
  HOOK_SESSION_START_ENV,
  HOOK_SESSION_START_PAYLOAD,
  HOOK_SESSION_START_SOURCE,
} from "@/domains/hooks/session-start";
import { CONTROLLING_PID_ENV } from "@/domains/worktree/controlling-process";
import {
  type CompactDirectiveInput,
  runSessionStartHook,
  type SessionStartHookResult,
} from "@/interfaces/hooks/session-start";
import {
  FOUNDATION_MANIFEST_FIELDS,
  FOUNDATION_MANIFEST_RELATIVE_PATH,
  FOUNDATION_MANIFEST_SCHEMA_VERSION,
  FOUNDATION_PLUGIN_NAME,
  METHODOLOGY_CODING_AGENT,
  methodologyLine,
  resolveCompactRecoveryDirective,
  SOURCE_RECORD_RELATIVE_PATH,
} from "@/lib/methodology";
import { generatedSourceRecordProviding, supportsRangeExcluding } from "@testing/generators/methodology/plugin";
import { arbitraryMethodologyVersion } from "@testing/generators/methodology/tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { sampleWorktreeTestValue, WORKTREE_TEST_GENERATOR } from "@testing/generators/worktree/worktree";
import { createInMemoryHookFileSystem } from "@testing/harnesses/hooks/in-memory-claim-store";
import { createInMemoryWorktreePool } from "@testing/harnesses/hooks/in-memory-worktree-pool";

const TREE_ROOT = "/in-memory-package/methodology";
const CORE_PATH = "skills/understand/SKILL.md";
const COMPACT_RECOVERY_PATH = "skills/understand/compact-recovery.md";
const ESCAPE_TARGET_FILENAME = "outside-directive.md";

/** The shipped-tree states the directive resolution mapping exercises. */
export const COMPACT_RECOVERY_FIXTURE_VARIANT = {
  RESOLVED: "resolved",
  UNDECLARED_VERSION: "undeclared-version",
  LINE_UNSHIPPED: "line-unshipped",
  MANIFEST_ABSENT: "manifest-absent",
  MANIFEST_INVALID: "manifest-invalid",
  ENTRY_ABSENT: "entry-absent",
  RESOURCE_MISSING: "resource-missing",
  RESOURCE_ESCAPING: "resource-escaping",
  RESOURCE_INVALID_UTF8: "resource-invalid-utf8",
  PROVIDER_MISMATCH: "provider-mismatch",
  MIGRATION_UNSUPPORTED: "migration-unsupported",
  MIGRATION_UNVERIFIABLE: "migration-unverifiable",
} as const;

export type CompactRecoveryFixtureVariant =
  (typeof COMPACT_RECOVERY_FIXTURE_VARIANT)[keyof typeof COMPACT_RECOVERY_FIXTURE_VARIANT];

export interface CompactRecoveryTreeFixture {
  /** The in-memory directory standing in for spx's `methodology/` directory. */
  readonly treeRoot: string;
  /** The payload product's methodology declaration the fixture tree serves. */
  readonly methodology: MethodologyConfig;
  /** The declared exact version. */
  readonly version: string;
  /** The line the declared version derives to. */
  readonly line: string;
  /** The coding agent the fixture tree belongs to. */
  readonly codingAgent: string;
  /** The absolute path of the written manifest file. */
  readonly manifestPath: string;
  /** The plugin-relative compact-recovery entry the manifest names. */
  readonly entryPath: string;
  /** The exact directive text the resolved variant's resource carries. */
  readonly directiveText: string;
  /** The version the mismatching variant's source record declares the plugin provides. */
  readonly providesVersion: string;
  /** The migration source the unsupported variant declares. */
  readonly migratingFrom: string;
  /** The supports range the unsupported variant's source record records, which excludes that migration source. */
  readonly supportsRange: string;
  /** Resolves the directive over the fixture tree, as the hook's injected resolver. */
  readonly resolveCompactDirective: () => Promise<Result<string>>;
}

function manifestJson(compactRecovery?: string): string {
  return JSON.stringify({
    [FOUNDATION_MANIFEST_FIELDS.SCHEMA_VERSION]: FOUNDATION_MANIFEST_SCHEMA_VERSION,
    [FOUNDATION_MANIFEST_FIELDS.CORE]: CORE_PATH,
    [FOUNDATION_MANIFEST_FIELDS.REFERENCES]: [],
    [FOUNDATION_MANIFEST_FIELDS.TEMPLATES]: [],
    [FOUNDATION_MANIFEST_FIELDS.EXAMPLES]: [],
    ...(compactRecovery === undefined ? {} : { [FOUNDATION_MANIFEST_FIELDS.COMPACT_RECOVERY]: compactRecovery }),
  });
}

/** The declaration each variant serves: the undeclared variant omits the version, the unsupported variant adds the migration source. */
function methodologyFor(
  variant: CompactRecoveryFixtureVariant,
  version: string,
  migratingFrom: string,
): MethodologyConfig {
  if (variant === COMPACT_RECOVERY_FIXTURE_VARIANT.UNDECLARED_VERSION) {
    return { source: DEFAULT_METHODOLOGY_SOURCE };
  }
  if (
    variant === COMPACT_RECOVERY_FIXTURE_VARIANT.MIGRATION_UNSUPPORTED
    || variant === COMPACT_RECOVERY_FIXTURE_VARIANT.MIGRATION_UNVERIFIABLE
  ) {
    return { source: DEFAULT_METHODOLOGY_SOURCE, version, migratingFrom };
  }
  return { source: DEFAULT_METHODOLOGY_SOURCE, version };
}

/**
 * Builds one shipped-tree state in memory and hands its locations to the callback. The callback
 * owns every assertion; the harness only builds the fixture.
 */
export async function withCompactRecoveryTree(
  options: { readonly directiveText: string; readonly variant: CompactRecoveryFixtureVariant },
  callback: (fixture: CompactRecoveryTreeFixture) => Promise<void>,
): Promise<void> {
  const version = sampleGeneratedValue(arbitraryMethodologyVersion());
  const line = methodologyLine(version.text);
  if (!line.ok) throw new Error(line.error);
  const codingAgent = METHODOLOGY_CODING_AGENT.CODEX;
  const providesVersion = sampleGeneratedValue(
    arbitraryMethodologyVersion().filter((candidate) => candidate.text !== version.text),
  ).text;
  const migratingFrom = sampleGeneratedValue(arbitraryMethodologyVersion()).text;
  const supportsRange = supportsRangeExcluding(migratingFrom);
  const files = createInMemoryHookFileSystem();
  const treeRoot = TREE_ROOT;
  await files.writeDirectory(treeRoot);
  const treeDir = join(treeRoot, line.value, codingAgent, FOUNDATION_PLUGIN_NAME);
  const manifestPath = join(treeDir, FOUNDATION_MANIFEST_RELATIVE_PATH);
  if (options.variant !== COMPACT_RECOVERY_FIXTURE_VARIANT.LINE_UNSHIPPED) {
    await files.writeDirectory(treeDir);
  }

  switch (options.variant) {
    // The undeclared-version tree is complete, so the declaration is the only step that can fail.
    case COMPACT_RECOVERY_FIXTURE_VARIANT.UNDECLARED_VERSION:
    case COMPACT_RECOVERY_FIXTURE_VARIANT.RESOLVED: {
      await files.writeFile(join(treeDir, FOUNDATION_MANIFEST_RELATIVE_PATH), manifestJson(COMPACT_RECOVERY_PATH));
      await files.writeFile(join(treeDir, CORE_PATH), options.directiveText);
      await files.writeFile(join(treeDir, COMPACT_RECOVERY_PATH), options.directiveText);
      break;
    }
    case COMPACT_RECOVERY_FIXTURE_VARIANT.LINE_UNSHIPPED:
    case COMPACT_RECOVERY_FIXTURE_VARIANT.MANIFEST_ABSENT: {
      break;
    }
    case COMPACT_RECOVERY_FIXTURE_VARIANT.MANIFEST_INVALID: {
      // A leading brace with no closing structure cannot parse as JSON whatever the text.
      await files.writeFile(join(treeDir, FOUNDATION_MANIFEST_RELATIVE_PATH), `{${options.directiveText}`);
      break;
    }
    case COMPACT_RECOVERY_FIXTURE_VARIANT.ENTRY_ABSENT: {
      await files.writeFile(join(treeDir, FOUNDATION_MANIFEST_RELATIVE_PATH), manifestJson());
      await files.writeFile(join(treeDir, CORE_PATH), options.directiveText);
      break;
    }
    case COMPACT_RECOVERY_FIXTURE_VARIANT.RESOURCE_MISSING: {
      await files.writeFile(join(treeDir, FOUNDATION_MANIFEST_RELATIVE_PATH), manifestJson(COMPACT_RECOVERY_PATH));
      break;
    }
    case COMPACT_RECOVERY_FIXTURE_VARIANT.RESOURCE_INVALID_UTF8: {
      await files.writeFile(join(treeDir, FOUNDATION_MANIFEST_RELATIVE_PATH), manifestJson(COMPACT_RECOVERY_PATH));
      // 0xff can begin no UTF-8 sequence, so a strict decode always rejects this content.
      await files.writeFile(join(treeDir, COMPACT_RECOVERY_PATH), Buffer.from([0xff, 0xfe, 0xfd]));
      break;
    }
    case COMPACT_RECOVERY_FIXTURE_VARIANT.PROVIDER_MISMATCH: {
      await files.writeFile(join(treeDir, FOUNDATION_MANIFEST_RELATIVE_PATH), manifestJson(COMPACT_RECOVERY_PATH));
      await files.writeFile(join(treeDir, CORE_PATH), options.directiveText);
      await files.writeFile(join(treeDir, COMPACT_RECOVERY_PATH), options.directiveText);
      await files.writeFile(
        join(treeRoot, line.value, SOURCE_RECORD_RELATIVE_PATH),
        JSON.stringify(generatedSourceRecordProviding(providesVersion)),
      );
      break;
    }
    case COMPACT_RECOVERY_FIXTURE_VARIANT.MIGRATION_UNSUPPORTED: {
      await files.writeFile(join(treeDir, FOUNDATION_MANIFEST_RELATIVE_PATH), manifestJson(COMPACT_RECOVERY_PATH));
      await files.writeFile(join(treeDir, CORE_PATH), options.directiveText);
      await files.writeFile(join(treeDir, COMPACT_RECOVERY_PATH), options.directiveText);
      await files.writeFile(
        join(treeRoot, line.value, SOURCE_RECORD_RELATIVE_PATH),
        JSON.stringify(generatedSourceRecordProviding(version.text, supportsRange)),
      );
      break;
    }
    case COMPACT_RECOVERY_FIXTURE_VARIANT.MIGRATION_UNVERIFIABLE: {
      await files.writeFile(join(treeDir, FOUNDATION_MANIFEST_RELATIVE_PATH), manifestJson(COMPACT_RECOVERY_PATH));
      await files.writeFile(join(treeDir, CORE_PATH), options.directiveText);
      await files.writeFile(join(treeDir, COMPACT_RECOVERY_PATH), options.directiveText);
      await files.writeFile(
        join(treeRoot, line.value, SOURCE_RECORD_RELATIVE_PATH),
        JSON.stringify(generatedSourceRecordProviding(version.text)),
      );
      break;
    }
    case COMPACT_RECOVERY_FIXTURE_VARIANT.RESOURCE_ESCAPING: {
      await files.writeFile(join(treeDir, FOUNDATION_MANIFEST_RELATIVE_PATH), manifestJson(COMPACT_RECOVERY_PATH));
      const escapeTarget = join(treeRoot, ESCAPE_TARGET_FILENAME);
      await files.writeFile(escapeTarget, options.directiveText);
      await files.writeLink(escapeTarget, join(treeDir, COMPACT_RECOVERY_PATH));
      break;
    }
  }

  const methodology = methodologyFor(options.variant, version.text, migratingFrom);
  await callback({
    treeRoot,
    methodology,
    version: version.text,
    line: line.value,
    codingAgent,
    manifestPath,
    entryPath: COMPACT_RECOVERY_PATH,
    directiveText: options.directiveText,
    providesVersion,
    migratingFrom,
    supportsRange,
    resolveCompactDirective: () =>
      resolveCompactRecoveryDirective({ treeRoot, methodology, codingAgent, fs: files.methodologyTree }),
  });
}

export interface CompactHookCaseOptions {
  readonly compactStdout: boolean;
  /** The payload lifecycle source the case exercises. */
  readonly source: string;
  readonly resolveCompactDirective: (input: CompactDirectiveInput) => Promise<Result<string>>;
}

/**
 * Runs one `session-start` hook invocation against an in-memory worktree pool with
 * the fixed compact-output wiring — payload, environment, claim inputs, and the
 * injected directive resolver — and returns the raw hook result for the test to
 * judge.
 */
export async function runCompactOutputHookCase(
  options: CompactHookCaseOptions,
): Promise<Result<SessionStartHookResult>> {
  const pool = await createInMemoryWorktreePool();
  return runSessionStartHook({
    claimRandomBytes: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.randomBytes()),
    compactStdout: options.compactStdout,
    content: JSON.stringify({
      [HOOK_SESSION_START_PAYLOAD.CWD]: pool.worktreePath,
      [HOOK_SESSION_START_PAYLOAD.SOURCE]: options.source,
    }),
    cwd: pool.container,
    envFile: join(pool.container, sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.envFileName())),
    envFileSystem: pool.files.envFiles,
    fs: pool.files.claims,
    gitDeps: pool.gitDeps,
    worktreesDir: pool.worktreesDir,
    processTable: pool.processTable,
    resolveCompactDirective: options.resolveCompactDirective,
    selfPid: pool.holder.pid,
    env: {
      [CONTROLLING_PID_ENV]: String(pool.holder.pid),
      [HOOK_SESSION_START_ENV.CODEX_THREAD_ID]: sampleWorktreeTestValue(WORKTREE_TEST_GENERATOR.sessionId()),
    },
  });
}

/**
 * Materializes the resolved-variant tree for the supplied directive text and
 * runs one compact-source hook invocation through the real library resolver,
 * handing the raw result and fixture to the callback.
 */
export async function withResolvedCompactOutputCase(
  directiveText: string,
  callback: (
    result: Result<SessionStartHookResult>,
    fixture: CompactRecoveryTreeFixture,
  ) => Promise<void> | void,
): Promise<void> {
  await withCompactRecoveryTree(
    { directiveText, variant: COMPACT_RECOVERY_FIXTURE_VARIANT.RESOLVED },
    async (fixture) => {
      const result = await runCompactOutputHookCase({
        compactStdout: true,
        source: HOOK_SESSION_START_SOURCE.COMPACT,
        resolveCompactDirective: fixture.resolveCompactDirective,
      });
      await callback(result, fixture);
    },
  );
}

export interface RecordingCompactDirectiveResolver {
  readonly resolver: (input: CompactDirectiveInput) => Promise<Result<string>>;
  /** One entry per invocation: the product directory the adapter resolved against. */
  readonly invocations: readonly string[];
}

/** A recording resolver: returns the supplied directive and records each invocation for the test to judge. */
export function createRecordingCompactDirectiveResolver(directiveText: string): RecordingCompactDirectiveResolver {
  const invocations: string[] = [];
  return {
    invocations,
    resolver: (input: CompactDirectiveInput) => {
      invocations.push(input.productDir);
      return Promise.resolve({ ok: true, value: directiveText });
    },
  };
}

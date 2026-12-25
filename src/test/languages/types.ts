/**
 * Language descriptor contract for the testing registry.
 *
 * Each language declares its test-runner participation through a typed
 * descriptor: a presence predicate, the test-file patterns it owns, a pure
 * exclusion-flag generator, and a `runTests` operation that invokes the runner
 * through an injected command runner. Composing these descriptors into a registry
 * and dispatching the `spx test` command are separate, higher-level concerns.
 */

import type { TestPathVerdict, TestPathVerdictValue } from "@/test/run-state";

/** Result of a single command-runner invocation. */
export interface TestRunCommandResult {
  readonly exitCode: number;
  readonly output?: TestRunCommandOutput;
}

/** File artifacts containing a command runner's raw output streams. */
export interface TestRunCommandOutput {
  readonly stdoutPath: string;
  readonly stderrPath: string;
  readonly failingTestPaths?: readonly string[];
}

/** Dependencies injected into a language runner's detection and invocation paths. */
export interface TestRunnerDependencies {
  /** Optional test override for descriptor-owned language presence detection. */
  readonly isLanguagePresent?: (productDir: string) => boolean;
  /** Executes a command, returning its terminal exit code. */
  readonly runCommand: (command: string, args: readonly string[]) => Promise<TestRunCommandResult>;
  /** Reads a runner's machine-readable report file; defaults to reading the file from disk. */
  readonly readReport?: (path: string) => Promise<string>;
  /** Removes a runner's machine-readable report file; defaults to deleting the file from disk. */
  readonly removeReport?: (path: string) => Promise<void>;
  /** Resolves symbolic links in a product directory path; defaults to `node:fs/promises` `realpath`. */
  readonly resolveRealPath?: (path: string) => Promise<string>;
}

/** Result from a related-test resolver command that emits parseable stdout. */
export interface RelatedTestCommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** One test file that reaches requested source files, with exactly the source files it reaches. */
export interface RelatedTest {
  readonly testPath: string;
  readonly sourcePaths: readonly string[];
}

/** Related-test resolver output: each related test, plus every source file the resolver accounts for. */
export interface RelatedTestResolution {
  readonly relatedTests: readonly RelatedTest[];
  readonly resolvedSourcePaths: readonly string[];
}

/** Dependencies injected into a language's related-test resolver. */
export interface RelatedTestDependencies {
  readonly isLanguagePresent?: (productDir: string) => boolean;
  readonly runCommand: (command: string, args: readonly string[]) => Promise<RelatedTestCommandResult>;
  readonly readFile: (path: string) => Promise<string>;
}

/** Request to resolve source files to related test file paths. */
export interface RelatedTestRequest {
  readonly productDir: string;
  readonly sourcePaths: readonly string[];
  readonly candidateTestPaths: readonly string[];
  readonly baseRef: string;
}

/** A unit of test coverage a journal-streaming run reports: one test module. */
export interface TestScopeUnit {
  /** The module identity (its resolved file path). */
  readonly moduleId: string;
  /** The product-relative paths the module read; absent when the module read no product file. */
  readonly readPaths?: readonly string[];
}

/** A validated problem a journal-streaming run reports: one failing test case. */
export interface TestFinding {
  /** The module the failing case belongs to. */
  readonly moduleId: string;
  /** The failing case's full name within its module. */
  readonly testName: string;
  /** The error messages the case failed with. */
  readonly errors: readonly string[];
}

/**
 * The evidence-append port a journal-streaming run forwards scope and finding events to. Each
 * append is awaitable so a sink backed by asynchronous journal writes completes its write before
 * the run advances; a synchronous sink returns `void` and is awaited to no effect. Language-neutral:
 * the verification executor backs this port with the recorder's evidence-append operations without
 * naming a language.
 */
export interface TestRunEvidenceSink {
  /** Records that a test module was covered by the run. */
  appendScope(unit: TestScopeUnit): void | Promise<void>;
  /** Records that a test case failed. */
  appendFinding(finding: TestFinding): void | Promise<void>;
}

/** Terminal statuses a journal-streaming run yields for the consumer to seal with. */
export const JOURNAL_RUN_TERMINAL_STATUS = {
  PASSED: "passed",
  FAILED: "failed",
  INTERRUPTED: "interrupted",
} as const;

/** Terminal status a journal-streaming run yields for the consumer to seal with. */
export type JournalRunTerminalStatus = (typeof JOURNAL_RUN_TERMINAL_STATUS)[keyof typeof JOURNAL_RUN_TERMINAL_STATUS];

/** Outcome of a descriptor's journal-streaming run: gated out by detection, unresolvable in the product, or invoked with its terminal status. */
export type JournalRunInvocation =
  | {
    /** Detection gated the runner out before any run started. */
    readonly invoked: false;
  }
  | {
    /** The language is present, but the product directory searched supplies no runner to start. */
    readonly invoked: false;
    readonly unresolvedRunner: {
      /** The product directory searched for the runner. */
      readonly productDir: string;
    };
  }
  | {
    /** The run started and yielded this terminal status. */
    readonly invoked: true;
    readonly terminalStatus: JournalRunTerminalStatus;
  };

/** The scope a journal-streaming run covers: the product directory and the test paths to run. */
export interface JournalRunRequest {
  /** Product directory the run executes against. */
  readonly productDir: string;
  /** Test file paths the run covers; empty runs the runner's full scope. */
  readonly testPaths: readonly string[];
}

/** Dependencies a language's journal-streaming run is driven with through the descriptor: the evidence sink it streams into. */
export interface JournalStreamRunDependencies {
  /** The evidence-append port the run streams per-module scope and per-failing-case findings into. */
  readonly sink: TestRunEvidenceSink;
  /** Optional test override for descriptor-owned language presence detection. */
  readonly isLanguagePresent?: (productDir: string) => boolean;
}

/** A request to run a language's tests over a set of discovered paths. */
export interface TestRunRequest {
  /** Product directory passed to the runner as its working root. */
  readonly productDir: string;
  /** Discovered test file paths to run; empty runs the runner's full scope. */
  readonly testPaths: readonly string[];
  /** Node paths excluded from the passing scope, mapped to runner exclusion flags. */
  readonly excludedNodePaths: readonly string[];
}

/** Outcome of a `runTests` call: gated out, or invoked with its terminal exit code. */
export type TestRunInvocation =
  | {
    /** Detection gated the runner out before invocation. */
    readonly invoked: false;
  }
  | {
    /** The runner ran and returned this terminal exit code. */
    readonly invoked: true;
    readonly exitCode: number;
    /** Verdicts the runner's machine-readable report states per test path; absent when no report was read. */
    readonly pathVerdicts?: readonly TestPathVerdict[];
    readonly output?: TestRunCommandOutput;
  };

/**
 * The language-neutral evidence contract: one recorded result maps its evidence reference (the
 * product-relative test path it covers) to the verdict recorded for it and, when the language's
 * adapter supplies them, the product-relative paths the result read. A consumer folds these
 * results without naming the language that produced them.
 */
export interface TestEvidenceResult {
  /** The evidence reference the result covers: the product-relative path of its test file. */
  readonly evidenceReference: string;
  /** The verdict recorded for that reference. */
  readonly verdict: TestPathVerdictValue;
  /** The product-relative paths the result read; absent when the adapter supplies none. */
  readonly readPaths?: readonly string[];
}

/** A language's test-runner participation: detection, patterns, exclusion flags, and invocation. */
export interface TestingLanguageDescriptor {
  /** Language identity (e.g. the language whose descriptor module this is). */
  readonly name: string;
  /** Test-file patterns this language's runner targets. */
  readonly testFilePatterns: readonly string[];
  /**
   * Whether this language's adapter supplies the paths a result read in its evidence results;
   * a language that does not supply them yields results without read paths.
   */
  readonly suppliesReadPaths: boolean;
  /** Product-root files whose content influences this language's runner behavior. */
  readonly productInputPaths: readonly string[];
  /** The dependency lockfile names this language reads into a read set; an Agentic pin strips each of them. */
  readonly lockfileNames: readonly string[];
  /** Product-root files derived from covered test paths whose content influences this language's runner behavior. */
  readonly coveredProductInputPaths?: (coveredTestPaths: readonly string[]) => readonly string[];
  /** Whether a file path is one of this language's test files. */
  matchesTestFile(filePath: string): boolean;
  /** Optional shard stratum key for deterministic round-robin sharding (defaults to `"default"`). */
  shardStratum?(filePath: string): string;
  /** Maps an excluded node path to the runner's exclusion flag. */
  excludeFlag(nodePath: string): string;
  /** Whether the language is present in the product directory. */
  detect(productDir: string, deps?: Pick<TestRunnerDependencies, "isLanguagePresent">): boolean;
  /** Invokes the runner, gated on detection, through the injected command runner. */
  runTests(request: TestRunRequest, deps: TestRunnerDependencies): Promise<TestRunInvocation>;
  /** Resolves source files to related test file paths without running those tests. */
  relatedTestPaths?(
    request: RelatedTestRequest,
    deps: RelatedTestDependencies,
  ): Promise<RelatedTestResolution>;
  /**
   * Drives a journal-streaming run over the request's scope, gated on detection: when the
   * language is absent the run is gated out with no runner invoked, otherwise it streams
   * per-module scope and per-failing-case findings into the injected sink and yields the run's
   * terminal status. A language-neutral consumer reaches this through the testing registry
   * without naming the runner.
   */
  runTestsStreaming?(
    request: JournalRunRequest,
    deps: JournalStreamRunDependencies,
  ): Promise<JournalRunInvocation>;
}

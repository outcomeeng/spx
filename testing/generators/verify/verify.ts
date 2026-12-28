import * as fc from "fast-check";
import { posix, win32 } from "node:path";

import { VERIFIER_OPERAND_SEPARATOR } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  VERIFICATION_CONTEXT_FILE_SUBJECT_PATH,
  VERIFICATION_CONTEXT_SUBJECT_KIND,
  type VerificationContextSubject,
} from "@/domains/verification-context/context";
import { REVIEW_TERMINAL_STATE } from "@/domains/verify/review-payload";
import {
  AUDIT_CLASS,
  AUDIT_COVERAGE_REQUIREMENT,
  AUDIT_COVERAGE_STATUS,
  AUDIT_KIND,
  type AuditProducerIdentity,
  type AuditProducerProvenance,
  type AuditScopeUnit,
  type FindingDispositionEvidence,
  ISSUES_ENTRY_FIELD,
  type IssuesEntryReference,
  PROBE_PAYLOAD_FIELD,
  PROBE_UNIT_KIND,
  REVIEW_TERMINAL_STATUSES,
  TEST_PAYLOAD_FIELD,
  VERIFY_CHANGE_KIND,
  VERIFY_EXPECTATIONS_FIELD,
  VERIFY_EXPECTATIONS_SCHEMA_VERSION,
  VERIFY_FINDING_DISPOSITION,
  VERIFY_SCOPE_PAYLOAD_FIELD,
  VERIFY_SCOPE_SEPARATOR,
  VERIFY_SCOPE_TYPE,
  VERIFY_VERIFICATION_TYPE,
  VERIFY_VERIFIER_KIND,
  type VerifyFindingDisposition,
  type VerifyScopeType,
  type VerifyVerificationType,
} from "@/domains/verify/verify";
import { VERIFICATION_RUN_CLI_SURFACE } from "@/interfaces/cli/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import { GIT_MODIFY_STATUS_EXAMPLE, GIT_NULL_RECORD_SEPARATOR } from "@/lib/git/name-status";
import { GIT_ROOT_COMMAND } from "@/lib/git/root";
import { SPEC_TREE_GRAMMAR } from "@/lib/spec-tree";
import { arbitrarySourceFilePath, arbitraryTestFilePath } from "@testing/generators/literal/literal";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import {
  arbitraryChangeIdentity,
  arbitraryNonCanonicalChangeIdentity,
} from "@testing/generators/verify/change-identity";
import { asJsonPayload } from "@testing/generators/verify/nested-payload";
import { PROBE_TEST_GENERATOR } from "@testing/generators/verify/probe";
import { REVIEW_FINDING_COURSE, REVIEW_TEST_GENERATOR } from "@testing/generators/verify/review";

const VERIFY_VERIFICATION_TYPES: readonly string[] = Object.values(VERIFY_VERIFICATION_TYPE);
const VERIFY_SCOPE_TYPES = Object.values(VERIFY_SCOPE_TYPE);
const SUPPORTED_SCOPE_TYPES: ReadonlySet<string> = new Set(VERIFY_SCOPE_TYPES);
const AUDIT_COVERAGE_REQUIREMENTS = Object.values(AUDIT_COVERAGE_REQUIREMENT);
const AUDIT_COVERAGE_STATUSES = Object.values(AUDIT_COVERAGE_STATUS);
const AUDIT_UNCOVERED_COVERAGE_STATUSES = AUDIT_COVERAGE_STATUSES.filter((status) =>
  status !== AUDIT_COVERAGE_STATUS.AUDITED && status !== AUDIT_COVERAGE_STATUS.NOT_APPLICABLE
);
const TERMINAL_STATUSES: readonly string[] = Object.values(JOURNAL_RUN_STATE_STATUS);

/** An `ISSUES.md` entry reference: the issues note's path under a node plus the entry's heading. */
export function arbitraryIssuesEntryReference(): fc.Arbitrary<IssuesEntryReference> {
  return fc.record({
    [ISSUES_ENTRY_FIELD.PATH]: STATE_STORE_TEST_GENERATOR.scopeToken()
      .map((node) => posix.join(node, SPEC_TREE_GRAMMAR.COORDINATION_NOTE.ISSUES)),
    [ISSUES_ENTRY_FIELD.HEADING]: STATE_STORE_TEST_GENERATOR.scopeToken(),
  });
}

/** Base-ref evidence: a location observable at the scope's base ref. */
export function arbitraryBaseRefEvidence(): fc.Arbitrary<string> {
  return arbitrarySourceFilePath();
}

/**
 * The evidence a disposition class demands, by the declared relationship: a `filed` finding names
 * its entry and base-ref evidence, a `stale` finding names its entry, and a defect finding names
 * neither.
 */
export function findingDispositionEvidenceFor(
  disposition: VerifyFindingDisposition,
  issuesEntry: IssuesEntryReference,
  baseRefEvidence: string,
): FindingDispositionEvidence {
  if (disposition === VERIFY_FINDING_DISPOSITION.FILED) return { issuesEntry, baseRefEvidence };
  if (disposition === VERIFY_FINDING_DISPOSITION.STALE) return { issuesEntry };
  return {};
}

function arbitraryAuditProducerIdentity(): fc.Arbitrary<AuditProducerIdentity> {
  return fc.record({
    producerKind: STATE_STORE_TEST_GENERATOR.scopeToken(),
    agentName: STATE_STORE_TEST_GENERATOR.scopeToken(),
    agentOwningPluginName: STATE_STORE_TEST_GENERATOR.scopeToken(),
    skillName: STATE_STORE_TEST_GENERATOR.scopeToken(),
    skillOwningPluginName: STATE_STORE_TEST_GENERATOR.scopeToken(),
    invocationRole: STATE_STORE_TEST_GENERATOR.scopeToken(),
  });
}

function arbitraryAuditProducerProvenance(): fc.Arbitrary<AuditProducerProvenance> {
  return fc.oneof(
    fc.record({
      agentOwningPluginVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
      skillOwningPluginVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
    }),
    fc.record({
      agentOwningPluginVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
      skillOwningPluginVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
      toolVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
    }),
  );
}

interface AuditClassKind {
  readonly auditClass: AuditScopeUnit["auditClass"];
  readonly auditKind: AuditScopeUnit["auditKind"];
}

function arbitraryExecutedAuditClassKind(): fc.Arbitrary<AuditClassKind> {
  return fc.oneof(
    fc.record({
      auditClass: fc.constant(AUDIT_CLASS.INSTRUCTIONS),
      auditKind: fc.constantFrom(
        AUDIT_KIND.SKILL,
        AUDIT_KIND.SUBAGENT,
        AUDIT_KIND.PROMPT,
        AUDIT_KIND.GUIDE_TEMPLATE,
      ),
    }),
    fc.record({
      auditClass: fc.constant(AUDIT_CLASS.SPEC),
      auditKind: fc.constantFrom(AUDIT_KIND.SPEC, AUDIT_KIND.ADR, AUDIT_KIND.PDR),
    }),
    fc.record({
      auditClass: fc.constant(AUDIT_CLASS.IMPLEMENTATION),
      auditKind: fc.constantFrom(
        AUDIT_KIND.CODE,
        AUDIT_KIND.TESTS,
        AUDIT_KIND.ARCHITECTURE,
        AUDIT_KIND.EVAL_EVIDENCE,
      ),
    }),
  );
}

function arbitraryCoverageGapAuditClassKind(): fc.Arbitrary<AuditClassKind> {
  return fc.record({
    auditClass: fc.constantFrom(...Object.values(AUDIT_CLASS)),
    auditKind: fc.constant(AUDIT_KIND.COVERAGE_GAP),
  });
}

function arbitraryAuditScopeUnit(): fc.Arbitrary<AuditScopeUnit> {
  return arbitraryExecutedAuditClassKind().chain((kind) =>
    STATE_STORE_TEST_GENERATOR.scopeToken().chain((unitId) =>
      fc.record({
        unitId: fc.constant(unitId),
        parentUnitId: STATE_STORE_TEST_GENERATOR.scopeToken().filter((parentUnitId) => parentUnitId !== unitId),
        subject: arbitrarySourceFilePath(),
        coverageRequirement: fc.constantFrom(...AUDIT_COVERAGE_REQUIREMENTS),
        coverageStatus: fc.constantFrom(...AUDIT_COVERAGE_STATUSES),
        priorContext: fc.record({
          changedFilePartition: STATE_STORE_TEST_GENERATOR.scopeToken(),
          concernPartition: STATE_STORE_TEST_GENERATOR.scopeToken(),
          languagePartition: STATE_STORE_TEST_GENERATOR.scopeToken(),
        }),
        expectedProducer: arbitraryAuditProducerIdentity(),
        recordedByRunDriver: arbitraryAuditProducerIdentity(),
        producerProvenance: arbitraryAuditProducerProvenance(),
      })
    )
      .map((unit) => ({
        ...unit,
        auditClass: kind.auditClass,
        auditKind: kind.auditKind,
      }))
  );
}

function arbitraryCoverageGapAuditScopeUnit(): fc.Arbitrary<AuditScopeUnit> {
  return arbitraryCoverageGapAuditClassKind().chain((kind) =>
    arbitraryAuditScopeUnit().chain(({ parentUnitId: _parentUnitId, producerProvenance: _provenance, ...unit }) =>
      fc.constantFrom(...AUDIT_UNCOVERED_COVERAGE_STATUSES).map((coverageStatus) => ({
        ...unit,
        auditClass: kind.auditClass,
        auditKind: kind.auditKind,
        coverageStatus,
        priorContext: {
          changedFilePartition: unit.priorContext.changedFilePartition,
          concernPartition: unit.priorContext.concernPartition,
        },
      }))
    )
  );
}

function arbitraryAuditScopeUnitWithoutOptionalFields(): fc.Arbitrary<AuditScopeUnit> {
  return fc.oneof(
    arbitraryAuditScopeUnit().map(({ parentUnitId: _parentUnitId, ...unit }) => unit),
    arbitraryAuditScopeUnit().map(({ producerProvenance: _producerProvenance, ...unit }) => unit),
    arbitraryAuditScopeUnit().map((unit) => ({
      ...unit,
      priorContext: {
        changedFilePartition: unit.priorContext.changedFilePartition,
        concernPartition: unit.priorContext.concernPartition,
      },
    })),
    arbitraryCoverageGapAuditScopeUnit(),
  );
}

/** The prefix a command-line parser reads as an option when it opens a separate argv element. */
const ARGV_OPTION_PREFIX = "-";

/**
 * A scope token that never opens with the option prefix, for every generated value a caller passes
 * as its own argv element, where a leading option prefix is an argument-parsing case and not a member
 * of the value's domain.
 */
export function arbitraryArgvSafeToken(): fc.Arbitrary<string> {
  return STATE_STORE_TEST_GENERATOR.scopeToken().filter((value) => !value.startsWith(ARGV_OPTION_PREFIX));
}

/**
 * An option by which a caller might try to select the drive mode of a run it starts. The caller
 * command surface declares no drive-mode option, so `start` must reject each as an unknown option.
 */
export function arbitraryDriveModeOverrideOption(): fc.Arbitrary<string> {
  return fc.constantFrom("--drive-mode", "--driveMode", "--drive");
}

/** Code-unit order, independent of the host's locale collation. */
function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function idempotencyKeyPair(
  key: fc.Arbitrary<string>,
): fc.Arbitrary<{ readonly first: string; readonly second: string }> {
  return fc
    .tuple(key, key)
    .filter(([first, second]) => first !== second)
    .map(([first, second]) => ({ first, second }));
}

const SAMPLE_SEED = 0x5645524659;
const CHANGED_PATH_MIN = 1;
const CHANGED_PATH_MAX = 5;
const BLANK_CHARACTERS = [" ", "\t", "\n", "\r"] as const;
const BLANK_ARGUMENT_MAX = 4;

export interface FileScopeIdentityScenario {
  readonly input: string;
  readonly normalized: string;
}

export interface FileScopeCanonicalizationScenario {
  readonly canonicalScope: string;
  readonly equivalentScope: string;
  readonly mismatchedScope: string;
}

export type VerifyScopeMappingCase =
  | {
    readonly scopeType: typeof VERIFY_SCOPE_TYPE.CHANGESET;
    readonly scope: string;
    readonly range: { readonly base: string; readonly head: string };
    readonly changedPaths: readonly string[];
    readonly expectedResolvedScope: readonly string[];
    readonly expectedSubject: VerificationContextSubject;
  }
  | {
    readonly scopeType: typeof VERIFY_SCOPE_TYPE.FILE;
    readonly scope: string;
    readonly path: string;
    readonly expectedResolvedScope: readonly string[];
    readonly expectedSubject: VerificationContextSubject;
  };

export interface VerifyNonNounLocalEvidenceCase {
  readonly rejectedCommandName: (typeof VERIFICATION_RUN_CLI_SURFACE.forbiddenRunCommandNames)[number];
}

export function arbitrarySafeFileScopeIdentity(): fc.Arbitrary<string> {
  return arbitrarySourceFilePath();
}

function fileScopeIdentityScenario(segments: fc.Arbitrary<string>): fc.Arbitrary<FileScopeIdentityScenario> {
  return fc.oneof(
    arbitrarySourceFilePath().map((path) => ({ input: path, normalized: path })),
    fc.tuple(segments, arbitrarySourceFilePath()).map(([segment, path]) => ({
      input: `${segment}/${path}`,
      normalized: `${segment}/${path}`,
    })),
    arbitrarySourceFilePath().map((path) => ({
      input: path.replaceAll(
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL,
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.WINDOWS,
      ),
      normalized: path,
    })),
  );
}

/** File-scope identities for a caller that hands the identity straight to the normalizer, with no argv parsing. */
export function arbitraryFileScopeIdentityScenario(): fc.Arbitrary<FileScopeIdentityScenario> {
  return fileScopeIdentityScenario(STATE_STORE_TEST_GENERATOR.scopeToken());
}

/** File-scope identities for a caller that passes the identity as its own argv element. */
export function arbitraryArgvSafeFileScopeIdentityScenario(): fc.Arbitrary<FileScopeIdentityScenario> {
  return fileScopeIdentityScenario(arbitraryArgvSafeToken());
}

export function arbitraryFileScopeCanonicalizationScenario(): fc.Arbitrary<FileScopeCanonicalizationScenario> {
  return arbitrarySafeFileScopeIdentity().map((path) => {
    const canonicalScope = [path, path].join(VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL);
    return {
      canonicalScope,
      equivalentScope: canonicalScope.replaceAll(
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL,
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.WINDOWS,
      ),
      mismatchedScope: [canonicalScope, path].join(
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL,
      ),
    };
  });
}

/**
 * One mapping case per scope type, keyed by the source-owned scope-type registry: a scope type the
 * registry gains without an entry here fails the type check, and `verifyScopeMappingCases`
 * enumerates the registry rather than naming its members.
 */
const SCOPE_MAPPING_CASE_BY_SCOPE_TYPE: Readonly<
  Record<VerifyScopeType, (fileIdentity: fc.Arbitrary<FileScopeIdentityScenario>) => VerifyScopeMappingCase>
> = {
  [VERIFY_SCOPE_TYPE.CHANGESET]: () => {
    const changeset = sampleVerifyTestValue(VERIFY_TEST_GENERATOR.changesetScopeScenario());
    return {
      scopeType: VERIFY_SCOPE_TYPE.CHANGESET,
      scope: `${changeset.range.base}${VERIFY_SCOPE_SEPARATOR}${changeset.range.head}`,
      range: changeset.range,
      changedPaths: changeset.changedPaths,
      expectedResolvedScope: changeset.resolvedPaths,
      expectedSubject: {
        kind: VERIFICATION_CONTEXT_SUBJECT_KIND.CHANGESET,
        base: changeset.range.base,
        head: changeset.range.head,
      },
    };
  },
  [VERIFY_SCOPE_TYPE.FILE]: (fileIdentity) => {
    const file = sampleVerifyTestValue(fileIdentity);
    return {
      scopeType: VERIFY_SCOPE_TYPE.FILE,
      scope: file.input,
      path: file.input,
      expectedResolvedScope: [file.normalized],
      expectedSubject: {
        kind: VERIFICATION_CONTEXT_SUBJECT_KIND.FILE,
        path: file.normalized,
      },
    };
  },
};

/**
 * The mapping case of every supported scope type. `fileIdentity` draws the file-scope identity; a
 * caller that hands the identity to a command parser as its own argv element passes
 * `arbitraryArgvSafeFileScopeIdentityScenario()`, and a direct caller takes the unrestricted default.
 */
export function verifyScopeMappingCases(
  fileIdentity: fc.Arbitrary<FileScopeIdentityScenario> = arbitraryFileScopeIdentityScenario(),
): readonly VerifyScopeMappingCase[] {
  return VERIFY_SCOPE_TYPES.map((scopeType) => SCOPE_MAPPING_CASE_BY_SCOPE_TYPE[scopeType](fileIdentity));
}

export function verifyNonNounLocalEvidenceCases(): readonly VerifyNonNounLocalEvidenceCase[] {
  return VERIFICATION_RUN_CLI_SURFACE.forbiddenRunCommandNames.map((rejectedCommandName) => ({
    rejectedCommandName,
  }));
}

export function arbitraryUnsafeFileScopeIdentity(): fc.Arbitrary<string> {
  return fc.oneof(
    arbitraryBlankArgument(),
    fc.constant(VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.CURRENT_DIRECTORY),
    arbitrarySourceFilePath().map((path) => posix.resolve(posix.sep, path)),
    fc.tuple(fc.constantFrom("C", "D"), arbitrarySourceFilePath()).map(([drive, path]) =>
      win32.join(`${drive}:\\`, path)
    ),
    arbitrarySourceFilePath().map(
      (path) => `${VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.PARENT_DIRECTORY.PREFIX}${path}`,
    ),
    fc.tuple(STATE_STORE_TEST_GENERATOR.scopeToken(), arbitrarySourceFilePath()).map(([segment, path]) =>
      [
        segment,
        VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.PARENT_DIRECTORY.SEGMENT,
        path,
      ].join(VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL)
    ),
  );
}

/**
 * The blank-argument domain: whitespace-only and empty strings a caller supplies when no real
 * `--input` source or `--run` token was given. The verify command trims and rejects these, so
 * the boundary tests explore the blank domain rather than asserting one hand-picked empty value.
 */
function arbitraryBlankArgument(): fc.Arbitrary<string> {
  return fc
    .array(fc.constantFrom(...BLANK_CHARACTERS), { minLength: 0, maxLength: BLANK_ARGUMENT_MAX })
    .map((characters) => characters.join(""));
}

/**
 * Build the `git diff --name-status -z <base>..<head>` stdout a changeset diff produces
 * for a set of modified paths, so a test can inject a realistic git response through the
 * git dependency and assert the changed-file scope the command derives from it. The status
 * marker and record separator are the source-owned git protocol constants of
 * `@/lib/git/name-status`; the paths are the generated domain the test explores.
 */
export function formatNameStatusZ(paths: readonly string[]): string {
  return paths.flatMap((path) => [GIT_MODIFY_STATUS_EXAMPLE, path]).join(GIT_NULL_RECORD_SEPARATOR);
}

/** One base-side path and the two head-side paths a rename and a copy of it produce. */
export interface VerifyNameStatusPaths {
  readonly sourcePath: string;
  readonly renamedPath: string;
  readonly copiedPath: string;
}

/** The four paths of a changeset that adds one, renames one to another, and deletes one. */
export interface VerifyMixedChangesetPaths {
  readonly added: string;
  readonly renamedFrom: string;
  readonly renamedTo: string;
  readonly deleted: string;
}

/** A name-status record of a rename or a copy: its status, then its base-side and head-side paths. */
export interface VerifyNameStatusTwoPathRecord {
  readonly status: string;
  readonly sourcePath: string;
  readonly targetPath: string;
}

/**
 * The null-delimited `--name-status` output of two-path records, as `git diff -z` with rename and copy
 * detection prints it. The rename and copy statuses come from `@/lib/git/name-status`; the paths are
 * the generated domain the test explores.
 */
export function formatTwoPathNameStatusZ(records: readonly VerifyNameStatusTwoPathRecord[]): string {
  return records
    .flatMap((record) => [record.status, record.sourcePath, record.targetPath])
    .map((field) => `${field}${GIT_NULL_RECORD_SEPARATOR}`)
    .join("");
}

/**
 * The verification types whose evidence a changeset-scoped run records: every type but `probe`, whose
 * protocol-root rule admits a first scope unit only in a file-scoped run on a `probe.md`.
 */
export type ChangesetEvidenceType = Exclude<VerifyVerificationType, typeof VERIFY_VERIFICATION_TYPE.PROBE>;

export const VERIFY_CHANGESET_EVIDENCE_TYPES: readonly ChangesetEvidenceType[] = Object.values(
  VERIFY_VERIFICATION_TYPE,
).filter((verificationType): verificationType is ChangesetEvidenceType =>
  verificationType !== VERIFY_VERIFICATION_TYPE.PROBE
);

/**
 * A valid scope unit of each verification type that a run may record as its first unit, given the
 * run's scope identity: a parentless, required audit unit whose subject is the run's scope identity
 * (the anchoring a file-scoped audit run demands of its root), a review unit, and a test module.
 */
const RUN_FIRST_SCOPE_UNIT: {
  readonly [Type in VerifyVerificationType]: (scopeIdentity: string) => fc.Arbitrary<object>;
} = {
  [VERIFY_VERIFICATION_TYPE.AUDIT]: (scopeIdentity) =>
    arbitraryAuditScopeUnit().map(({ parentUnitId: _parentUnitId, ...unit }) => ({
      ...unit,
      subject: scopeIdentity,
      coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
    })),
  [VERIFY_VERIFICATION_TYPE.REVIEW]: () => REVIEW_TEST_GENERATOR.scopeUnit(),
  [VERIFY_VERIFICATION_TYPE.TEST]: () => fc.record({ [TEST_PAYLOAD_FIELD.MODULE_ID]: arbitraryTestFilePath() }),
  [VERIFY_VERIFICATION_TYPE.PROBE]: (scopeIdentity) =>
    fc.constant({
      [PROBE_PAYLOAD_FIELD.UNIT_KIND]: PROBE_UNIT_KIND.PROTOCOL,
      [PROBE_PAYLOAD_FIELD.SUBJECT]: scopeIdentity,
    }),
};

/**
 * A spelling of a product-relative path that names the same file: the path itself with one
 * current-directory segment inserted before one of its segments, so `src/a.ts` may be spelled
 * `./src/a.ts` or `src/./a.ts`. A current-directory segment names the directory that holds it, so
 * every spelling denotes the drawn path.
 */
function arbitraryEquivalentPathSpelling(path: string): fc.Arbitrary<string> {
  const separator = VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.SEPARATOR.CANONICAL;
  const segments = path.split(separator);
  return fc.integer({ min: 0, max: segments.length - 1 }).map((index) =>
    [
      ...segments.slice(0, index),
      VERIFICATION_CONTEXT_FILE_SUBJECT_PATH.CURRENT_DIRECTORY,
      ...segments.slice(index),
    ].join(separator)
  );
}

/** The scope payloads and construction facts of one judged-paths case over a run's head commit. */
export interface JudgedPathsCase {
  /** A first scope unit whose judged paths name only the held file, spelled `heldSpelling`. */
  readonly heldPayload: JsonValue;
  /** A first scope unit whose judged paths name the held file and the absent file, in drawn order. */
  readonly absentPayload: JsonValue;
  /** The spelling the payloads use for the file the head commit holds. */
  readonly heldSpelling: string;
  /** A product-relative file distinct from the held file, which the head commit does not hold. */
  readonly absentPath: string;
  /** The entry index of the held file in `heldPayload`'s judged paths. */
  readonly heldOnlyIndex: number;
  /** The entry index of the held file in `absentPayload`'s judged paths. */
  readonly heldIndex: number;
  /** The entry index of the absent file in `absentPayload`'s judged paths. */
  readonly absentIndex: number;
}

/** A scope unit as a JSON payload carrying `judgedPaths` as its type-neutral judged-paths field. */
function scopeUnitWithJudgedPaths(unit: object, judgedPaths: readonly string[]): JsonValue {
  return JSON.parse(JSON.stringify({ ...unit, [VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_PATHS]: judgedPaths })) as JsonValue;
}

/**
 * A valid first scope unit of a run of `verificationType` whose scope identity is `scopeIdentity`,
 * carrying `judgedPaths` — files the run's head commit holds — as its judged-paths field.
 */
function arbitraryJudgedScopeUnit(
  verificationType: VerifyVerificationType,
  scopeIdentity: string,
  judgedPaths: readonly string[],
): fc.Arbitrary<JsonValue> {
  return RUN_FIRST_SCOPE_UNIT[verificationType](scopeIdentity).map((unit) =>
    scopeUnitWithJudgedPaths(unit, judgedPaths)
  );
}

/**
 * One judged-paths case for a run of `verificationType` whose scope identity is `scopeIdentity` and
 * whose head commit holds exactly the product-relative file `heldPath` among the paths drawn here.
 * Each payload is a valid first scope unit of the type carrying the type-neutral judged-paths field.
 */
function arbitraryJudgedPathsCase(
  verificationType: VerifyVerificationType,
  scopeIdentity: string,
  heldPath: string,
): fc.Arbitrary<JudgedPathsCase> {
  return fc
    .record({
      unit: RUN_FIRST_SCOPE_UNIT[verificationType](scopeIdentity),
      heldSpelling: arbitraryEquivalentPathSpelling(heldPath),
      absentPath: arbitrarySourceFilePath().filter((path) => path !== heldPath),
      absentFirst: fc.boolean(),
    })
    .map(({ unit, heldSpelling, absentPath, absentFirst }) => {
      const heldOnly = [heldSpelling];
      const judgedPaths = absentFirst ? [absentPath, heldSpelling] : [heldSpelling, absentPath];
      return {
        heldPayload: scopeUnitWithJudgedPaths(unit, heldOnly),
        absentPayload: scopeUnitWithJudgedPaths(unit, judgedPaths),
        heldSpelling,
        absentPath,
        heldOnlyIndex: heldOnly.indexOf(heldSpelling),
        heldIndex: judgedPaths.indexOf(heldSpelling),
        absentIndex: judgedPaths.indexOf(absentPath),
      };
    });
}

/**
 * One judged-deletions case for a run of `verificationType` whose scope identity is `scopeIdentity`
 * and whose change inventory lists exactly the product-relative file `deletedPath` as deleted
 * among the paths drawn here. Each payload is a valid first scope unit of the type carrying the
 * type-neutral judged-deletions field.
 */
export interface JudgedDeletionsCase {
  /** A payload whose judged deletions name only the deleted file. */
  readonly listedPayload: JsonValue;
  /** A payload whose judged deletions name the deleted file and a path the inventory does not list. */
  readonly unlistedPayload: JsonValue;
  /** The deleted file's spelling in `listedPayload`. */
  readonly deletedSpelling: string;
  /** The path in `unlistedPayload` that the inventory does not list. */
  readonly unlistedPath: string;
  /** The entry index of the deleted file in `listedPayload`'s judged deletions. */
  readonly listedIndex: number;
  /** The entry index of the deleted file in `unlistedPayload`'s judged deletions. */
  readonly deletedIndex: number;
  /** The entry index of the unlisted path in `unlistedPayload`'s judged deletions. */
  readonly unlistedIndex: number;
}

/** A scope unit as a JSON payload carrying `judgedDeletions` as its type-neutral judged-deletions field. */
function scopeUnitWithJudgedDeletions(unit: object, judgedDeletions: readonly string[]): JsonValue {
  return JSON.parse(
    JSON.stringify({ ...unit, [VERIFY_SCOPE_PAYLOAD_FIELD.JUDGED_DELETIONS]: judgedDeletions }),
  ) as JsonValue;
}

/**
 * A valid first scope unit of a run of `verificationType` whose scope identity is `scopeIdentity`,
 * carrying `judgedDeletions` as its judged-deletions field.
 */
function arbitraryJudgedDeletionsScopeUnit(
  verificationType: VerifyVerificationType,
  scopeIdentity: string,
  judgedDeletions: readonly string[],
): fc.Arbitrary<JsonValue> {
  return RUN_FIRST_SCOPE_UNIT[verificationType](scopeIdentity).map((unit) =>
    scopeUnitWithJudgedDeletions(unit, judgedDeletions)
  );
}

function arbitraryJudgedDeletionsCase(
  verificationType: VerifyVerificationType,
  scopeIdentity: string,
  deletedPath: string,
): fc.Arbitrary<JudgedDeletionsCase> {
  return fc
    .record({
      unit: RUN_FIRST_SCOPE_UNIT[verificationType](scopeIdentity),
      deletedSpelling: arbitraryEquivalentPathSpelling(deletedPath),
      unlistedPath: arbitrarySourceFilePath().filter((path) => path !== deletedPath),
      unlistedFirst: fc.boolean(),
    })
    .map(({ unit, deletedSpelling, unlistedPath, unlistedFirst }) => {
      const listed = [deletedSpelling];
      const judgedDeletions = unlistedFirst ? [unlistedPath, deletedSpelling] : [deletedSpelling, unlistedPath];
      return {
        listedPayload: scopeUnitWithJudgedDeletions(unit, listed),
        unlistedPayload: scopeUnitWithJudgedDeletions(unit, judgedDeletions),
        deletedSpelling,
        unlistedPath,
        listedIndex: listed.indexOf(deletedSpelling),
        deletedIndex: judgedDeletions.indexOf(deletedSpelling),
        unlistedIndex: judgedDeletions.indexOf(unlistedPath),
      };
    });
}

/**
 * The git change operations a changeset can contain, one per way a path's state differs between a
 * changeset's base and head: a path appears, a path's content changes, a path's file type changes, a
 * path disappears, a path moves, a path is duplicated while its source stays.
 */
export const VERIFY_CHANGE_OPERATION = {
  ADD: "add",
  MODIFY: "modify",
  TYPE_CHANGE: "type-change",
  DELETE: "delete",
  RENAME: "rename",
  COPY: "copy",
} as const;

export type VerifyChangeOperation = (typeof VERIFY_CHANGE_OPERATION)[keyof typeof VERIFY_CHANGE_OPERATION];

/** The two distinct product-relative paths a change operation acts on: the path it starts from and the path a move or copy produces. */
export interface VerifyChangeOperationPaths {
  readonly headBranch: string;
  readonly sourcePath: string;
  readonly targetPath: string;
}

/** The evidence a run records and what its `finish` supplies, so the run seals with `terminalStatus`. */
export interface TerminalCase {
  /** The scope evidence the run records first; absent where the type seals a run that holds none. */
  readonly payload?: JsonValue;
  /** The finding the run records after `payload`, where the terminal status rests on one. */
  readonly finding?: JsonValue;
  readonly terminalStatus: string;
  readonly terminalMetadata?: JsonValue;
}

/** A terminal case whose scope evidence names judged paths. */
export interface JudgedEvidenceTerminalCase extends TerminalCase {
  readonly payload: JsonValue;
}

/**
 * The least a review started with `change`, or without one, holds and supplies to finish: a judgment
 * that found no fault, and the metadata of a review nobody looked at a second time.
 */
export function arbitraryFaultlessReviewCase(change?: string): fc.Arbitrary<JudgedEvidenceTerminalCase> {
  return fc
    .record({
      judgment: REVIEW_TEST_GENERATOR.judgment([], change),
      metadata: REVIEW_TEST_GENERATOR.terminalMetadata({ state: REVIEW_TERMINAL_STATE.APPROVED }),
    })
    .map(({ judgment, metadata }) => ({
      payload: asJsonPayload(judgment),
      terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED,
      terminalMetadata: asJsonPayload(metadata),
    }));
}

/**
 * A review started with `change`, or without one, whose judgment holds one finding, recorded as one that
 * blocks, with the metadata to finish it `rejected`.
 */
export function arbitraryBlockedReviewCase(change?: string): fc.Arbitrary<JudgedEvidenceTerminalCase> {
  return REVIEW_TEST_GENERATOR.findingCase(REVIEW_FINDING_COURSE.BLOCKS).chain(({ judged, finding }) =>
    fc
      .record({
        judgment: REVIEW_TEST_GENERATOR.judgment([judged], change),
        metadata: REVIEW_TEST_GENERATOR.terminalMetadata({
          state: REVIEW_TERMINAL_STATE.CHANGES_REQUESTED,
          findings: [finding],
        }),
      })
      .map(({ judgment, metadata }) => ({
        payload: asJsonPayload(judgment),
        finding: asJsonPayload(finding),
        terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
        terminalMetadata: asJsonPayload(metadata),
      }))
  );
}

/**
 * Scope evidence of a run of `verificationType` naming `judgedPaths`, with a terminal status that type
 * accepts for the run it opens: `rejected` for an audit run whose only unit is an uncovered required
 * coverage gap, and for a review run whose judgment holds a finding that blocks, and `failed` for a
 * test run, whose runner vocabulary has no agentic disposition.
 */
function arbitraryJudgedEvidenceTerminalCase(
  verificationType: VerifyVerificationType,
  scopeIdentity: string,
  judgedPaths: readonly string[],
): fc.Arbitrary<JudgedEvidenceTerminalCase> {
  const failedCase = (type: VerifyVerificationType): fc.Arbitrary<JudgedEvidenceTerminalCase> =>
    RUN_FIRST_SCOPE_UNIT[type](scopeIdentity).map((unit) => ({
      payload: asJsonPayload(unit),
      terminalStatus: JOURNAL_RUN_STATE_STATUS.FAILED,
    }));
  const cases: Readonly<Record<VerifyVerificationType, fc.Arbitrary<JudgedEvidenceTerminalCase>>> = {
    [VERIFY_VERIFICATION_TYPE.AUDIT]: arbitraryCoverageGapAuditScopeUnit().map(
      ({ parentUnitId: _parentUnitId, ...rest }) => ({
        payload: asJsonPayload({
          ...rest,
          subject: scopeIdentity,
          coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
        }),
        terminalStatus: JOURNAL_RUN_STATE_STATUS.REJECTED,
      }),
    ),
    [VERIFY_VERIFICATION_TYPE.REVIEW]: arbitraryBlockedReviewCase(),
    [VERIFY_VERIFICATION_TYPE.TEST]: failedCase(VERIFY_VERIFICATION_TYPE.TEST),
    [VERIFY_VERIFICATION_TYPE.PROBE]: failedCase(VERIFY_VERIFICATION_TYPE.PROBE),
  };
  return cases[verificationType].map((drawn) => ({
    ...drawn,
    payload: scopeUnitWithJudgedPaths(drawn.payload as object, judgedPaths),
  }));
}

/** A field of the expectations document. */
export type VerifyExpectationsField = (typeof VERIFY_EXPECTATIONS_FIELD)[keyof typeof VERIFY_EXPECTATIONS_FIELD];

/** The head branch and the three distinct product-relative paths a finish-reconciliation repository holds. */
export interface VerifyFinishRepositoryPaths {
  readonly headBranch: string;
  readonly sourcePath: string;
  readonly unchangedPath: string;
  readonly advancedPath: string;
}

/** The ways a declared additional path fails to be a product-relative path: it is absolute, or it climbs out of the product. */
const NON_PRODUCT_RELATIVE_PATH_PREFIXES = ["/", "../"] as const;

/**
 * The distinct ways a recorded change-inventory entry is malformed: an entry that is not a record
 * (one case per JSON value kind that is not an object), a record whose path is not a string, a
 * record whose change kind is not a string, and a record whose change kind is a string no declared
 * change kind names.
 */
export const VERIFY_INVENTORY_ENTRY_MALFORMATION = {
  NULL: "null",
  NUMBER: "number",
  STRING: "string",
  BOOLEAN: "boolean",
  ARRAY: "array",
  NON_STRING_PATH: "non-string-path",
  NON_STRING_KIND: "non-string-kind",
  UNKNOWN_KIND: "unknown-kind",
} as const;

export type VerifyInventoryEntryMalformation =
  (typeof VERIFY_INVENTORY_ENTRY_MALFORMATION)[keyof typeof VERIFY_INVENTORY_ENTRY_MALFORMATION];

const UNKNOWN_CHANGE_KIND_CHARACTERS = "abcdefghijklmnopqrstuvwxyz-";
const UNKNOWN_CHANGE_KIND_MAX_LENGTH = 12;

/** A `test` first scope unit whose read paths hold only product-relative files, and the paths it records. */
export interface TestReadPathsAcceptedCase {
  /** A valid `test` scope unit whose read paths spell each recorded file with a current-directory segment. */
  readonly payload: JsonValue;
  /** The product-relative files the payload names, in payload order, each in canonical spelling. */
  readonly recordedPaths: readonly string[];
}

/** A `test` first scope unit whose read paths violate the product-relative rule, and the field path a rejection names. */
export interface TestReadPathsRejectedCase {
  /** A `test` scope unit whose read paths are not all product-relative paths. */
  readonly payload: JsonValue;
  /** The field path segments of the failing read-path field or entry, as the producer reads them in `payload`. */
  readonly failingFieldPath: readonly string[];
  /** The field path of an entry that is product-relative and so is not named by the rejection, when one exists. */
  readonly conformingFieldPath: readonly string[] | undefined;
}

const MAX_READ_PATHS = 3;

function testScopeUnitWithReadPaths(moduleId: string, readPaths: JsonValue): JsonValue {
  return { [TEST_PAYLOAD_FIELD.MODULE_ID]: moduleId, [TEST_PAYLOAD_FIELD.READ_PATHS]: readPaths };
}

function arbitraryTestReadPathsAcceptedCase(): fc.Arbitrary<TestReadPathsAcceptedCase> {
  return fc
    .record({
      moduleId: arbitraryTestFilePath(),
      paths: fc.array(arbitrarySourceFilePath(), { maxLength: MAX_READ_PATHS }),
    })
    .chain(({ moduleId, paths }) =>
      fc.tuple(...paths.map((path) => arbitraryEquivalentPathSpelling(path))).map((spellings) => ({
        payload: testScopeUnitWithReadPaths(moduleId, spellings),
        recordedPaths: paths,
      }))
    );
}

/**
 * Read paths a `test` scope payload must refuse: a value that is not an array, or an array holding at
 * least one entry that is not a product-relative path — a non-string, an absolute path, or a path
 * escaping the product directory — beside a product-relative entry at a drawn position.
 */
function arbitraryTestReadPathsRejectedCase(): fc.Arbitrary<TestReadPathsRejectedCase> {
  const readPathsField = TEST_PAYLOAD_FIELD.READ_PATHS;
  const notAnArray = fc
    .tuple(arbitraryTestFilePath(), fc.oneof(arbitraryTestFilePath(), fc.integer(), fc.constant(null)))
    .map(([moduleId, value]) => ({
      payload: testScopeUnitWithReadPaths(moduleId, value),
      failingFieldPath: [readPathsField],
      conformingFieldPath: undefined,
    }));
  const badEntry = fc.oneof(arbitraryUnsafeFileScopeIdentity(), fc.integer());
  const badEntryAmongConforming = fc
    .record({
      moduleId: arbitraryTestFilePath(),
      conforming: arbitrarySourceFilePath(),
      bad: badEntry,
      badFirst: fc.boolean(),
    })
    .map(({ moduleId, conforming, bad, badFirst }) => {
      const entries = badFirst ? [bad, conforming] : [conforming, bad];
      return {
        payload: testScopeUnitWithReadPaths(moduleId, entries),
        failingFieldPath: [readPathsField, String(entries.indexOf(bad))],
        conformingFieldPath: [readPathsField, String(entries.indexOf(conforming))],
      };
    });
  return fc.oneof(notAnArray, badEntryAmongConforming);
}

export const VERIFY_TEST_GENERATOR = {
  testReadPathsAcceptedCase: arbitraryTestReadPathsAcceptedCase,
  testReadPathsRejectedCase: arbitraryTestReadPathsRejectedCase,
  verificationType: (): fc.Arbitrary<string> => fc.constantFrom(...VERIFY_VERIFICATION_TYPES),
  judgedPathsCase: (
    verificationType: VerifyVerificationType,
    scopeIdentity: string,
    heldPath: string,
  ): fc.Arbitrary<JudgedPathsCase> => arbitraryJudgedPathsCase(verificationType, scopeIdentity, heldPath),
  judgedDeletionsCase: (
    verificationType: VerifyVerificationType,
    scopeIdentity: string,
    deletedPath: string,
  ): fc.Arbitrary<JudgedDeletionsCase> => arbitraryJudgedDeletionsCase(verificationType, scopeIdentity, deletedPath),
  judgedDeletionsScopeUnit: (
    verificationType: VerifyVerificationType,
    scopeIdentity: string,
    judgedDeletions: readonly string[],
  ): fc.Arbitrary<JsonValue> => arbitraryJudgedDeletionsScopeUnit(verificationType, scopeIdentity, judgedDeletions),
  judgedEvidenceTerminalCase: (
    verificationType: VerifyVerificationType,
    scopeIdentity: string,
    judgedPaths: readonly string[],
  ): fc.Arbitrary<JudgedEvidenceTerminalCase> =>
    arbitraryJudgedEvidenceTerminalCase(verificationType, scopeIdentity, judgedPaths),
  judgedScopeUnit: (
    verificationType: VerifyVerificationType,
    scopeIdentity: string,
    judgedPaths: readonly string[],
  ): fc.Arbitrary<JsonValue> => arbitraryJudgedScopeUnit(verificationType, scopeIdentity, judgedPaths),
  /** A valid first scope unit of a run of `verificationType` whose payload names no judged file. */
  unjudgedScopeUnit: (verificationType: VerifyVerificationType, scopeIdentity: string): fc.Arbitrary<JsonValue> =>
    RUN_FIRST_SCOPE_UNIT[verificationType](scopeIdentity).map((unit) => JSON.parse(JSON.stringify(unit)) as JsonValue),
  // Draws the open complement of the supported scope types. The inherited-property branch keeps
  // prototype-chain names in the domain: a registry lookup written with `in` rather than
  // `Object.hasOwn` resolves them to inherited members, which arbitrary strings would not expose.
  unsupportedScopeType: (): fc.Arbitrary<string> =>
    fc
      .oneof(fc.constantFrom(...Object.getOwnPropertyNames(Object.prototype)), fc.string())
      .filter((value) => !SUPPORTED_SCOPE_TYPES.has(value)),
  changesetRef: (): fc.Arbitrary<string> => arbitraryArgvSafeToken(),
  changesetRange: (): fc.Arbitrary<{ readonly base: string; readonly head: string }> =>
    fc
      .tuple(VERIFY_TEST_GENERATOR.changesetRef(), VERIFY_TEST_GENERATOR.changesetRef())
      .filter(([base, head]) => base !== head)
      .map(([base, head]) => ({ base, head })),
  /**
   * The layout of a real repository whose changeset head is named by a branch rather than a commit:
   * the branch name, drawn from the changeset revision domain minus the `HEAD` name Git reserves,
   * and the product-relative file the head commit adds: a probe protocol path, so a file-scoped run of
   * every verification type, `probe` included, takes that file as its scope.
   */
  headCommitRepository: (): fc.Arbitrary<{ readonly headBranch: string; readonly filePath: string }> =>
    fc.record({
      headBranch: VERIFY_TEST_GENERATOR.changesetRef().filter((ref) => ref !== GIT_ROOT_COMMAND.HEAD),
      filePath: PROBE_TEST_GENERATOR.protocolPath(),
    }),
  /** The layout of a real repository for one change operation: the head branch and two distinct product-relative paths. */
  changeOperationPaths: (): fc.Arbitrary<VerifyChangeOperationPaths> =>
    fc.record({
      headBranch: VERIFY_TEST_GENERATOR.changesetRef().filter((ref) => ref !== GIT_ROOT_COMMAND.HEAD),
      sourcePath: arbitrarySourceFilePath(),
      targetPath: arbitrarySourceFilePath(),
    }).filter(({ sourcePath, targetPath }) => sourcePath !== targetPath),
  /** Three distinct product-relative paths: one base-side path and the two head-side paths a rename and a copy of it produce. */
  nameStatusPaths: (): fc.Arbitrary<VerifyNameStatusPaths> =>
    fc.uniqueArray(arbitrarySourceFilePath(), { minLength: 3, maxLength: 3 }).map((
      [sourcePath, renamedPath, copiedPath],
    ) => ({ sourcePath, renamedPath, copiedPath })),
  /** Four distinct product-relative paths of a changeset that adds one, renames one to another, and deletes one. */
  mixedChangesetPaths: (): fc.Arbitrary<VerifyMixedChangesetPaths> =>
    fc.uniqueArray(arbitrarySourceFilePath(), { minLength: 4, maxLength: 4 }).map((
      [added, renamedFrom, renamedTo, deleted],
    ) => ({ added, renamedFrom, renamedTo, deleted })),
  /**
   * The layout of a real repository for finish reconciliation: the head branch and three distinct
   * product-relative paths — the one the changeset changes, one both commits hold unchanged, and one
   * a later commit on the head adds.
   */
  finishRepository: (): fc.Arbitrary<VerifyFinishRepositoryPaths> =>
    fc.record({
      headBranch: VERIFY_TEST_GENERATOR.changesetRef().filter((ref) => ref !== GIT_ROOT_COMMAND.HEAD),
      paths: fc.uniqueArray(arbitrarySourceFilePath(), { minLength: 3, maxLength: 3 }),
    }).map(({ headBranch, paths }) => ({
      headBranch,
      sourcePath: paths[0] ?? "",
      unchangedPath: paths[1] ?? "",
      advancedPath: paths[2] ?? "",
    })),
  /**
   * A recorded expectations value that violates the expectations-document rule on `field` alone: an
   * unsupported schema version for the schema-version field, a non-array value for the additional
   * paths field, with every other field well formed.
   */
  malformedExpectationsOn: (field: VerifyExpectationsField): fc.Arbitrary<JsonValue> => {
    const unsupportedSchemaVersion = fc.oneof(
      fc.integer().filter((version) => version !== VERIFY_EXPECTATIONS_SCHEMA_VERSION),
      fc.string(),
    );
    const nonArrayPaths = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.dictionary(fc.string(), fc.string()));
    return field === VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION
      ? unsupportedSchemaVersion.map((version) => ({
        [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: version,
        [VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS]: [],
      }))
      : nonArrayPaths.map((paths) => ({
        [VERIFY_EXPECTATIONS_FIELD.SCHEMA_VERSION]: VERIFY_EXPECTATIONS_SCHEMA_VERSION,
        [VERIFY_EXPECTATIONS_FIELD.ADDITIONAL_PATHS]: paths,
      }));
  },
  /** A recorded expectations value that is not an object: an array, a string, a number, a boolean, or null. */
  nonObjectExpectations: (): fc.Arbitrary<JsonValue> =>
    VERIFY_TEST_GENERATOR.nonObjectJsonDocument().map((document) => JSON.parse(document) as JsonValue),
  /** A recorded change-inventory entry carrying a path and a change kind the declared change kinds do not name. */
  unknownChangeKindEntry: (): fc.Arbitrary<{ readonly path: string; readonly changeKind: string }> => {
    const declaredKinds: readonly string[] = Object.values(VERIFY_CHANGE_KIND);
    return fc.record({
      path: arbitrarySourceFilePath(),
      changeKind: fc
        .array(fc.constantFrom(...UNKNOWN_CHANGE_KIND_CHARACTERS), {
          minLength: 1,
          maxLength: UNKNOWN_CHANGE_KIND_MAX_LENGTH,
        })
        .map((characters) => characters.join(""))
        .filter((kind) => !declaredKinds.includes(kind)),
    });
  },
  /** A recorded change-inventory entry malformed in exactly the way `malformation` names; every other part of the entry is well-formed. */
  malformedChangeInventoryEntry: (malformation: VerifyInventoryEntryMalformation): fc.Arbitrary<JsonValue> => {
    const declaredKinds = fc.constantFrom(...Object.values(VERIFY_CHANGE_KIND));
    const nonString = fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }));
    switch (malformation) {
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.NULL:
        return fc.constant(null);
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.NUMBER:
        return fc.integer();
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.STRING:
        return arbitrarySourceFilePath();
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.BOOLEAN:
        return fc.boolean();
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.ARRAY:
        return fc.array(arbitrarySourceFilePath(), { minLength: 1, maxLength: 2 });
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.NON_STRING_PATH:
        return fc.record({ path: nonString, changeKind: declaredKinds });
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.NON_STRING_KIND:
        return fc.record({ path: arbitrarySourceFilePath(), changeKind: nonString });
      case VERIFY_INVENTORY_ENTRY_MALFORMATION.UNKNOWN_KIND:
        return VERIFY_TEST_GENERATOR.unknownChangeKindEntry();
    }
  },
  /** A product-relative path distinct from `heldPath`, the path the head commit holds. */
  absentProductPath: (heldPath: string): fc.Arbitrary<string> =>
    arbitrarySourceFilePath().filter((path) => path !== heldPath),
  /** A path that is not product-relative: absolute, or climbing out of the product. */
  nonProductRelativePath: (): fc.Arbitrary<string> =>
    fc.tuple(fc.constantFrom(...NON_PRODUCT_RELATIVE_PATH_PREFIXES), arbitrarySourceFilePath()).map((
      [prefix, path],
    ) => `${prefix}${path}`),
  /** A JSON document that is not an object: an array, a string, a number, a boolean, or null. */
  nonObjectJsonDocument: (): fc.Arbitrary<string> =>
    fc.oneof(fc.array(fc.string()), fc.string(), fc.integer(), fc.boolean(), fc.constant(null)).map((value) =>
      JSON.stringify(value)
    ),
  /** A schema version other than the supported one: any integer except it, or a non-integer value. */
  unsupportedExpectationsSchemaVersion: (supportedVersion: number): fc.Arbitrary<JsonValue> =>
    fc.oneof(
      fc.integer().filter((version) => version !== supportedVersion),
      fc.string(),
      fc.boolean(),
      fc.constant(null),
    ),
  /** An `additionalPaths` value that is not an array: a string, a number, a boolean, or an object. */
  nonArrayAdditionalPaths: (): fc.Arbitrary<JsonValue> =>
    fc.oneof(
      fc.string(),
      fc.integer(),
      fc.boolean(),
      fc.dictionary(fc.string(), fc.string()),
    ),
  /** An `additionalPaths` array that carries at least one entry that is not a string. */
  additionalPathsWithNonStringEntry: (): fc.Arbitrary<JsonValue> =>
    fc.tuple(
      fc.array(arbitrarySourceFilePath(), { maxLength: 2 }),
      fc.oneof(fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 })),
      fc.array(arbitrarySourceFilePath(), { maxLength: 2 }),
    ).map(([before, entry, after]) => [...before, entry, ...after]),
  changesetScopeScenario: (): fc.Arbitrary<{
    readonly range: { readonly base: string; readonly head: string };
    readonly changedPaths: readonly string[];
    readonly resolvedPaths: readonly string[];
  }> =>
    fc.record({
      range: VERIFY_TEST_GENERATOR.changesetRange(),
      changedPaths: fc.uniqueArray(arbitrarySourceFilePath(), {
        minLength: CHANGED_PATH_MIN,
        maxLength: CHANGED_PATH_MAX,
      }),
    }).map(({ range, changedPaths }) => ({
      range,
      changedPaths,
      resolvedPaths: [...changedPaths].sort(compareCodeUnits),
    })),
  distinctChangesetRanges: (): fc.Arbitrary<{
    readonly first: { readonly base: string; readonly head: string };
    readonly second: { readonly base: string; readonly head: string };
  }> =>
    fc
      .tuple(VERIFY_TEST_GENERATOR.changesetRange(), VERIFY_TEST_GENERATOR.changesetRange())
      .filter(([first, second]) => first.base !== second.base || first.head !== second.head)
      .map(([first, second]) => ({ first, second })),
  runLocatorScenario: (): fc.Arbitrary<{
    readonly verificationType: string;
    readonly range: { readonly base: string; readonly head: string };
    readonly scopeIdentity: string;
  }> =>
    fc.record({
      verificationType: VERIFY_TEST_GENERATOR.verificationType(),
      range: VERIFY_TEST_GENERATOR.changesetRange(),
    }).map(({ verificationType, range }) => ({
      verificationType,
      range,
      scopeIdentity: `${range.base}${VERIFY_SCOPE_SEPARATOR}${range.head}`,
    })),
  malformedChangesetScope: (): fc.Arbitrary<string> => STATE_STORE_TEST_GENERATOR.scopeToken(),
  overlappingChangesetScope: (): fc.Arbitrary<string> =>
    fc
      .tuple(STATE_STORE_TEST_GENERATOR.scopeToken(), STATE_STORE_TEST_GENERATOR.scopeToken())
      .map(([base, head]) => `${base}${VERIFY_SCOPE_SEPARATOR}${VERIFY_SCOPE_SEPARATOR.slice(0, 1)}${head}`),
  runToken: (): fc.Arbitrary<string> => STATE_STORE_TEST_GENERATOR.runToken(),
  blankInputSource: (): fc.Arbitrary<string> => arbitraryBlankArgument(),
  blankRunToken: (): fc.Arbitrary<string> => arbitraryBlankArgument(),
  launchedAt: (): fc.Arbitrary<Date> =>
    fc.date({
      min: new Date("2026-01-01T00:00:00.000Z"),
      max: new Date("2026-12-31T23:59:59.999Z"),
      noInvalidDate: true,
    }),
  inputPayload: (): fc.Arbitrary<Record<string, string>> =>
    fc.dictionary(STATE_STORE_TEST_GENERATOR.scopeToken(), STATE_STORE_TEST_GENERATOR.scopeToken(), {
      minKeys: 1,
      maxKeys: 4,
    }),
  changedPaths: (): fc.Arbitrary<readonly string[]> =>
    fc.uniqueArray(arbitrarySourceFilePath(), { minLength: CHANGED_PATH_MIN, maxLength: CHANGED_PATH_MAX }),
  changedPathsPair: (): fc.Arbitrary<{ readonly first: readonly string[]; readonly second: readonly string[] }> =>
    fc
      .tuple(
        fc.uniqueArray(arbitrarySourceFilePath(), { minLength: CHANGED_PATH_MIN, maxLength: CHANGED_PATH_MAX }),
        fc.uniqueArray(arbitrarySourceFilePath(), { minLength: CHANGED_PATH_MIN, maxLength: CHANGED_PATH_MAX }),
      )
      .filter(([first, second]) =>
        [...first].sort(compareCodeUnits).join() !== [...second].sort(compareCodeUnits).join()
      )
      .map(([first, second]) => ({ first, second })),
  changesetChangedPathsPair: (): fc.Arbitrary<{
    readonly range: { readonly base: string; readonly head: string };
    readonly paths: { readonly first: readonly string[]; readonly second: readonly string[] };
  }> =>
    fc.record({
      range: VERIFY_TEST_GENERATOR.changesetRange(),
      paths: VERIFY_TEST_GENERATOR.changedPathsPair(),
    }),
  idempotencyKey: (): fc.Arbitrary<string> => STATE_STORE_TEST_GENERATOR.scopeToken(),
  idempotencyKeyPair: (): fc.Arbitrary<{ readonly first: string; readonly second: string }> =>
    idempotencyKeyPair(STATE_STORE_TEST_GENERATOR.scopeToken()),
  /** An idempotency key for a caller that passes it as its own argv element to a command parser. */
  argvIdempotencyKey: (): fc.Arbitrary<string> => arbitraryArgvSafeToken(),
  /** Two idempotency keys for a caller that passes each as its own argv element to a command parser. */
  argvIdempotencyKeyPair: (): fc.Arbitrary<{ readonly first: string; readonly second: string }> =>
    idempotencyKeyPair(arbitraryArgvSafeToken()),
  blankIdempotencyKey: (): fc.Arbitrary<string> => arbitraryBlankArgument(),
  blankPayloadSource: (): fc.Arbitrary<string> => arbitraryBlankArgument(),
  reviewTerminalStatus: (): fc.Arbitrary<string> => fc.constantFrom(...REVIEW_TERMINAL_STATUSES),
  distinctReviewTerminalStatuses: (): fc.Arbitrary<{ readonly first: string; readonly second: string }> =>
    fc
      .tuple(fc.constantFrom(...REVIEW_TERMINAL_STATUSES), fc.constantFrom(...REVIEW_TERMINAL_STATUSES))
      .filter(([first, second]) => first !== second)
      .map(([first, second]) => ({ first, second })),
  invalidTerminalStatus: (): fc.Arbitrary<string> =>
    STATE_STORE_TEST_GENERATOR.scopeToken().filter((value) => !TERMINAL_STATUSES.includes(value)),
  blankTerminalStatus: (): fc.Arbitrary<string> => arbitraryBlankArgument(),
  auditScopeUnit: (): fc.Arbitrary<AuditScopeUnit> => arbitraryAuditScopeUnit(),
  auditScopeUnitWithoutOptionalFields: (): fc.Arbitrary<AuditScopeUnit> =>
    arbitraryAuditScopeUnitWithoutOptionalFields(),
  invalidAuditScopeUnit: (): fc.Arbitrary<unknown> =>
    fc.oneof(
      fc.constant(null),
      fc.integer(),
      fc.array(STATE_STORE_TEST_GENERATOR.scopeToken()),
      arbitraryAuditScopeUnit().map(({ unitId: _unitId, ...unit }) => unit),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        auditClass: AUDIT_CLASS.IMPLEMENTATION,
        auditKind: AUDIT_KIND.SKILL,
      })),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        auditClass: AUDIT_CLASS.INSTRUCTIONS,
        auditKind: AUDIT_KIND.CODE,
      })),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        auditClass: AUDIT_CLASS.SPEC,
        auditKind: AUDIT_KIND.SKILL,
      })),
      arbitraryAuditScopeUnit().chain((unit) =>
        STATE_STORE_TEST_GENERATOR.scopeToken().filter(
          (value) => !(AUDIT_COVERAGE_STATUSES as readonly string[]).includes(value),
        ).map((coverageStatus) => ({
          ...unit,
          coverageStatus,
        }))
      ),
      arbitraryAuditScopeUnit().chain((unit) =>
        fc.integer().map((parentUnitId) => ({
          ...unit,
          parentUnitId,
        }))
      ),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        parentUnitId: unit.unitId,
      })),
      arbitraryAuditScopeUnit().chain((unit) =>
        arbitraryAuditProducerProvenance().map((producerProvenance) => ({
          ...unit,
          auditKind: AUDIT_KIND.COVERAGE_GAP,
          producerProvenance,
        }))
      ),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        auditKind: AUDIT_KIND.COVERAGE_GAP,
        coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
        producerProvenance: undefined,
      })),
      arbitraryAuditScopeUnit().map((unit) => ({
        ...unit,
        auditKind: AUDIT_KIND.COVERAGE_GAP,
        coverageStatus: AUDIT_COVERAGE_STATUS.NOT_APPLICABLE,
        producerProvenance: undefined,
      })),
    ),
  unsupportedVerificationType: (): fc.Arbitrary<string> =>
    STATE_STORE_TEST_GENERATOR.scopeToken().filter((value) => !VERIFY_VERIFICATION_TYPES.includes(value)),
  changeIdentity: (): fc.Arbitrary<string> => arbitraryChangeIdentity(),
  nonCanonicalChangeIdentity: (): fc.Arbitrary<string> => arbitraryNonCanonicalChangeIdentity(),
  verifier: (): fc.Arbitrary<VerifierIdentity> => arbitraryVerifier(),
  invalidVerifier: (): fc.Arbitrary<VerifierIdentity> =>
    arbitraryInvalidVerifier(STATE_STORE_TEST_GENERATOR.scopeToken()),
  /** A Verifier whose kind lies outside the supported kinds, for a caller that passes `kind:id` as its own argv element to a command parser. */
  argvInvalidVerifier: (): fc.Arbitrary<VerifierIdentity> => arbitraryInvalidVerifier(arbitraryArgvSafeToken()),
  /** A supported-kind Verifier whose id is the empty string. */
  emptyIdVerifier: (): fc.Arbitrary<VerifierIdentity> => arbitraryEmptyIdVerifier(),
  /** A supported-kind Verifier whose id is one or more whitespace characters and nothing else. */
  whitespaceOnlyIdVerifier: (): fc.Arbitrary<VerifierIdentity> => arbitraryWhitespaceOnlyIdVerifier(),
} as const;

/** The Verifier a run is started with: its kind and its id. */
export interface VerifierIdentity {
  readonly kind: string;
  readonly id: string;
}

const EMPTY_VERIFIER_ID = "";

/** The `<kind>:<id>` operand that supplies the given Verifier to `spx verification run start --verifier`. */
export function composeVerifierOperand(verifier: VerifierIdentity): string {
  return `${verifier.kind}${VERIFIER_OPERAND_SEPARATOR}${verifier.id}`;
}

function arbitraryVerifier(): fc.Arbitrary<VerifierIdentity> {
  return fc.record({
    kind: fc.constantFrom(...Object.values(VERIFY_VERIFIER_KIND)),
    id: STATE_STORE_TEST_GENERATOR.scopeToken(),
  });
}

const VERIFIER_ID_WHITESPACE_CHARACTERS = [" ", "\t", "\n", "\r", "\u00a0", "\u2003"] as const;
const VERIFIER_ID_WHITESPACE_MAX_LENGTH = 12;

function arbitraryEmptyIdVerifier(): fc.Arbitrary<VerifierIdentity> {
  return fc.record({
    kind: fc.constantFrom(...Object.values(VERIFY_VERIFIER_KIND)),
    id: fc.constant(EMPTY_VERIFIER_ID),
  });
}

function arbitraryWhitespaceOnlyIdVerifier(): fc.Arbitrary<VerifierIdentity> {
  return fc.record({
    kind: fc.constantFrom(...Object.values(VERIFY_VERIFIER_KIND)),
    id: fc
      .array(fc.constantFrom(...VERIFIER_ID_WHITESPACE_CHARACTERS), {
        minLength: 1,
        maxLength: VERIFIER_ID_WHITESPACE_MAX_LENGTH,
      })
      .map((characters) => characters.join("")),
  });
}

/** A Verifier whose kind lies outside the supported kinds, or whose id is empty. */
function arbitraryInvalidVerifier(kindToken: fc.Arbitrary<string>): fc.Arbitrary<VerifierIdentity> {
  const supportedKinds: readonly string[] = Object.values(VERIFY_VERIFIER_KIND);
  return fc.oneof(
    fc.record({
      kind: kindToken.filter((kind) => !supportedKinds.includes(kind)),
      id: STATE_STORE_TEST_GENERATOR.scopeToken(),
    }),
    fc.record({
      kind: fc.constantFrom(...Object.values(VERIFY_VERIFIER_KIND)),
      id: fc.constant(EMPTY_VERIFIER_ID),
    }),
  );
}

export function sampleVerifyTestValue<T>(arbitrary: fc.Arbitrary<T>): T {
  const [value] = fc.sample(arbitrary, { seed: SAMPLE_SEED, numRuns: 1 });
  if (value === undefined) throw new Error("Verify test generator returned no sample");
  return value;
}

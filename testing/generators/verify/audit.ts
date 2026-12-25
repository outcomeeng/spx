import * as fc from "fast-check";
import { posix } from "node:path";

import {
  AUDIT_CLASS,
  AUDIT_COVERAGE_REQUIREMENT,
  AUDIT_COVERAGE_STATUS,
  AUDIT_FINDING_SEVERITY,
  AUDIT_KIND,
  AUDIT_PAYLOAD_FIELD,
  type AuditFinding,
  type AuditPriorContextSelector,
  type AuditProducerIdentity,
  type AuditProducerProvenance,
  type AuditScopeUnit,
  buildAppendEvent,
  type FindingCarrierReference,
  VERIFY_APPEND_EVENT_TYPE,
  VERIFY_SCOPE_SEPARATOR,
  type VerifyAppendEventType,
  type VerifyFindingDisposition,
} from "@/domains/verify/verify";
import { CLOUDEVENTS_SPECVERSION, JOURNAL_SEQ_BASE, type JournalEvent, type JsonValue } from "@/lib/agent-run-journal";
import { CHANGE_DRAFT } from "@/lib/change-drafts/contract";
import { draftsScopeDir } from "@/lib/state-store";
import { arbitrarySourceFilePath } from "@testing/generators/literal/literal";
import { STATE_STORE_TEST_GENERATOR } from "@testing/generators/state-store/state-store";
import {
  arbitraryBaseRefEvidence,
  arbitraryFindingCarrierReference,
  arbitrarySealedEntryEvidence,
  findingDispositionEvidenceFor,
  REFUSED_CARRIER_CASES,
  type RefusedCarrierCase,
  sampleVerifyTestValue,
  VERIFY_TEST_GENERATOR,
  withoutNestedField,
  WRITTEN_FINDING_FIELD,
} from "@testing/generators/verify/verify";

const AUDIT_COVERAGE_REQUIREMENTS = Object.values(AUDIT_COVERAGE_REQUIREMENT);
const AUDIT_COVERAGE_STATUSES = Object.values(AUDIT_COVERAGE_STATUS);
const AUDIT_COVERED_COVERAGE_STATUSES = [
  AUDIT_COVERAGE_STATUS.AUDITED,
  AUDIT_COVERAGE_STATUS.NOT_APPLICABLE,
] as const;
const AUDIT_UNCOVERED_COVERAGE_STATUSES = AUDIT_COVERAGE_STATUSES.filter((status) =>
  status !== AUDIT_COVERAGE_STATUS.AUDITED && status !== AUDIT_COVERAGE_STATUS.NOT_APPLICABLE
);
const AUDIT_FINDING_SEVERITIES = Object.values(AUDIT_FINDING_SEVERITY);
/** The severities the audit payload decision names as defects of the changeset, enumerated from the vocabulary members. */
const DEFECT_AUDIT_FINDING_SEVERITIES = [AUDIT_FINDING_SEVERITY.BLOCKING, AUDIT_FINDING_SEVERITY.DEBT] as const;
/** The one severity the audit payload decision places outside the changeset. */
const FILED_AUDIT_FINDING_SEVERITIES = [AUDIT_FINDING_SEVERITY.FILED] as const;

export interface FileAuditScopeScenario {
  readonly scopeIdentity: string;
  readonly relatedSubject: string;
  readonly rootPayload: JsonValue;
  readonly childPayload: JsonValue;
  readonly mismatchedRootPayload: JsonValue;
  readonly parentedRootPayload: JsonValue;
  readonly optionalRootPayload: JsonValue;
  readonly duplicateRootPayload: JsonValue;
  readonly parentedRootEvent: JournalEvent;
  readonly optionalRootEvent: JournalEvent;
  readonly mismatchedRootEvent: JournalEvent;
  readonly orphanChildPayload: JsonValue;
  readonly duplicateRootEvent: JournalEvent;
  readonly rootEvent: JournalEvent;
  readonly childEvent: JournalEvent;
  readonly requiredNotApplicableEvent: JournalEvent;
  readonly optionalUncoveredEvent: JournalEvent;
  readonly requiredUncoveredEvents: readonly JournalEvent[];
  readonly requiredCoverageGapEvent: JournalEvent;
  readonly defectFindingEvents: readonly JournalEvent[];
  readonly filedFindingEvents: readonly JournalEvent[];
  readonly filedFindingPayloads: readonly JsonValue[];
  readonly rootAppendKey: string;
  readonly filedFindingAppends: readonly AuditFindingAppend[];
}

/** One filed finding payload paired with the caller idempotency key that appends it. */
export interface AuditFindingAppend {
  readonly payload: JsonValue;
  readonly idempotencyKey: string;
}

export interface AuditChangesetProjectionScenario {
  readonly scopeIdentity: string;
  readonly rootPayload: JsonValue;
  readonly lateRootPayload: JsonValue;
  readonly specPayload: JsonValue;
  readonly implementationPayload: JsonValue;
  readonly orphanChildPayload: JsonValue;
  readonly rootEvent: JournalEvent;
  readonly specEvent: JournalEvent;
  readonly implementationEvent: JournalEvent;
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

export function arbitraryAuditProducerProvenance(): fc.Arbitrary<AuditProducerProvenance> {
  return fc
    .record({
      agentOwningPluginVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
      skillOwningPluginVersion: STATE_STORE_TEST_GENERATOR.scopeToken(),
      toolVersion: fc.option(STATE_STORE_TEST_GENERATOR.scopeToken(), { nil: undefined }),
    })
    .map(({ toolVersion, ...provenance }) => toolVersion === undefined ? provenance : { ...provenance, toolVersion });
}

interface AuditClassKind {
  readonly auditClass: AuditScopeUnit["auditClass"];
  readonly auditKind: AuditScopeUnit["auditKind"];
}

function arbitraryExecutedAuditClassKind(): fc.Arbitrary<AuditClassKind> {
  return fc.oneof(
    fc.record({
      auditClass: fc.constant(AUDIT_CLASS.COORDINATION),
      auditKind: fc.constant(AUDIT_KIND.CHANGE),
    }),
    fc.record({
      auditClass: fc.constant(AUDIT_CLASS.INSTRUCTIONS),
      auditKind: fc.constantFrom(AUDIT_KIND.SKILL, AUDIT_KIND.SUBAGENT, AUDIT_KIND.PROMPT, AUDIT_KIND.GUIDE_TEMPLATE),
    }),
    fc.record({
      auditClass: fc.constant(AUDIT_CLASS.SPEC),
      auditKind: fc.constantFrom(AUDIT_KIND.SPEC, AUDIT_KIND.ADR, AUDIT_KIND.PDR),
    }),
    fc.record({
      auditClass: fc.constant(AUDIT_CLASS.IMPLEMENTATION),
      auditKind: fc.constantFrom(AUDIT_KIND.CODE, AUDIT_KIND.TESTS, AUDIT_KIND.ARCHITECTURE, AUDIT_KIND.EVAL_EVIDENCE),
    }),
  );
}

function arbitraryAuditScopeFields(): fc.Arbitrary<Omit<AuditScopeUnit, keyof AuditClassKind>> {
  return fc
    .record({
      unitId: STATE_STORE_TEST_GENERATOR.scopeToken(),
      parentUnitId: fc.option(STATE_STORE_TEST_GENERATOR.scopeToken(), { nil: undefined }),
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
    .map(({ parentUnitId, ...fields }) => parentUnitId === undefined ? fields : { ...fields, parentUnitId });
}

export function arbitraryAuditScopeUnit(): fc.Arbitrary<AuditScopeUnit> {
  return fc
    .oneof(
      arbitraryExecutedAuditScopeUnit(),
      fc
        .tuple(
          fc.constantFrom(...Object.values(AUDIT_CLASS)),
          arbitraryAuditScopeFields(),
          fc.constantFrom(...AUDIT_UNCOVERED_COVERAGE_STATUSES),
        )
        .map(([auditClass, { producerProvenance: _producerProvenance, ...fields }, coverageStatus]) => ({
          ...fields,
          auditClass,
          auditKind: AUDIT_KIND.COVERAGE_GAP,
          coverageStatus,
        })),
    )
    .filter((unit) => unit.parentUnitId !== unit.unitId);
}

function arbitraryExecutedAuditScopeUnit(): fc.Arbitrary<AuditScopeUnit> {
  return fc.tuple(arbitraryExecutedAuditClassKind(), arbitraryAuditScopeFields()).map(([kind, fields]) => ({
    ...fields,
    auditClass: kind.auditClass,
    auditKind: kind.auditKind,
  }));
}

function arbitraryChangesetClassAuditScopeUnit(): fc.Arbitrary<AuditScopeUnit> {
  return fc
    .tuple(fc.constantFrom(AUDIT_KIND.COHERENCE, AUDIT_KIND.REVIEW_UNIT), arbitraryAuditScopeFields())
    .map(([auditKind, fields]) => ({ ...fields, auditClass: AUDIT_CLASS.CHANGESET, auditKind }))
    .filter((unit) => unit.parentUnitId !== unit.unitId);
}

/** An audit finding at the given severity, carrying the evidence that severity demands. */
export function auditFindingAtSeverity(
  finding: AuditFinding,
  severity: VerifyFindingDisposition,
  carrier: FindingCarrierReference,
  baseRefEvidence: string,
): AuditFinding {
  const { carrier: _carrier, baseRefEvidence: _baseRef, ...bare } = finding;
  return { ...bare, severity, ...findingDispositionEvidenceFor(severity, carrier, baseRefEvidence) };
}

function arbitraryAuditFindingWith(severities: readonly VerifyFindingDisposition[]): fc.Arbitrary<AuditFinding> {
  return fc
    .tuple(
      fc.record({
        unitId: STATE_STORE_TEST_GENERATOR.scopeToken(),
        producerIdentity: arbitraryAuditProducerIdentity(),
        producerProvenance: arbitraryAuditProducerProvenance(),
        rule: STATE_STORE_TEST_GENERATOR.scopeToken(),
        location: arbitrarySourceFilePath(),
        message: STATE_STORE_TEST_GENERATOR.scopeToken(),
        evidence: fc.record({
          observed: STATE_STORE_TEST_GENERATOR.scopeToken(),
          expected: STATE_STORE_TEST_GENERATOR.scopeToken(),
        }),
      }),
      fc.constantFrom(...severities),
      arbitraryFindingCarrierReference(),
      arbitraryBaseRefEvidence(),
    )
    .map(([base, severity, carrier, baseRefEvidence]) =>
      auditFindingAtSeverity({ ...base, severity }, severity, carrier, baseRefEvidence)
    );
}

export function arbitraryAuditFinding(): fc.Arbitrary<AuditFinding> {
  return arbitraryAuditFindingWith(AUDIT_FINDING_SEVERITIES);
}

/** An audit finding whose severity is `filed`, so it determines no terminal status. */
export function arbitraryFiledAuditFinding(): fc.Arbitrary<AuditFinding> {
  return arbitraryAuditFindingWith(FILED_AUDIT_FINDING_SEVERITIES);
}

/** An audit finding whose severity records a defect the changeset introduces, so the run it enters rejects. */
export function arbitraryDefectAuditFinding(): fc.Arbitrary<AuditFinding> {
  return arbitraryAuditFindingWith(DEFECT_AUDIT_FINDING_SEVERITIES);
}

export function auditScopePayload(unit: AuditScopeUnit): JsonValue {
  return structuredClone(unit) as unknown as JsonValue;
}

export function arbitraryAuditScopePayload(): fc.Arbitrary<JsonValue> {
  return fc.oneof(
    arbitraryAuditScopeUnit().map(auditScopePayload),
    arbitraryChangesetClassAuditScopeUnit().map(auditScopePayload),
    arbitraryAuditScopeUnit().map(({ producerProvenance: _producerProvenance, ...unit }) =>
      structuredClone(unit) as unknown as JsonValue
    ),
    arbitraryAuditScopeUnit().map(({ parentUnitId: _parentUnitId, ...unit }) =>
      structuredClone({
        ...unit,
        priorContext: {
          changedFilePartition: unit.priorContext.changedFilePartition,
          concernPartition: unit.priorContext.concernPartition,
        },
      }) as unknown as JsonValue
    ),
  );
}

export function arbitraryChangeAuditScopeUnit(): fc.Arbitrary<AuditScopeUnit> {
  return arbitraryAuditScopeFields().map((fields) => ({
    ...fields,
    auditClass: AUDIT_CLASS.COORDINATION,
    auditKind: AUDIT_KIND.CHANGE,
  })).filter((unit) => unit.parentUnitId !== unit.unitId);
}

function auditEvent(
  eventType: VerifyAppendEventType,
  idempotencyKey: string,
  payload: JsonValue,
  sequence: number,
): JournalEvent {
  return {
    ...buildAppendEvent({ eventType, idempotencyKey, payload, at: new Date(0) }),
    specversion: CLOUDEVENTS_SPECVERSION,
    streamid: idempotencyKey,
    seq: sequence,
    runid: idempotencyKey,
  };
}

export function auditScopeEvent(unit: AuditScopeUnit, sequence: number = JOURNAL_SEQ_BASE): JournalEvent {
  return auditEvent(VERIFY_APPEND_EVENT_TYPE.SCOPE, unit.unitId, auditScopePayload(unit), sequence);
}

function arbitraryInvalidAuditScopeUnit(): fc.Arbitrary<JsonValue> {
  return fc.oneof(
    fc.constant(null),
    fc.integer(),
    fc.array(STATE_STORE_TEST_GENERATOR.scopeToken()),
    arbitraryAuditScopeUnit().map(({ unitId: _unitId, ...unit }) => unit),
    arbitraryAuditScopeUnit().map((unit) => ({
      ...unit,
      auditClass: AUDIT_CLASS.IMPLEMENTATION,
      auditKind: AUDIT_KIND.SKILL,
    })),
    arbitraryAuditScopeUnit().map((unit) => ({ ...unit, parentUnitId: unit.unitId })),
    fc
      .tuple(
        arbitraryExecutedAuditScopeUnit(),
        fc.constantFrom(...AUDIT_COVERED_COVERAGE_STATUSES),
      )
      .map(([unit, coverageStatus]) => {
        const { producerProvenance: _producerProvenance, ...fields } = unit;
        return auditScopePayload({
          ...fields,
          auditKind: AUDIT_KIND.COVERAGE_GAP,
          coverageStatus,
        });
      }),
  ) as fc.Arbitrary<JsonValue>;
}

export function invalidCoveredCoverageGapAuditScopePayloads(): readonly JsonValue[] {
  const { producerProvenance: _producerProvenance, ...fields } = sampleVerifyTestValue(
    arbitraryExecutedAuditScopeUnit(),
  );
  return AUDIT_COVERED_COVERAGE_STATUSES.map((coverageStatus) =>
    auditScopePayload({
      ...fields,
      auditKind: AUDIT_KIND.COVERAGE_GAP,
      coverageStatus,
    })
  );
}

const EMPTY_STRING = "";

/** Audit finding payloads the finding schema rejects: wrong shapes, missing or empty required fields, and an unregistered severity. */
export function arbitraryInvalidAuditFinding(): fc.Arbitrary<JsonValue> {
  return fc.oneof(
    fc.constant(null),
    fc.integer(),
    fc.array(STATE_STORE_TEST_GENERATOR.scopeToken()),
    arbitraryAuditFinding().map(({ unitId: _unitId, ...finding }) => finding),
    arbitraryAuditFinding().map((finding) => ({ ...finding, evidence: {} })),
    arbitraryAuditFinding().chain((finding) =>
      STATE_STORE_TEST_GENERATOR.scopeToken().map((evidence) => ({ ...finding, evidence }))
    ),
    arbitraryAuditFinding().map((finding) => ({ ...finding, evidence: { expected: finding.evidence.expected } })),
    arbitraryAuditFinding().map((finding) => ({ ...finding, evidence: { observed: finding.evidence.observed } })),
    arbitraryAuditFinding().chain((finding) =>
      STATE_STORE_TEST_GENERATOR.scopeToken()
        .filter((value) => !(AUDIT_FINDING_SEVERITIES as readonly string[]).includes(value))
        .map((severity) => ({ ...finding, severity }))
    ),
    arbitraryAuditFinding().map((finding) => ({ ...finding, message: EMPTY_STRING })),
    arbitraryAuditFinding().map(({ producerProvenance: _producerProvenance, ...finding }) => finding),
    arbitraryAuditFinding().map((finding) => ({
      ...finding,
      producerIdentity: { ...finding.producerIdentity, producerKind: EMPTY_STRING },
    })),
    fc.constantFrom(...REFUSED_CARRIER_CASES).chain(arbitraryAuditFindingWithRefusedCarrier),
    arbitraryAuditFindingWithoutBaseRefEvidence(),
  ) as fc.Arbitrary<JsonValue>;
}

export interface InvalidAuditPayloadScenario {
  readonly payload: JsonValue;
  readonly scopeIdentity: string;
}

export function arbitraryInvalidAuditScopeScenario(): fc.Arbitrary<InvalidAuditPayloadScenario> {
  return fc.record({
    payload: arbitraryInvalidAuditScopeUnit(),
    scopeIdentity: STATE_STORE_TEST_GENERATOR.scopeToken(),
  });
}

export function arbitraryInvalidAuditFindingScenario(): fc.Arbitrary<InvalidAuditPayloadScenario> {
  return fc.record({
    payload: arbitraryInvalidAuditFinding(),
    scopeIdentity: STATE_STORE_TEST_GENERATOR.scopeToken(),
  });
}

export interface AuditFindingValidationScenario {
  readonly scopeIdentity: string;
  readonly scope: AuditScopeUnit;
  readonly scopeEvent: JournalEvent;
  readonly finding: AuditFinding;
  readonly unknownUnitFinding: AuditFinding;
  readonly emptyEvidenceFinding: JsonValue;
}

export function arbitraryAuditFindingValidationScenario(): fc.Arbitrary<AuditFindingValidationScenario> {
  return fc
    .tuple(
      arbitraryAuditScopeUnit(),
      arbitraryAuditFinding(),
      STATE_STORE_TEST_GENERATOR.scopeToken(),
      STATE_STORE_TEST_GENERATOR.scopeToken(),
    )
    .filter(([scope, _finding, unknownUnitId]) => scope.unitId !== unknownUnitId)
    .map(([scope, finding, unknownUnitId, scopeIdentity]) => ({
      scopeIdentity,
      scope,
      scopeEvent: auditScopeEvent(scope),
      finding: { ...finding, unitId: scope.unitId },
      unknownUnitFinding: { ...finding, unitId: unknownUnitId },
      emptyEvidenceFinding: structuredClone({
        ...finding,
        unitId: scope.unitId,
        evidence: {},
      }) as unknown as JsonValue,
    }));
}

export interface AuditPriorContextScenario {
  readonly current: AuditScopeUnit;
  readonly currentWithoutProvenance: AuditScopeUnit;
  readonly mismatches: Readonly<Record<keyof AuditPriorContextSelector, AuditScopeUnit>>;
}

export function arbitraryAuditPriorContextScenario(): fc.Arbitrary<AuditPriorContextScenario> {
  return arbitraryAuditScopeUnit().chain((candidate) =>
    fc
      .uniqueArray(STATE_STORE_TEST_GENERATOR.scopeToken(), { minLength: 6, maxLength: 6 })
      .filter((alternates) =>
        !alternates.includes(candidate.subject)
        && !alternates.includes(candidate.priorContext.changedFilePartition)
        && !alternates.includes(candidate.priorContext.concernPartition)
        && !alternates.includes(candidate.priorContext.languagePartition ?? candidate.subject)
        && !alternates.includes(candidate.expectedProducer.invocationRole)
        && !alternates.includes(candidate.recordedByRunDriver.invocationRole)
      )
      .map((alternates) => {
        const current: AuditScopeUnit = {
          ...candidate,
          auditClass: AUDIT_CLASS.IMPLEMENTATION,
          auditKind: AUDIT_KIND.ARCHITECTURE,
        };
        const { producerProvenance: _producerProvenance, ...currentWithoutProvenance } = current;
        return {
          current,
          currentWithoutProvenance,
          mismatches: {
            auditClass: { ...current, auditClass: AUDIT_CLASS.SPEC },
            auditKind: { ...current, auditKind: AUDIT_KIND.CODE },
            expectedProducer: {
              ...current,
              expectedProducer: { ...current.expectedProducer, invocationRole: alternates[0] },
            },
            producerIdentity: {
              ...current,
              recordedByRunDriver: { ...current.recordedByRunDriver, invocationRole: alternates[1] },
            },
            subjectPath: { ...current, subject: alternates[2] },
            changedFilePartition: {
              ...current,
              priorContext: { ...current.priorContext, changedFilePartition: alternates[3] },
            },
            concernPartition: {
              ...current,
              priorContext: { ...current.priorContext, concernPartition: alternates[4] },
            },
            languagePartition: {
              ...current,
              priorContext: { ...current.priorContext, languagePartition: alternates[5] },
            },
          },
        };
      })
  );
}

export function arbitrarySuppliedAuditTerminalMetadata(): fc.Arbitrary<JsonValue> {
  return fc.record({
    actor: STATE_STORE_TEST_GENERATOR.scopeToken(),
    state: STATE_STORE_TEST_GENERATOR.scopeToken(),
    submittedAt: fc.date({ noInvalidDate: true }).map((date) => date.toISOString()),
  });
}

export interface AuditTerminalMetadataScenario {
  readonly scope: FileAuditScopeScenario;
  readonly metadata: JsonValue;
}

export function arbitraryAuditTerminalMetadataScenario(): fc.Arbitrary<AuditTerminalMetadataScenario> {
  return fc.record({
    scope: arbitraryFileAuditScopeScenario(),
    metadata: arbitrarySuppliedAuditTerminalMetadata(),
  });
}

function auditFindingEvent(finding: AuditFinding, sequence: number): JournalEvent {
  return auditEvent(
    VERIFY_APPEND_EVENT_TYPE.FINDING,
    finding.unitId,
    structuredClone(finding) as unknown as JsonValue,
    sequence,
  );
}

export function arbitraryAuditChangesetProjectionScenario(): fc.Arbitrary<AuditChangesetProjectionScenario> {
  return fc
    .tuple(
      VERIFY_TEST_GENERATOR.changesetScopeScenario(),
      arbitraryExecutedAuditScopeUnit(),
      arbitraryExecutedAuditScopeUnit(),
      arbitraryExecutedAuditScopeUnit(),
      STATE_STORE_TEST_GENERATOR.scopeToken(),
    )
    .filter(([_changeset, root, spec, implementation, orphanParent]) =>
      root.unitId !== spec.unitId
      && root.unitId !== implementation.unitId
      && spec.unitId !== implementation.unitId
      && orphanParent !== root.unitId
      && orphanParent !== spec.unitId
      && orphanParent !== implementation.unitId
    )
    .map(([changeset, rootCandidate, specCandidate, implementationCandidate, orphanParent]) => {
      const { parentUnitId: _rootParent, ...rootFields } = rootCandidate;
      const scopeIdentity = `${changeset.range.base}${VERIFY_SCOPE_SEPARATOR}${changeset.range.head}`;
      const root: AuditScopeUnit = {
        ...rootFields,
        auditClass: AUDIT_CLASS.INSTRUCTIONS,
        auditKind: AUDIT_KIND.SUBAGENT,
        subject: scopeIdentity,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
        coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
      };
      const spec: AuditScopeUnit = {
        ...specCandidate,
        parentUnitId: root.unitId,
        auditClass: AUDIT_CLASS.SPEC,
        auditKind: AUDIT_KIND.SPEC,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
        coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
      };
      const implementation: AuditScopeUnit = {
        ...implementationCandidate,
        parentUnitId: root.unitId,
        auditClass: AUDIT_CLASS.IMPLEMENTATION,
        auditKind: AUDIT_KIND.CODE,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
        coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
      };
      const { parentUnitId: _lateRootParent, ...lateRootFields } = implementation;
      const lateRoot: AuditScopeUnit = lateRootFields;
      return {
        scopeIdentity,
        rootPayload: auditScopePayload(root),
        lateRootPayload: auditScopePayload(lateRoot),
        specPayload: auditScopePayload(spec),
        implementationPayload: auditScopePayload(implementation),
        orphanChildPayload: auditScopePayload({ ...spec, parentUnitId: orphanParent }),
        rootEvent: auditScopeEvent(root, JOURNAL_SEQ_BASE),
        specEvent: auditScopeEvent(spec, JOURNAL_SEQ_BASE + 1),
        implementationEvent: auditScopeEvent(implementation, JOURNAL_SEQ_BASE + 2),
      };
    });
}

export function arbitraryFileAuditScopeScenario(
  filePath: fc.Arbitrary<string> = arbitrarySourceFilePath(),
  rootUnit: fc.Arbitrary<AuditScopeUnit> = arbitraryExecutedAuditScopeUnit(),
): fc.Arbitrary<FileAuditScopeScenario> {
  return fc
    .tuple(
      filePath,
      arbitrarySourceFilePath(),
      rootUnit,
      arbitraryExecutedAuditScopeUnit(),
      arbitraryExecutedAuditScopeUnit(),
      arbitraryAuditFinding(),
      STATE_STORE_TEST_GENERATOR.scopeToken(),
      arbitraryFindingCarrierReference(),
      arbitraryBaseRefEvidence(),
      fc.uniqueArray(STATE_STORE_TEST_GENERATOR.scopeToken(), {
        minLength: 1 + FILED_AUDIT_FINDING_SEVERITIES.length,
        maxLength: 1 + FILED_AUDIT_FINDING_SEVERITIES.length,
      }),
    )
    .filter(([scopeIdentity, relatedSubject, root, child, duplicateRoot, _finding, orphanParent]) =>
      scopeIdentity !== relatedSubject
      && root.unitId !== child.unitId
      && root.unitId !== duplicateRoot.unitId
      && child.unitId !== duplicateRoot.unitId
      && orphanParent !== root.unitId
      && orphanParent !== child.unitId
    )
    .map((
      [
        scopeIdentity,
        relatedSubject,
        rootCandidate,
        childCandidate,
        duplicateCandidate,
        finding,
        orphan,
        carrier,
        baseRefEvidence,
        appendKeys,
      ],
    ) => {
      const { parentUnitId: _rootParent, ...rootFields } = rootCandidate;
      const { parentUnitId: _duplicateParent, ...duplicateFields } = duplicateCandidate;
      const root: AuditScopeUnit = {
        ...rootFields,
        subject: scopeIdentity,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
        coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
      };
      const child: AuditScopeUnit = {
        ...childCandidate,
        parentUnitId: root.unitId,
        subject: relatedSubject,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.OPTIONAL,
        coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
      };
      const duplicateRoot: AuditScopeUnit = {
        ...duplicateFields,
        subject: scopeIdentity,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
        coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
      };
      const requiredNotApplicable: AuditScopeUnit = {
        ...child,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
        coverageStatus: AUDIT_COVERAGE_STATUS.NOT_APPLICABLE,
      };
      const optionalUncovered: AuditScopeUnit = {
        ...child,
        coverageStatus: AUDIT_COVERAGE_STATUS.INCOMPLETE,
      };
      const { producerProvenance: _coverageGapProvenance, ...coverageGapFields } = child;
      const requiredCoverageGap: AuditScopeUnit = {
        ...coverageGapFields,
        auditKind: AUDIT_KIND.COVERAGE_GAP,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
        coverageStatus: AUDIT_COVERAGE_STATUS.MISSING_SKILL,
      };
      const mismatchedRoot: AuditScopeUnit = { ...root, subject: relatedSubject };
      const parentedRoot: AuditScopeUnit = { ...root, parentUnitId: orphan };
      const optionalRoot: AuditScopeUnit = {
        ...root,
        coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.OPTIONAL,
      };
      return {
        scopeIdentity,
        relatedSubject,
        rootPayload: auditScopePayload(root),
        childPayload: auditScopePayload(child),
        mismatchedRootPayload: auditScopePayload(mismatchedRoot),
        parentedRootPayload: auditScopePayload(parentedRoot),
        optionalRootPayload: auditScopePayload(optionalRoot),
        duplicateRootPayload: auditScopePayload(duplicateRoot),
        parentedRootEvent: auditScopeEvent(parentedRoot, JOURNAL_SEQ_BASE),
        optionalRootEvent: auditScopeEvent(optionalRoot, JOURNAL_SEQ_BASE),
        mismatchedRootEvent: auditScopeEvent(mismatchedRoot, JOURNAL_SEQ_BASE),
        orphanChildPayload: auditScopePayload({ ...child, parentUnitId: orphan }),
        rootEvent: auditScopeEvent(root, JOURNAL_SEQ_BASE),
        childEvent: auditScopeEvent(child, JOURNAL_SEQ_BASE + 1),
        requiredNotApplicableEvent: auditScopeEvent(requiredNotApplicable, JOURNAL_SEQ_BASE + 1),
        optionalUncoveredEvent: auditScopeEvent(optionalUncovered, JOURNAL_SEQ_BASE + 1),
        requiredUncoveredEvents: AUDIT_UNCOVERED_COVERAGE_STATUSES.map((coverageStatus, index) =>
          auditScopeEvent(
            { ...child, coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED, coverageStatus },
            JOURNAL_SEQ_BASE + 1 + index,
          )
        ),
        requiredCoverageGapEvent: auditScopeEvent(requiredCoverageGap, JOURNAL_SEQ_BASE + 1),
        defectFindingEvents: DEFECT_AUDIT_FINDING_SEVERITIES.map((severity, index) =>
          auditFindingEvent(
            auditFindingAtSeverity({ ...finding, unitId: root.unitId }, severity, carrier, baseRefEvidence),
            JOURNAL_SEQ_BASE + 1 + index,
          )
        ),
        filedFindingEvents: FILED_AUDIT_FINDING_SEVERITIES.map((severity, index) =>
          auditFindingEvent(
            auditFindingAtSeverity({ ...finding, unitId: root.unitId }, severity, carrier, baseRefEvidence),
            JOURNAL_SEQ_BASE + 1 + index,
          )
        ),
        filedFindingPayloads: FILED_AUDIT_FINDING_SEVERITIES.map((severity) =>
          structuredClone(
            auditFindingAtSeverity({ ...finding, unitId: root.unitId }, severity, carrier, baseRefEvidence),
          ) as unknown as JsonValue
        ),
        rootAppendKey: appendKeys[0] ?? scopeIdentity,
        filedFindingAppends: FILED_AUDIT_FINDING_SEVERITIES.map((severity, index) => ({
          payload: structuredClone(
            auditFindingAtSeverity({ ...finding, unitId: root.unitId }, severity, carrier, baseRefEvidence),
          ) as unknown as JsonValue,
          idempotencyKey: appendKeys[index + 1] ?? `${scopeIdentity}${String(index)}`,
        })),
        duplicateRootEvent: auditScopeEvent(duplicateRoot, JOURNAL_SEQ_BASE + 1),
      };
    });
}

/** The caller-named kind under which authoring workflows keep Change drafts. */
const CHANGE_DRAFT_KIND = "change";

export const AUDIT_FILE_SCOPE_GENERATORS = {
  general: () => arbitraryFileAuditScopeScenario(),
  change: () =>
    arbitraryFileAuditScopeScenario(
      fc.uuid().map((id) => posix.join(draftsScopeDir(""), CHANGE_DRAFT_KIND, `${id}${CHANGE_DRAFT.extension}`)),
      arbitraryChangeAuditScopeUnit(),
    ),
} as const;

/**
 * The required top-level fields of the audit scope schema, drawn from the production vocabulary so
 * the domain cannot drift from the schema the validator reads.
 */
const REQUIRED_AUDIT_SCOPE_FIELDS = [
  AUDIT_PAYLOAD_FIELD.UNIT_ID,
  AUDIT_PAYLOAD_FIELD.SUBJECT,
  AUDIT_PAYLOAD_FIELD.AUDIT_CLASS,
  AUDIT_PAYLOAD_FIELD.AUDIT_KIND,
  AUDIT_PAYLOAD_FIELD.COVERAGE_REQUIREMENT,
  AUDIT_PAYLOAD_FIELD.COVERAGE_STATUS,
  AUDIT_PAYLOAD_FIELD.PRIOR_CONTEXT,
  AUDIT_PAYLOAD_FIELD.EXPECTED_PRODUCER,
  AUDIT_PAYLOAD_FIELD.RECORDED_BY_RUN_DRIVER,
] as const;

/** The required top-level fields of the audit finding schema. */
const REQUIRED_AUDIT_FINDING_FIELDS = [
  AUDIT_PAYLOAD_FIELD.UNIT_ID,
  AUDIT_PAYLOAD_FIELD.RULE,
  AUDIT_PAYLOAD_FIELD.LOCATION,
  AUDIT_PAYLOAD_FIELD.MESSAGE,
  AUDIT_PAYLOAD_FIELD.SEVERITY,
  AUDIT_PAYLOAD_FIELD.PRODUCER_IDENTITY,
  AUDIT_PAYLOAD_FIELD.PRODUCER_PROVENANCE,
  AUDIT_PAYLOAD_FIELD.EVIDENCE,
] as const;

/** One otherwise-valid payload with a single named required field removed. */
export interface MissingFieldScenario {
  readonly payload: JsonValue;
  readonly missingField: string;
  readonly scopeIdentity: string;
}

function withoutField(payload: JsonValue, field: string): JsonValue {
  const { [field]: _removed, ...rest } = payload as { readonly [key: string]: JsonValue };
  return rest;
}

/** Audit scope payloads each missing exactly one required field the schema declares. */
export function arbitraryAuditScopeMissingRequiredField(): fc.Arbitrary<MissingFieldScenario> {
  return fc
    .tuple(
      arbitraryAuditScopeUnit(),
      fc.constantFrom(...REQUIRED_AUDIT_SCOPE_FIELDS),
      STATE_STORE_TEST_GENERATOR.scopeToken(),
    )
    .map(([scope, missingField, scopeIdentity]) => ({
      payload: withoutField(auditScopePayload(scope), missingField),
      missingField,
      scopeIdentity,
    }));
}

/** Audit finding payloads each missing exactly one required field the schema declares. */
export function arbitraryAuditFindingMissingRequiredField(): fc.Arbitrary<MissingFieldScenario> {
  return fc
    .tuple(
      arbitraryAuditFinding(),
      fc.constantFrom(...REQUIRED_AUDIT_FINDING_FIELDS),
      STATE_STORE_TEST_GENERATOR.scopeToken(),
    )
    .map(([finding, missingField, scopeIdentity]) => ({
      payload: withoutField(JSON.parse(JSON.stringify(finding)) as JsonValue, missingField),
      missingField,
      scopeIdentity,
    }));
}

/** The payload fields of a `filed` audit finding that names no carrier. */
function arbitraryCarrierlessAuditFinding(): fc.Arbitrary<{ readonly [key: string]: JsonValue }> {
  return arbitraryFiledAuditFinding().map((finding) =>
    withoutNestedField(JSON.parse(JSON.stringify(finding)) as JsonValue, ["carrier"]) as {
      readonly [key: string]: JsonValue;
    }
  );
}

/** A `filed` audit finding whose carrier is the refused one of the case. */
export function arbitraryAuditFindingWithRefusedCarrier(refused: RefusedCarrierCase): fc.Arbitrary<JsonValue> {
  return arbitraryCarrierlessAuditFinding().map((finding) =>
    refused.carrier === undefined ? finding : { ...finding, carrier: refused.carrier }
  );
}

/** A `blocking` or `debt` audit finding, which needs no carrier, with the refused one of the case. */
export function arbitraryDefectAuditFindingWithRefusedCarrier(refused: RefusedCarrierCase): fc.Arbitrary<JsonValue> {
  return arbitraryDefectAuditFinding().map((finding) =>
    JSON.parse(JSON.stringify({ ...finding, carrier: refused.carrier })) as JsonValue
  );
}

/** A `filed` audit finding of an older run whose issues entry lacks its heading. */
export function arbitraryMalformedEntryAuditFinding(): fc.Arbitrary<JsonValue> {
  return arbitrarySealedEntryAuditFinding().map((finding) => withoutNestedField(finding, ["issuesEntry", "heading"]));
}

/** A `filed` audit finding that names its carrier and no base-ref evidence. */
export function arbitraryAuditFindingWithoutBaseRefEvidence(): fc.Arbitrary<JsonValue> {
  return arbitraryFiledAuditFinding().map((finding) =>
    withoutNestedField(JSON.parse(JSON.stringify(finding)) as JsonValue, [WRITTEN_FINDING_FIELD.BASE_REF_EVIDENCE])
  );
}

/** A `filed` audit finding as a run sealed before the carrier reference holds it. */
export function arbitrarySealedEntryAuditFinding(): fc.Arbitrary<JsonValue> {
  return fc
    .tuple(arbitraryCarrierlessAuditFinding(), arbitrarySealedEntryEvidence())
    .map(([finding, evidence]) => ({ ...finding, ...(evidence as { readonly [key: string]: JsonValue }) }));
}

/**
 * An audit scope unit whose audit kind belongs to a different audit class, so validation reaches
 * the kind-against-class compatibility requirement rather than a field check.
 */
export function arbitraryAuditScopeIncompatibleKind(): fc.Arbitrary<JsonValue> {
  return arbitraryAuditScopeUnit().map((unit) =>
    auditScopePayload({ ...unit, auditClass: AUDIT_CLASS.SPEC, auditKind: AUDIT_KIND.CODE })
  );
}

/**
 * A coverage-gap audit scope unit that nonetheless records producer provenance, so validation
 * reaches the requirement that an uncovered unit records no executed producer.
 */
export function arbitraryAuditScopeCoverageGapWithProvenance(): fc.Arbitrary<JsonValue> {
  return fc
    .tuple(arbitraryAuditScopeUnit(), arbitraryAuditProducerProvenance())
    .map(([unit, producerProvenance]) =>
      auditScopePayload({
        ...unit,
        auditKind: AUDIT_KIND.COVERAGE_GAP,
        coverageStatus: AUDIT_COVERAGE_STATUS.INCOMPLETE,
        producerProvenance,
      })
    );
}

/** An audit scope unit naming itself as its own parent, so validation reaches that requirement. */
export function arbitraryAuditScopeParentedToSelf(): fc.Arbitrary<JsonValue> {
  return arbitraryAuditScopeUnit().map((unit) => auditScopePayload({ ...unit, parentUnitId: unit.unitId }));
}

/**
 * Keep the expected kinds independent of the production compatibility check so the mapping
 * detects a change to that check. The changeset-specific kinds and the class-independent
 * coverage gap are accepted.
 */
const CHANGESET_CLASS_ACCEPTED_KINDS: readonly string[] = [
  AUDIT_KIND.COHERENCE,
  AUDIT_KIND.REVIEW_UNIT,
  AUDIT_KIND.COVERAGE_GAP,
];

/** Every registered audit kind paired with whether the changeset class accepts it. */
export interface ChangesetClassKindCase {
  readonly auditKind: AuditScopeUnit["auditKind"];
  readonly accepted: boolean;
}

export function changesetClassKindDomain(): readonly ChangesetClassKindCase[] {
  return Object.values(AUDIT_KIND).map((auditKind) => ({
    auditKind,
    accepted: CHANGESET_CLASS_ACCEPTED_KINDS.includes(auditKind),
  }));
}

/** One changeset-class scope payload carrying the supplied audit kind. */
export function arbitraryChangesetClassScopePayload(
  auditKind: AuditScopeUnit["auditKind"],
): fc.Arbitrary<JsonValue> {
  return arbitraryAuditScopeFieldsForChangeset().map(({ producerProvenance, ...fields }) => {
    const covered = { ...fields, producerProvenance, auditKind, coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED };
    const uncovered = { ...fields, auditKind, coverageStatus: AUDIT_COVERAGE_STATUS.INCOMPLETE };
    return auditScopePayload(auditKind === AUDIT_KIND.COVERAGE_GAP ? uncovered : covered);
  });
}

function arbitraryAuditScopeFieldsForChangeset(): fc.Arbitrary<AuditScopeUnit> {
  return arbitraryAuditScopeFields().map(({ parentUnitId: _parentUnitId, ...fields }) => ({
    ...fields,
    auditClass: AUDIT_CLASS.CHANGESET,
    auditKind: AUDIT_KIND.COHERENCE,
    coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.REQUIRED,
    coverageStatus: AUDIT_COVERAGE_STATUS.AUDITED,
  }));
}

/** A changeset-scoped coherence run: its coherence root and an ordered run of review units. */
export interface ChangesetCoherenceScenario {
  readonly scopeIdentity: string;
  readonly fileScopeIdentity: string;
  readonly rootPayload: JsonValue;
  readonly rootEvent: JournalEvent;
  readonly reviewUnitPayloads: readonly JsonValue[];
  readonly reviewUnitEvents: readonly JournalEvent[];
  readonly reviewUnitIds: readonly string[];
  readonly soleReviewUnitEvent: JournalEvent;
  readonly findingEvent: JournalEvent;
  readonly mismatchedSubjectRootPayload: JsonValue;
  readonly optionalRootPayload: JsonValue;
  readonly parentedRootPayload: JsonValue;
  readonly reviewUnitFirstPayload: JsonValue;
  readonly lateRootPayload: JsonValue;
  readonly unrootedReviewUnitPayload: JsonValue;
  readonly coverageGapRootPayload: JsonValue;
  readonly optionalCoverageGapRootPayload: JsonValue;
  readonly mismatchedCoverageGapRootPayload: JsonValue;
  readonly coverageGapRootEvent: JournalEvent;
  readonly reviewUnitUnderCoverageGapRootPayload: JsonValue;
}

export function arbitraryChangesetCoherenceScenario(): fc.Arbitrary<ChangesetCoherenceScenario> {
  return fc
    .tuple(
      VERIFY_TEST_GENERATOR.changesetScopeScenario(),
      arbitraryAuditScopeFieldsForChangeset(),
      fc.uniqueArray(STATE_STORE_TEST_GENERATOR.scopeToken(), { minLength: 6, maxLength: 8 }),
      fc.array(fc.constantFrom(...AUDIT_COVERAGE_STATUSES), { minLength: 2, maxLength: 5 }),
      arbitrarySourceFilePath(),
      arbitraryAuditFinding(),
      arbitraryExecutedAuditScopeUnit(),
      fc.constantFrom(...AUDIT_COVERED_COVERAGE_STATUSES),
    )
    .filter(([_changeset, root, unitIds, _statuses, fileScopeIdentity, _finding, unrooted]) =>
      !unitIds.includes(root.unitId)
      && !unitIds.includes(unrooted.unitId)
      && root.unitId !== unrooted.unitId
      && !fileScopeIdentity.includes(VERIFY_SCOPE_SEPARATOR)
    )
    .map(([changeset, rootFields, unitIds, statuses, fileScopeIdentity, finding, unrooted, soleStatus]) => {
      const scopeIdentity = `${changeset.range.base}${VERIFY_SCOPE_SEPARATOR}${changeset.range.head}`;
      const root: AuditScopeUnit = { ...rootFields, subject: scopeIdentity };
      const { producerProvenance: _rootProvenance, ...rootWithoutProvenance } = root;
      const coverageGapRoot: AuditScopeUnit = {
        ...rootWithoutProvenance,
        unitId: unitIds[unitIds.length - 1] ?? `${root.unitId}-gap`,
        auditKind: AUDIT_KIND.COVERAGE_GAP,
        coverageStatus: AUDIT_COVERAGE_STATUS.MISSING_SKILL,
      };
      const reviewUnits = statuses.map((coverageStatus, index) => ({
        ...root,
        unitId: unitIds[index] ?? `${root.unitId}-${index}`,
        parentUnitId: root.unitId,
        auditKind: AUDIT_KIND.REVIEW_UNIT,
        coverageStatus,
      }));
      const uniqueReviewUnits = reviewUnits.filter(
        (unit, index) => reviewUnits.findIndex((other) => other.unitId === unit.unitId) === index,
      );
      const soleReviewUnit = {
        ...(uniqueReviewUnits[0] ?? { ...root, auditKind: AUDIT_KIND.REVIEW_UNIT }),
        coverageStatus: soleStatus,
      };
      return {
        scopeIdentity,
        fileScopeIdentity,
        rootPayload: auditScopePayload(root),
        rootEvent: auditScopeEvent(root, JOURNAL_SEQ_BASE),
        reviewUnitPayloads: uniqueReviewUnits.map(auditScopePayload),
        reviewUnitIds: uniqueReviewUnits.map((unit) => unit.unitId),
        reviewUnitEvents: uniqueReviewUnits.map((unit, index) => auditScopeEvent(unit, JOURNAL_SEQ_BASE + 1 + index)),
        soleReviewUnitEvent: auditScopeEvent(soleReviewUnit, JOURNAL_SEQ_BASE + 1),
        findingEvent: auditFindingEvent(
          { ...finding, unitId: root.unitId },
          JOURNAL_SEQ_BASE + 1 + uniqueReviewUnits.length,
        ),
        mismatchedSubjectRootPayload: auditScopePayload({ ...root, subject: fileScopeIdentity }),
        optionalRootPayload: auditScopePayload({
          ...root,
          coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.OPTIONAL,
        }),
        parentedRootPayload: auditScopePayload({ ...root, parentUnitId: unrooted.unitId }),
        reviewUnitFirstPayload: auditScopePayload({
          ...root,
          unitId: soleReviewUnit.unitId,
          auditKind: AUDIT_KIND.REVIEW_UNIT,
        }),
        lateRootPayload: auditScopePayload({ ...root, unitId: unrooted.unitId }),
        unrootedReviewUnitPayload: auditScopePayload({
          ...soleReviewUnit,
          parentUnitId: unrooted.unitId,
        }),
        coverageGapRootPayload: auditScopePayload(coverageGapRoot),
        optionalCoverageGapRootPayload: auditScopePayload({
          ...coverageGapRoot,
          coverageRequirement: AUDIT_COVERAGE_REQUIREMENT.OPTIONAL,
        }),
        mismatchedCoverageGapRootPayload: auditScopePayload({
          ...coverageGapRoot,
          subject: fileScopeIdentity,
        }),
        coverageGapRootEvent: auditScopeEvent(coverageGapRoot, JOURNAL_SEQ_BASE),
        reviewUnitUnderCoverageGapRootPayload: auditScopePayload({
          ...soleReviewUnit,
          parentUnitId: coverageGapRoot.unitId,
        }),
      };
    });
}

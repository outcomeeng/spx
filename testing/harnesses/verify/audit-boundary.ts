/**
 * Level-2 harness for audit runs at the real boundary: it records one sequence of valid and invalid
 * audit evidence on a file-scoped and on a changeset-scoped run, and reads back how each run projects,
 * so a test compares an in-memory repository with a real one. Every reading names the run token and
 * the changeset scope by placeholder, since those differ between the two repositories.
 *
 * @module harnesses/verify/audit-boundary
 */

import type { VerifyRenderReport } from "@/commands/verify/cli";
import { JOURNAL_RUN_STATE_STATUS } from "@/domains/journal/run-state";
import {
  type AuditPriorContextSelector,
  auditPriorContextSelectorForScopeUnit,
  type AuditScopeUnit,
  VERIFY_VERIFICATION_TYPE,
} from "@/domains/verify/verify";
import type { JsonValue } from "@/lib/agent-run-journal";
import { AUDIT_FIXTURE } from "@testing/fixtures/verify/audit";
import {
  arbitraryChangesetCoherenceScenario,
  arbitraryDefectAuditFinding,
  arbitraryInvalidAuditFinding,
  type ChangesetCoherenceScenario,
} from "@testing/generators/verify/audit";
import { sampleVerifyTestValue } from "@testing/generators/verify/verify";
import {
  readVerificationFixture,
  startVerificationFixtureRun,
  type VerificationFixtureRun,
} from "@testing/harnesses/verify/audit-fixtures";
import type { StartedRepositoryRun, VerifyFinishRepository } from "@testing/harnesses/verify/finish-repository";
import { sampleIdempotencyKey } from "@testing/harnesses/verify/payload-run";

const RUN_TOKEN_PLACEHOLDER = "<run-token>";
const SCOPE_PLACEHOLDER = "<changeset-scope>";

/** What one evidence append returned: its exit code and its output with run-specific values replaced. */
export interface AuditEvidenceOutcome {
  readonly exitCode: number;
  readonly output: string;
}

/** The audit evidence both repositories record: a coherence scenario, a valid finding, and an invalid one. */
export interface AuditBoundaryEvidence {
  readonly coherence: ChangesetCoherenceScenario;
  readonly defectFinding: JsonValue;
  readonly invalidFinding: JsonValue;
}

/** Draw the audit evidence one boundary comparison records in both repositories. */
export function sampleAuditBoundaryEvidence(): AuditBoundaryEvidence {
  return {
    coherence: sampleVerifyTestValue(arbitraryChangesetCoherenceScenario()),
    defectFinding: sampleVerifyTestValue(arbitraryDefectAuditFinding()) as unknown as JsonValue,
    invalidFinding: sampleVerifyTestValue(arbitraryInvalidAuditFinding()),
  };
}

function replaceAll(text: string, replacements: ReadonlyMap<string, string>): string {
  let result = text;
  for (const [value, placeholder] of replacements) {
    if (value.length > 0) result = result.split(value).join(placeholder);
  }
  return result;
}

function outcome(
  result: { readonly exitCode: number; readonly output: string },
  replacements: ReadonlyMap<string, string>,
): AuditEvidenceOutcome {
  return { exitCode: result.exitCode, output: replaceAll(result.output, replacements) };
}

function withUnitId(finding: JsonValue, unitId: string): JsonValue {
  return { ...(finding as Readonly<Record<string, JsonValue>>), unitId };
}

/**
 * Record on a started file-scoped run, in order: a scope payload missing its class, the root unit, three
 * invalid finding fixtures, a valid finding on the root, an invalid finding, an orphan unit, and the
 * child unit. Returns each append's outcome.
 */
export async function recordFileScopedAuditEvidence(
  run: VerificationFixtureRun,
  evidence: AuditBoundaryEvidence,
): Promise<readonly AuditEvidenceOutcome[]> {
  const root = await readVerificationFixture<AuditScopeUnit>(AUDIT_FIXTURE.ROOT);
  const results = [
    await run.appendScope(AUDIT_FIXTURE.MISSING_CLASS),
    await run.appendScope(AUDIT_FIXTURE.ROOT),
    await run.appendFinding(AUDIT_FIXTURE.MISSING_MESSAGE),
    await run.appendFinding(AUDIT_FIXTURE.UNKNOWN_UNIT),
    await run.appendFinding(AUDIT_FIXTURE.EMPTY_EVIDENCE),
    await run.appendFindingPayload(withUnitId(evidence.defectFinding, root.unitId)),
    await run.appendFindingPayload(evidence.invalidFinding),
    await run.appendScope(AUDIT_FIXTURE.ORPHAN),
    await run.appendScope(AUDIT_FIXTURE.CHILD),
  ];
  return results.map((result) => outcome(result, new Map([[run.runToken, RUN_TOKEN_PLACEHOLDER]])));
}

/** The coherence scenario's payload with its changeset subject replaced by the run's changeset scope. */
function onScope(payload: JsonValue, evidence: AuditBoundaryEvidence, scope: string): JsonValue {
  return JSON.parse(
    JSON.stringify(payload).split(JSON.stringify(evidence.coherence.scopeIdentity)).join(JSON.stringify(scope)),
  ) as JsonValue;
}

/**
 * Start a changeset-scoped audit run on `repository` and record on it, in order: a review unit before any
 * root, a root whose subject is not the run's scope, the coherence root, a second root, a review unit
 * under no recorded root, the first review unit, a valid finding on the root, and an invalid finding.
 * Returns the started run and each append's outcome.
 */
export async function recordChangesetAuditEvidence(
  repository: VerifyFinishRepository,
  evidence: AuditBoundaryEvidence,
): Promise<{ readonly run: StartedRepositoryRun; readonly outcomes: readonly AuditEvidenceOutcome[] }> {
  const run = await repository.startChangesetRun(VERIFY_VERIFICATION_TYPE.AUDIT, false);
  if (run.runToken === undefined) throw new Error(`audit boundary: changeset run did not start: ${run.started.output}`);
  const { coherence } = evidence;
  const rootUnitId = (coherence.rootPayload as Readonly<Record<string, JsonValue>>)["unitId"] as string;
  const scopePayloads = [
    coherence.reviewUnitFirstPayload,
    coherence.mismatchedSubjectRootPayload,
    coherence.rootPayload,
    coherence.lateRootPayload,
    coherence.unrootedReviewUnitPayload,
    ...coherence.reviewUnitPayloads.slice(0, 1),
  ];
  const results = [];
  for (const payload of scopePayloads) {
    results.push((await repository.appendScope(run, onScope(payload, evidence, run.scope))).appended);
  }
  results.push(
    await repository.appendFinding(run, withUnitId(evidence.defectFinding, rootUnitId), sampleIdempotencyKey()),
    await repository.appendFinding(run, evidence.invalidFinding, sampleIdempotencyKey()),
  );
  const replacements = new Map([[run.runToken, RUN_TOKEN_PLACEHOLDER], [run.scope, SCOPE_PLACEHOLDER]]);
  return { run, outcomes: results.map((result) => outcome(result, replacements)) };
}

/** The outcomes of the file-scoped and the changeset-scoped audit evidence one repository recorded. */
export interface AuditEvidenceOutcomes {
  readonly fileScoped: readonly AuditEvidenceOutcome[];
  readonly changeset: readonly AuditEvidenceOutcome[];
}

/** Record the file-scoped and then the changeset-scoped audit evidence, both in `repository`. */
export async function recordAuditEvidenceInRepository(
  repository: VerifyFinishRepository,
  evidence: AuditBoundaryEvidence,
): Promise<AuditEvidenceOutcomes> {
  return {
    fileScoped: await recordFileScopedAuditEvidence(await startVerificationFixtureRun(repository.binding), evidence),
    changeset: (await recordChangesetAuditEvidence(repository, evidence)).outcomes,
  };
}

/** How a finished audit run projects: its terminal status, its scope units, and the selector input of each unit. */
export interface AuditProjectionReading {
  readonly finished: AuditEvidenceOutcome;
  readonly terminalStatus: string | undefined;
  readonly scopeUnits: readonly AuditScopeUnit[];
  readonly selectors: readonly AuditPriorContextSelector[];
}

function projectionReading(
  finished: { readonly exitCode: number; readonly output: string },
  rendered: { readonly output: string },
  replacements: ReadonlyMap<string, string>,
): AuditProjectionReading {
  const render = JSON.parse(replaceAll(rendered.output, replacements)) as VerifyRenderReport;
  return {
    finished: outcome(finished, replacements),
    terminalStatus: render.terminalStatus,
    scopeUnits: render.auditScopeUnits,
    selectors: render.auditScopeUnits.map(auditPriorContextSelectorForScopeUnit),
  };
}

/** Finish a file-scoped run whose root and child are recorded as `approved`, and read its projection. */
export async function finishFileScopedAuditRun(run: VerificationFixtureRun): Promise<AuditProjectionReading> {
  await run.appendScope(AUDIT_FIXTURE.ROOT);
  await run.appendScope(AUDIT_FIXTURE.CHILD);
  const finished = await run.finish({ terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED });
  return projectionReading(finished, await run.render(), new Map([[run.runToken, RUN_TOKEN_PLACEHOLDER]]));
}

/** Record the coherence root and its first review unit on a changeset run, finish it `approved`, and read its projection. */
export async function finishChangesetAuditRun(
  repository: VerifyFinishRepository,
  evidence: AuditBoundaryEvidence,
): Promise<AuditProjectionReading> {
  const run = await repository.startChangesetRun(VERIFY_VERIFICATION_TYPE.AUDIT, false);
  if (run.runToken === undefined) throw new Error(`audit boundary: changeset run did not start: ${run.started.output}`);
  for (const payload of [evidence.coherence.rootPayload, ...evidence.coherence.reviewUnitPayloads.slice(0, 1)]) {
    await repository.appendScope(run, onScope(payload, evidence, run.scope));
  }
  const finished = await repository.finish(run, { terminalStatus: JOURNAL_RUN_STATE_STATUS.APPROVED });
  const replacements = new Map([[run.runToken, RUN_TOKEN_PLACEHOLDER], [run.scope, SCOPE_PLACEHOLDER]]);
  return projectionReading(finished, await repository.render(run), replacements);
}

/** The projections of a finished file-scoped and a finished changeset-scoped audit run of one repository. */
export interface AuditProjectionReadings {
  readonly fileScoped: AuditProjectionReading;
  readonly changeset: AuditProjectionReading;
}

/** Finish a file-scoped and then a changeset-scoped audit run, both in `repository`, and read their projections. */
export async function finishAuditRunsInRepository(
  repository: VerifyFinishRepository,
  evidence: AuditBoundaryEvidence,
): Promise<AuditProjectionReadings> {
  return {
    fileScoped: await finishFileScopedAuditRun(await startVerificationFixtureRun(repository.binding)),
    changeset: await finishChangesetAuditRun(repository, evidence),
  };
}

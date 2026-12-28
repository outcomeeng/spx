import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_CLAIM_SHAPE,
  NODE_STATUS_EVIDENCE_OUTCOME,
  NODE_STATUS_MALLEABILITY,
  type NodeStatusEvidenceOutcome,
  readNodeStatus,
  updateNodeStatus,
} from "@/lib/node-status";
import { SPEC_TREE_NODE_STATE, type SpecTreeNodeState } from "@/lib/spec-tree";
import {
  AUDIT_ONLY_STATE_CASE,
  type AuditOnlyStateCase,
  NODE_STATUS_TEST_GENERATOR,
} from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  currentMethodologyConfig,
  type PinnedNodeRepository,
  UNLINKED_SPEC_FIXTURE,
  withPinnedNodeRepository,
} from "@testing/harnesses/node-status/node-status";

/** Run `spx spec status --update` with the audit verdicts given for each slug, each reading `read`, and commit it. */
async function projectAudits(
  repository: PinnedNodeRepository,
  verdicts: Readonly<Record<string, NodeStatusEvidenceOutcome>>,
  read: readonly string[],
): Promise<SpecTreeNodeState | undefined> {
  await updateNodeStatus({
    ...repository.target,
    resolveOutcome: repository.passingOutcomes,
    resolveAttributedResults: repository.attributedResultsFor(verdicts, read),
  });
  await repository.commitAll();
  const written = readNodeStatus(join(repository.env.productDir, repository.nodePath), repository.env.files);
  return written?.shape === NODE_STATUS_CLAIM_SHAPE.CURRENT ? written.claim[NODE_STATUS_CLAIM_FIELD.STATE] : undefined;
}

/**
 * Commit a claim that never recorded `passing`, whose first row's entry reads `passed` and current and whose second
 * row's entry reads `passed` and pins the second subject, then commit an edit of that subject, so the second entry
 * is no longer current.
 */
async function commitStaleClaim(repository: PinnedNodeRepository): Promise<void> {
  const [firstRow = "", secondRow = ""] = repository.auditRuleSlugs;
  const [firstSubject = "", secondSubject = ""] = repository.subjectPaths;
  await repository.writeClaim({
    [NODE_STATUS_CLAIM_SECTION.AUDIT]: {
      [firstRow]: { ...repository.passedEntry([repository.specPath, firstSubject]), ...repository.attribution },
      [secondRow]: { ...repository.passedEntry([repository.specPath, secondSubject]), ...repository.attribution },
    },
  });
  await repository.commitAll();
  await repository.editSubject(1);
  await repository.commitAll();
}

/** Bring the repository to the case's `audit` entries and claim history; return the State `--update` recorded. */
async function arrange(
  repository: PinnedNodeRepository,
  caseSlug: AuditOnlyStateCase,
): Promise<SpecTreeNodeState | undefined> {
  const [firstRow = "", secondRow = ""] = repository.auditRuleSlugs;
  const [firstSubject = ""] = repository.subjectPaths;
  const { PASSED, FAILED } = NODE_STATUS_EVIDENCE_OUTCOME;
  const read = [repository.specPath, firstSubject];
  switch (caseSlug) {
    case AUDIT_ONLY_STATE_CASE.ALL_PASSED:
      return projectAudits(repository, { [firstRow]: PASSED, [secondRow]: PASSED }, read);
    case AUDIT_ONLY_STATE_CASE.ONE_NOT_RUN:
      return projectAudits(repository, { [firstRow]: PASSED }, read);
    case AUDIT_ONLY_STATE_CASE.ONE_FAILED:
      return projectAudits(repository, { [firstRow]: PASSED, [secondRow]: FAILED }, read);
    case AUDIT_ONLY_STATE_CASE.ONE_STALE:
      await commitStaleClaim(repository);
      return projectAudits(repository, { [firstRow]: PASSED }, read);
    default:
      await projectAudits(repository, { [firstRow]: PASSED, [secondRow]: PASSED }, read);
      return projectAudits(repository, { [firstRow]: PASSED, [secondRow]: FAILED }, read);
  }
}

describe.each([
  {
    malleability: NODE_STATUS_MALLEABILITY.VERIFICATION,
    auditOnlySpec: UNLINKED_SPEC_FIXTURE.AUDIT_ONLY_VERIFICATION_MALLEABLE,
    plainTestSpec: UNLINKED_SPEC_FIXTURE.PLAIN_TEST_AND_AUDIT_VERIFICATION_MALLEABLE,
  },
  {
    malleability: NODE_STATUS_MALLEABILITY.IMPLEMENTATION,
    auditOnlySpec: UNLINKED_SPEC_FIXTURE.AUDIT_ONLY,
    plainTestSpec: UNLINKED_SPEC_FIXTURE.PLAIN_TEST_AND_AUDIT,
  },
])("audit-only-state at $malleability", ({ auditOnlySpec, plainTestSpec }) => {
  it.each([
    { caseSlug: AUDIT_ONLY_STATE_CASE.ALL_PASSED, state: SPEC_TREE_NODE_STATE.PASSING },
    { caseSlug: AUDIT_ONLY_STATE_CASE.ONE_NOT_RUN, state: SPEC_TREE_NODE_STATE.SPECIFIED },
    { caseSlug: AUDIT_ONLY_STATE_CASE.ONE_FAILED, state: SPEC_TREE_NODE_STATE.SPECIFIED },
    { caseSlug: AUDIT_ONLY_STATE_CASE.ONE_STALE, state: SPEC_TREE_NODE_STATE.SPECIFIED },
    { caseSlug: AUDIT_ONLY_STATE_CASE.REGRESSED, state: SPEC_TREE_NODE_STATE.FAILING },
  ])(
    "$caseSlug: `--update` and `spx spec status` resolve the State from the audit entries alone",
    async ({ caseSlug, state }) => {
      const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
      await withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
        expect(repository.testPaths).toEqual([]);

        const recorded = await arrange(repository, caseSlug);

        expect(recorded).toBe(state);
        expect(await repository.readState()).toBe(state);
      }, auditOnlySpec);
    },
  );

  it.each([
    { history: SPEC_TREE_NODE_STATE.PASSING, failAfterPassing: false },
    { history: SPEC_TREE_NODE_STATE.FAILING, failAfterPassing: true },
  ])(
    "all-passed: after an earlier claim recorded `$history`, an update where every row passes resolves `passing`",
    async ({ failAfterPassing }) => {
      const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
      await withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
        const [firstRow = "", secondRow = ""] = repository.auditRuleSlugs;
        const [firstSubject = ""] = repository.subjectPaths;
        const { PASSED, FAILED } = NODE_STATUS_EVIDENCE_OUTCOME;
        const read = [repository.specPath, firstSubject];

        expect(await projectAudits(repository, { [firstRow]: PASSED, [secondRow]: PASSED }, read)).toBe(
          SPEC_TREE_NODE_STATE.PASSING,
        );
        if (failAfterPassing) {
          expect(await projectAudits(repository, { [firstRow]: PASSED, [secondRow]: FAILED }, read)).toBe(
            SPEC_TREE_NODE_STATE.FAILING,
          );
        } else {
          await repository.editSubject(0);
          await repository.commitAll();
        }

        const recorded = await projectAudits(repository, { [firstRow]: PASSED, [secondRow]: PASSED }, read);

        expect(recorded).toBe(SPEC_TREE_NODE_STATE.PASSING);
        expect(await repository.readState()).toBe(SPEC_TREE_NODE_STATE.PASSING);
      }, auditOnlySpec);
    },
  );

  it(
    "regressed boundary: after `passing` was recorded and the spec later changed, a failing row resolves `specified`",
    async () => {
      const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
      await withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
        const [firstRow = "", secondRow = ""] = repository.auditRuleSlugs;
        const [firstSubject = ""] = repository.subjectPaths;
        const { PASSED, FAILED } = NODE_STATUS_EVIDENCE_OUTCOME;
        const read = [repository.specPath, firstSubject];

        expect(await projectAudits(repository, { [firstRow]: PASSED, [secondRow]: PASSED }, read)).toBe(
          SPEC_TREE_NODE_STATE.PASSING,
        );
        await repository.editSpecText();
        await repository.commitAll();
        expect(await repository.readState()).toBe(SPEC_TREE_NODE_STATE.SPECIFIED);

        const recorded = await projectAudits(repository, { [firstRow]: PASSED, [secondRow]: FAILED }, read);

        expect(recorded).toBe(SPEC_TREE_NODE_STATE.SPECIFIED);
        expect(await repository.readState()).toBe(SPEC_TREE_NODE_STATE.SPECIFIED);
      }, auditOnlySpec);
    },
  );

  it(
    "one-stale: `spx spec status` reads the committed stale `passed` entry as `specified` before any `--update`",
    async () => {
      const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
      await withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
        await commitStaleClaim(repository);

        expect(await repository.readState()).toBe(SPEC_TREE_NODE_STATE.SPECIFIED);
      }, auditOnlySpec);
    },
  );

  it(
    "a node whose plain Test row links no test beside passed Audit rows stays `declared`",
    async () => {
      const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
      await withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
        const [firstRow = "", secondRow = ""] = repository.auditRuleSlugs;
        const [firstSubject = ""] = repository.subjectPaths;
        const { PASSED } = NODE_STATUS_EVIDENCE_OUTCOME;
        expect(repository.testPaths).toEqual([]);

        const recorded = await projectAudits(
          repository,
          { [firstRow]: PASSED, [secondRow]: PASSED },
          [repository.specPath, firstSubject],
        );

        expect(recorded).toBe(SPEC_TREE_NODE_STATE.DECLARED);
        expect(await repository.readState()).toBe(SPEC_TREE_NODE_STATE.DECLARED);
      }, plainTestSpec);
    },
  );
});

describe("a node outside audit-only-state", () => {
  it.each([
    UNLINKED_SPEC_FIXTURE.PLAIN_AUDIT_TAG,
    UNLINKED_SPEC_FIXTURE.UNTAGGED_ASSERTION,
    UNLINKED_SPEC_FIXTURE.UNSLUGGED_AUDIT_ROW,
  ])(
    "a node whose spec holds an Assertion without an audit entry beside passed Audit rows stays `declared`: $name",
    async (specFixture) => {
      const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
      await withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
        const [firstRow = "", secondRow = ""] = repository.auditRuleSlugs;
        const [firstSubject = ""] = repository.subjectPaths;
        const { PASSED } = NODE_STATUS_EVIDENCE_OUTCOME;

        const recorded = await projectAudits(
          repository,
          { [firstRow]: PASSED, [secondRow]: PASSED },
          [repository.specPath, firstSubject],
        );

        expect(recorded).toBe(SPEC_TREE_NODE_STATE.DECLARED);
        expect(await repository.readState()).toBe(SPEC_TREE_NODE_STATE.DECLARED);
      }, specFixture);
    },
  );
});

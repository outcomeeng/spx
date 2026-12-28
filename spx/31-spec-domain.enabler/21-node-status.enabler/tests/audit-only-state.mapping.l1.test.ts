import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_CLAIM_SHAPE,
  NODE_STATUS_EVIDENCE_OUTCOME,
  type NodeStatusEvidenceOutcome,
  readNodeStatus,
  updateNodeStatus,
} from "@/lib/node-status";
import { SPEC_TREE_NODE_STATE, type SpecTreeNodeState } from "@/lib/spec-tree";
import { NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  currentMethodologyConfig,
  type PinnedNodeRepository,
  UNLINKED_SPEC_FIXTURE,
  withPinnedNodeRepository,
} from "@testing/harnesses/node-status/node-status";

const AUDIT_ONLY_STATE_CASE = {
  ALL_PASSED: "all-passed",
  ONE_NOT_RUN: "one-not-run",
  ONE_FAILED: "one-failed",
  ONE_STALE: "one-stale",
  REGRESSED: "regressed",
} as const;

type AuditOnlyStateCase = (typeof AUDIT_ONLY_STATE_CASE)[keyof typeof AUDIT_ONLY_STATE_CASE];

/** The Mapping table's State, the same at `verification` and `implementation`. */
const EXPECTED_STATE: Readonly<Record<AuditOnlyStateCase, SpecTreeNodeState>> = {
  [AUDIT_ONLY_STATE_CASE.ALL_PASSED]: SPEC_TREE_NODE_STATE.PASSING,
  [AUDIT_ONLY_STATE_CASE.ONE_NOT_RUN]: SPEC_TREE_NODE_STATE.SPECIFIED,
  [AUDIT_ONLY_STATE_CASE.ONE_FAILED]: SPEC_TREE_NODE_STATE.SPECIFIED,
  [AUDIT_ONLY_STATE_CASE.ONE_STALE]: SPEC_TREE_NODE_STATE.SPECIFIED,
  [AUDIT_ONLY_STATE_CASE.REGRESSED]: SPEC_TREE_NODE_STATE.FAILING,
};

const MALLEABILITY_COLUMNS = [
  { column: "verification", specFixture: UNLINKED_SPEC_FIXTURE.AUDIT_ONLY_VERIFICATION_MALLEABLE },
  { column: "implementation", specFixture: UNLINKED_SPEC_FIXTURE.AUDIT_ONLY },
] as const;

/** Specs outside the Mapping's set: the Audit-only spec's rows beside a plain Test row that links no test. */
const PLAIN_TEST_AND_AUDIT_COLUMNS = [
  { column: "verification", specFixture: UNLINKED_SPEC_FIXTURE.PLAIN_TEST_AND_AUDIT_VERIFICATION_MALLEABLE },
  { column: "implementation", specFixture: UNLINKED_SPEC_FIXTURE.PLAIN_TEST_AND_AUDIT },
] as const;

/** Specs outside the Mapping's set: the Audit-only spec's rows beside one Assertion that takes no `audit` entry. */
const UNKEYED_ASSERTION_SPECS = [
  UNLINKED_SPEC_FIXTURE.PLAIN_AUDIT_TAG,
  UNLINKED_SPEC_FIXTURE.UNTAGGED_ASSERTION,
  UNLINKED_SPEC_FIXTURE.UNSLUGGED_AUDIT_ROW,
] as const;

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

describe("audit-only-state", () => {
  it.each(
    Object.values(AUDIT_ONLY_STATE_CASE).flatMap((caseSlug) =>
      MALLEABILITY_COLUMNS.map(({ column, specFixture }) => [caseSlug, column, specFixture] as const)
    ),
  )(
    "%s at %s: `--update` and `spx spec status` resolve the State from the audit entries alone",
    async (caseSlug, _column, specFixture) => {
      const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
      await withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
        expect(repository.testPaths).toEqual([]);

        const recorded = await arrange(repository, caseSlug);

        expect(recorded).toBe(EXPECTED_STATE[caseSlug]);
        expect(await repository.readState()).toBe(EXPECTED_STATE[caseSlug]);
      }, specFixture);
    },
  );

  it.each(MALLEABILITY_COLUMNS)(
    "one-stale at $column: `spx spec status` reads the committed stale `passed` entry as `specified` before any `--update`",
    async ({ specFixture }) => {
      const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
      await withPinnedNodeRepository(fixture, currentMethodologyConfig(), async (repository) => {
        await commitStaleClaim(repository);

        expect(await repository.readState()).toBe(EXPECTED_STATE[AUDIT_ONLY_STATE_CASE.ONE_STALE]);
      }, specFixture);
    },
  );

  it.each(PLAIN_TEST_AND_AUDIT_COLUMNS)(
    "a node whose plain Test row links no test beside passed Audit rows stays `declared` at $column",
    async ({ specFixture }) => {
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
      }, specFixture);
    },
  );

  it.each(UNKEYED_ASSERTION_SPECS)(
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

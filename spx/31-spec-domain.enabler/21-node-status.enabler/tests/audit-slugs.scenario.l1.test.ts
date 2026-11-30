import { describe, expect, it } from "vitest";

import { NODE_STATUS_CLAIM_FIELD, NODE_STATUS_CLAIM_SECTION, NODE_STATUS_CLAIM_SHAPE } from "@/lib/node-status";
import { SPEC_TREE_METHODOLOGY_LINE, SPEC_TREE_NODE_STATE } from "@/lib/spec-tree";
import {
  TAG_OUTSIDE_ASSERTION_SLUGS,
  TAG_OUTSIDE_ASSERTION_SPEC,
} from "@testing/fixtures/node-status/audit-slug-cases";
import { NODE_STATUS_TEST_GENERATOR, SOURCE_GRAMMAR_AUDIT_FORM } from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  FIXTURE_SPEC_FILE_FORM,
  withFixtureSpecRepository,
  withSourceGrammarNodeRepository,
} from "@testing/harnesses/node-status/node-status";
import { PROPERTY_L1_TEST_ENVELOPE_TIMEOUT_MS } from "@testing/harnesses/property/property";

/** A declaration of 4.0 migrating from 3.2, as both Scenarios state. */
function declarationMigratingFromThreeTwo() {
  return {
    version: sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.methodologyVersion(NODE_STATUS_CLAIM_SHAPE.CURRENT)),
    migratingFrom: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
  };
}

describe("audit slugs", () => {
  it(
    "tag-outside-assertion: the claim keys only the audit tag that closes an Assertions row",
    async () => {
      const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
      await withFixtureSpecRepository(
        fixture,
        declarationMigratingFromThreeTwo(),
        {
          facts: TAG_OUTSIDE_ASSERTION_SPEC,
          auditRuleSlugs: [TAG_OUTSIDE_ASSERTION_SLUGS.tagged],
          fileForm: FIXTURE_SPEC_FILE_FORM.PRIOR,
        },
        async (repository) => {
          const claim = await repository.project();

          expect(Object.keys(claim[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.AUDIT] ?? {}))
            .toEqual([TAG_OUTSIDE_ASSERTION_SLUGS.tagged]);
        },
      );
    },
    PROPERTY_L1_TEST_ENVELOPE_TIMEOUT_MS,
  );

  it(
    "source-node-without-evidence-audit: a claim with passing tests and no evidence entry does not read passing",
    async () => {
      const node = sampleGeneratedValue(
        NODE_STATUS_TEST_GENERATOR.sourceGrammarNode({
          auditForm: SOURCE_GRAMMAR_AUDIT_FORM.NONE,
          malleability: undefined,
        }),
      );
      await withSourceGrammarNodeRepository(node, declarationMigratingFromThreeTwo(), async (repository) => {
        await repository.writeClaim(repository.passedTestClaim(0), SPEC_TREE_NODE_STATE.PASSING);
        await repository.commitAll();

        expect(await repository.readState()).not.toBe(SPEC_TREE_NODE_STATE.PASSING);
      });
    },
    PROPERTY_L1_TEST_ENVELOPE_TIMEOUT_MS,
  );
});

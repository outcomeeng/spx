import { describe, expect, it } from "vitest";

import {
  NODE_STATUS_CLAIM_FIELD,
  NODE_STATUS_CLAIM_SECTION,
  NODE_STATUS_EVIDENCE_OUTCOME,
  NODE_STATUS_MALLEABILITY,
} from "@/lib/node-status";
import { SPEC_TREE_NODE_STATE } from "@/lib/spec-tree";
import { NODE_STATUS_TEST_GENERATOR, SOURCE_GRAMMAR_AUDIT_FORM } from "@testing/generators/node-status/node-status";
import { withSourceGrammarNodeRepository } from "@testing/harnesses/node-status/node-status";
import {
  assertProperty,
  PROPERTY_CLASSIFICATION,
  propertyTestEnvelopeTimeoutMs,
} from "@testing/harnesses/property/property";

const PATHLESS_FORMS: ReadonlySet<string> = new Set([
  SOURCE_GRAMMAR_AUDIT_FORM.PATHLESS_REVIEW,
  SOURCE_GRAMMAR_AUDIT_FORM.PATHLESS_AUDIT,
]);

describe("source-grammar State", () => {
  it(
    "source-grammar-target-rule: `--update` and `spx spec status` derive the State the 4.0 rule gives against the declared Malleability",
    async () => {
      await assertProperty(
        NODE_STATUS_TEST_GENERATOR.sourceGrammarProjection(),
        async ({ node, declaration, verdicts }) => {
          // The 4.0 rule, measured against the declared Malleability, an absent field meaning `implementation`.
          const malleability = node.facts.malleability ?? NODE_STATUS_MALLEABILITY.IMPLEMENTATION;
          const keyedAuditsPass = node.facts.auditForm !== SOURCE_GRAMMAR_AUDIT_FORM.LINKED_TAG
            || verdicts.audit === NODE_STATUS_EVIDENCE_OUTCOME.PASSED;
          const unkeyedAuditRequired = PATHLESS_FORMS.has(node.facts.auditForm)
            && malleability !== NODE_STATUS_MALLEABILITY.SPEC;
          const evidenceAuditPasses = malleability !== NODE_STATUS_MALLEABILITY.IMPLEMENTATION
            || verdicts.evidence === NODE_STATUS_EVIDENCE_OUTCOME.PASSED;
          const expected = keyedAuditsPass && !unkeyedAuditRequired && evidenceAuditPasses
            ? SPEC_TREE_NODE_STATE.PASSING
            : SPEC_TREE_NODE_STATE.SPECIFIED;

          await withSourceGrammarNodeRepository(node, declaration, async (repository) => {
            const claim = await repository.projectWith(verdicts);

            expect(claim[NODE_STATUS_CLAIM_FIELD.MALLEABILITY]).toBe(malleability);
            expect(claim[NODE_STATUS_CLAIM_FIELD.STATE]).toBe(expected);
            expect(await repository.readState()).toBe(expected);
          });
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
    },
    propertyTestEnvelopeTimeoutMs(PROPERTY_CLASSIFICATION.SMALL_L1),
  );

  it(
    "pathless-tag-keys-nothing: a pathless audit or review tag keys no entry and holds the node short of passing above `spec`",
    async () => {
      await assertProperty(
        NODE_STATUS_TEST_GENERATOR.pathlessSourceGrammarNode(),
        async ({ node, declaration }) => {
          await withSourceGrammarNodeRepository(
            node,
            declaration,
            async (repository) => {
              const claim = await repository.project();
              const state = await repository.readState();

              expect(
                Object.keys(claim[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.AUDIT] ?? {}),
              ).toEqual([]);
              if (node.facts.malleability === NODE_STATUS_MALLEABILITY.SPEC) {
                expect(claim[NODE_STATUS_CLAIM_FIELD.STATE]).toBe(SPEC_TREE_NODE_STATE.PASSING);
                expect(state).toBe(SPEC_TREE_NODE_STATE.PASSING);
              } else {
                expect(claim[NODE_STATUS_CLAIM_FIELD.STATE]).not.toBe(SPEC_TREE_NODE_STATE.PASSING);
                expect(state).not.toBe(SPEC_TREE_NODE_STATE.PASSING);
              }
            },
          );
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
    },
    propertyTestEnvelopeTimeoutMs(PROPERTY_CLASSIFICATION.SMALL_L1),
  );
});

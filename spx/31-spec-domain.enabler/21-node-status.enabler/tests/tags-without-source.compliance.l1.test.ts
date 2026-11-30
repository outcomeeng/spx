import { describe, expect, it } from "vitest";

import { NODE_STATUS_CLAIM_FIELD, NODE_STATUS_CLAIM_SECTION, type NodeStatusClaim } from "@/lib/node-status";
import { NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import {
  FIXTURE_SPEC_FILE_FORM,
  taggedComplianceGroup,
  unreadAuditTag,
  withFixtureSpecRepository,
} from "@testing/harnesses/node-status/node-status";
import {
  assertProperty,
  PROPERTY_CLASSIFICATION,
  propertyTestEnvelopeTimeoutMs,
} from "@testing/harnesses/property/property";

function auditKeys(claim: NodeStatusClaim): readonly string[] {
  return Object.keys(claim[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.AUDIT] ?? {});
}

describe("tags without the source grammar", () => {
  it(
    "tags-unread-without-source: a linked, slugged or pathless tag keys no entry and leaves the State the untagged node derives",
    async () => {
      await assertProperty(
        NODE_STATUS_TEST_GENERATOR.unreadTagCase(),
        async ({ node, declaration, malleability, tagForm, ruleSlug }) => {
          const observe = async (tagged: boolean) => {
            let observed: { readonly claim: NodeStatusClaim; readonly state: string | undefined } | undefined;
            await withFixtureSpecRepository(
              node,
              declaration,
              {
                facts: {
                  malleability,
                  groups: tagged ? [taggedComplianceGroup(unreadAuditTag(tagForm, ruleSlug))] : [],
                },
                auditRuleSlugs: [],
                fileForm: FIXTURE_SPEC_FILE_FORM.CANONICAL,
              },
              async (repository) => {
                const claim = await repository.project();
                observed = { claim, state: await repository.readState() };
              },
            );
            if (observed === undefined) throw new Error("The fixture repository yielded no observation");
            return observed;
          };

          const tagged = await observe(true);
          const untagged = await observe(false);

          expect(auditKeys(tagged.claim)).toEqual([]);
          expect(tagged.claim[NODE_STATUS_CLAIM_FIELD.STATE]).toBe(untagged.claim[NODE_STATUS_CLAIM_FIELD.STATE]);
          expect(tagged.state).toBe(untagged.state);
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
    },
    propertyTestEnvelopeTimeoutMs(PROPERTY_CLASSIFICATION.SMALL_L1),
  );
});

import { describe, expect, it } from "vitest";

import { NODE_STATUS_CLAIM_FIELD, NODE_STATUS_CLAIM_SECTION, NODE_STATUS_CLAIM_SHAPE } from "@/lib/node-status";
import { SPEC_TREE_METHODOLOGY_LINE } from "@/lib/spec-tree";
import {
  AUDIT_ENTRY_KEY_CASE,
  AUDIT_ENTRY_KEY_GROUPS,
  AUDIT_ENTRY_KEY_RULE_SLUG,
  type AuditEntryKeyCase,
} from "@testing/fixtures/node-status/audit-slug-cases";
import { NODE_STATUS_TEST_GENERATOR } from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { FIXTURE_SPEC_FILE_FORM, withFixtureSpecRepository } from "@testing/harnesses/node-status/node-status";
import { PROPERTY_L1_TEST_ENVELOPE_TIMEOUT_MS } from "@testing/harnesses/property/property";

/** The `audit` entry keys each case of the Mapping table names. */
const EXPECTED_AUDIT_KEYS: Readonly<Record<AuditEntryKeyCase, readonly string[]>> = {
  [AUDIT_ENTRY_KEY_CASE.AUDIT_ROW]: [AUDIT_ENTRY_KEY_RULE_SLUG],
  [AUDIT_ENTRY_KEY_CASE.LINKED_AUDIT_TAG]: [AUDIT_ENTRY_KEY_RULE_SLUG],
  [AUDIT_ENTRY_KEY_CASE.SLUGGED_AUDIT_TAG]: [AUDIT_ENTRY_KEY_RULE_SLUG],
  [AUDIT_ENTRY_KEY_CASE.TEST_ROW]: [],
  [AUDIT_ENTRY_KEY_CASE.UNSLUGGED_AUDIT_ROW]: [],
  [AUDIT_ENTRY_KEY_CASE.PATHLESS_TAG]: [],
};

const FILE_FORMS = Object.values(FIXTURE_SPEC_FILE_FORM);

describe("audit-entry-key", () => {
  it.each(Object.values(AUDIT_ENTRY_KEY_CASE))(
    "%s: writes the audit entries the row keys, in either spec file form",
    async (caseSlug) => {
      const declaration = {
        version: sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.methodologyVersion(NODE_STATUS_CLAIM_SHAPE.CURRENT)),
        migratingFrom: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
      };
      for (const fileForm of FILE_FORMS) {
        const fixture = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.pinnedNode());
        await withFixtureSpecRepository(
          fixture,
          declaration,
          {
            facts: { malleability: undefined, groups: [AUDIT_ENTRY_KEY_GROUPS[caseSlug]] },
            auditRuleSlugs: EXPECTED_AUDIT_KEYS[caseSlug],
            fileForm,
          },
          async (repository) => {
            const claim = await repository.project();

            const auditEntries = claim[NODE_STATUS_CLAIM_FIELD.VERIFICATION][NODE_STATUS_CLAIM_SECTION.AUDIT] ?? {};
            expect(Object.keys(auditEntries), fileForm).toEqual(EXPECTED_AUDIT_KEYS[caseSlug]);
          },
        );
      }
    },
    2 * PROPERTY_L1_TEST_ENVELOPE_TIMEOUT_MS,
  );
});

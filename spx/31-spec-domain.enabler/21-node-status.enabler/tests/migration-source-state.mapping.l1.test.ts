import { describe, expect, it } from "vitest";

import { NODE_STATUS_CLAIM_FIELD, NODE_STATUS_MALLEABILITY } from "@/lib/node-status";
import { SPEC_TREE_NODE_STATE, type SpecTreeNodeState } from "@/lib/spec-tree";
import {
  enumerateSourceGrammarNodeFacts,
  NODE_STATUS_TEST_GENERATOR,
  SOURCE_GRAMMAR_AUDIT_FORM,
  type SourceGrammarAuditForm,
  type SourceGrammarNodeFacts,
} from "@testing/generators/node-status/node-status";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { withSourceGrammarNodeRepository } from "@testing/harnesses/node-status/node-status";
import { PROPERTY_L1_TEST_ENVELOPE_TIMEOUT_MS } from "@testing/harnesses/property/property";

const NONE_DECLARED = "none declared";
type DeclaredColumn = NonNullable<SourceGrammarNodeFacts["malleability"]> | typeof NONE_DECLARED;

const { PASSING, SPECIFIED } = SPEC_TREE_NODE_STATE;

/** The Mapping table: the State of each audit-tag form under each declared Malleability, none declared included. */
const EXPECTED_STATE: Readonly<Record<SourceGrammarAuditForm, Readonly<Record<DeclaredColumn, SpecTreeNodeState>>>> = {
  [SOURCE_GRAMMAR_AUDIT_FORM.NONE]: {
    [NODE_STATUS_MALLEABILITY.SPEC]: PASSING,
    [NODE_STATUS_MALLEABILITY.VERIFICATION]: PASSING,
    [NODE_STATUS_MALLEABILITY.IMPLEMENTATION]: PASSING,
    [NONE_DECLARED]: PASSING,
  },
  [SOURCE_GRAMMAR_AUDIT_FORM.LINKED_TAG]: {
    [NODE_STATUS_MALLEABILITY.SPEC]: PASSING,
    [NODE_STATUS_MALLEABILITY.VERIFICATION]: PASSING,
    [NODE_STATUS_MALLEABILITY.IMPLEMENTATION]: PASSING,
    [NONE_DECLARED]: PASSING,
  },
  [SOURCE_GRAMMAR_AUDIT_FORM.PATHLESS_REVIEW]: {
    [NODE_STATUS_MALLEABILITY.SPEC]: PASSING,
    [NODE_STATUS_MALLEABILITY.VERIFICATION]: SPECIFIED,
    [NODE_STATUS_MALLEABILITY.IMPLEMENTATION]: SPECIFIED,
    [NONE_DECLARED]: SPECIFIED,
  },
  [SOURCE_GRAMMAR_AUDIT_FORM.PATHLESS_AUDIT]: {
    [NODE_STATUS_MALLEABILITY.SPEC]: PASSING,
    [NODE_STATUS_MALLEABILITY.VERIFICATION]: SPECIFIED,
    [NODE_STATUS_MALLEABILITY.IMPLEMENTATION]: SPECIFIED,
    [NONE_DECLARED]: SPECIFIED,
  },
};

describe("migration-source-state", () => {
  it.each(
    enumerateSourceGrammarNodeFacts().map((facts) => {
      const column: DeclaredColumn = facts.malleability ?? NONE_DECLARED;
      return [facts.auditForm, column, facts] as const;
    }),
  )(
    "%s at %s: `--update` and `spx spec status` derive the State the 4.0 rule gives",
    async (auditForm, column, facts) => {
      const node = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.sourceGrammarNode(facts));
      const declaration = sampleGeneratedValue(NODE_STATUS_TEST_GENERATOR.migratingDeclaration());
      await withSourceGrammarNodeRepository(node, declaration, async (repository) => {
        const claim = await repository.project();

        expect(claim[NODE_STATUS_CLAIM_FIELD.STATE]).toBe(EXPECTED_STATE[auditForm][column]);
        expect(await repository.readState()).toBe(EXPECTED_STATE[auditForm][column]);
      });
    },
    PROPERTY_L1_TEST_ENVELOPE_TIMEOUT_MS,
  );
});

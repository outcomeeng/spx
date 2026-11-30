/**
 * The rows the audit-slug evidence of node status materializes: one fixture spec group per audit-entry-key case,
 * and the spec of the scenario whose audit tags stand inside and outside the Assertions section.
 *
 * @module testing/fixtures/node-status/audit-slug-cases
 */
import { NODE_STATUS_MALLEABILITY } from "@/lib/node-status";
import { SOURCE_GRAMMAR_AUDIT_FORM } from "@testing/generators/node-status/node-status";
import {
  type FixtureSpecFacts,
  type FixtureSpecGroup,
  linkedAuditTag,
  sluggedAuditTag,
  sourceGrammarAuditTag,
} from "@testing/harnesses/node-status/node-status";

const RULE_SLUG = "recovery-message";
const TAGGED_ROW_TEXT = "- ALWAYS: the message names the line";
const COMPLIANCE_HEADING = "### Compliance";
const PATHLESS_AUDIT_TAG = sourceGrammarAuditTag(SOURCE_GRAMMAR_AUDIT_FORM.PATHLESS_AUDIT, RULE_SLUG) ?? "";

/** The case slugs of the audit-entry-key Mapping. */
export const AUDIT_ENTRY_KEY_CASE = {
  AUDIT_ROW: "audit-row",
  LINKED_AUDIT_TAG: "linked-audit-tag",
  SLUGGED_AUDIT_TAG: "slugged-audit-tag",
  TEST_ROW: "test-row",
  UNSLUGGED_AUDIT_ROW: "unslugged-audit-row",
  PATHLESS_TAG: "pathless-tag",
} as const;

export type AuditEntryKeyCase = (typeof AUDIT_ENTRY_KEY_CASE)[keyof typeof AUDIT_ENTRY_KEY_CASE];

/** The rule slug the keyed rows of the audit-entry-key Mapping name. */
export const AUDIT_ENTRY_KEY_RULE_SLUG = RULE_SLUG;

/** The group each audit-entry-key case adds to its node's spec: its heading and its one row. */
export const AUDIT_ENTRY_KEY_GROUPS: Readonly<Record<AuditEntryKeyCase, FixtureSpecGroup>> = {
  [AUDIT_ENTRY_KEY_CASE.AUDIT_ROW]: {
    heading: "### Audit: messages",
    rows: [`- ${RULE_SLUG}: ALWAYS: the message names the line.`],
  },
  [AUDIT_ENTRY_KEY_CASE.LINKED_AUDIT_TAG]: {
    heading: COMPLIANCE_HEADING,
    rows: [`${TAGGED_ROW_TEXT} (${linkedAuditTag(RULE_SLUG)})`],
  },
  [AUDIT_ENTRY_KEY_CASE.SLUGGED_AUDIT_TAG]: {
    heading: COMPLIANCE_HEADING,
    rows: [`${TAGGED_ROW_TEXT} (${sluggedAuditTag(RULE_SLUG)})`],
  },
  [AUDIT_ENTRY_KEY_CASE.TEST_ROW]: {
    heading: "### Test.Compliance: capture",
    rows: ["- line-verbatim: NEVER: a task drops a character."],
  },
  [AUDIT_ENTRY_KEY_CASE.UNSLUGGED_AUDIT_ROW]: {
    heading: "### Audit",
    rows: [`${TAGGED_ROW_TEXT}.`],
  },
  [AUDIT_ENTRY_KEY_CASE.PATHLESS_TAG]: {
    heading: COMPLIANCE_HEADING,
    rows: [`${TAGGED_ROW_TEXT} (${PATHLESS_AUDIT_TAG})`],
  },
};

/** The slugs the tag-outside-assertion scenario names: the tagged row's, the code span's, and the stray paragraph's. */
export const TAG_OUTSIDE_ASSERTION_SLUGS = {
  tagged: RULE_SLUG,
  quoted: "quoted-rule",
  stray: "stray-rule",
} as const;

/**
 * The spec of the tag-outside-assertion scenario: at `implementation`, one Assertions row closed by an audit tag of
 * the tagged slug, one row quoting an audit tag of the quoted slug in a code span, and a paragraph after the
 * Assertions section holding an audit tag of the stray slug.
 */
export const TAG_OUTSIDE_ASSERTION_SPEC: FixtureSpecFacts = {
  malleability: NODE_STATUS_MALLEABILITY.IMPLEMENTATION,
  groups: [
    {
      heading: COMPLIANCE_HEADING,
      rows: [
        `${TAGGED_ROW_TEXT} (${sluggedAuditTag(TAG_OUTSIDE_ASSERTION_SLUGS.tagged)})`,
        `- ALWAYS: a row may quote \`${sluggedAuditTag(TAG_OUTSIDE_ASSERTION_SLUGS.quoted)}\` as text`,
      ],
    },
  ],
  trailing: [
    "## Notes",
    "",
    `A paragraph after the Assertions section mentions ${sluggedAuditTag(TAG_OUTSIDE_ASSERTION_SLUGS.stray)}.`,
  ],
};

/**
 * Cases for the leading-slug reader, the 4.0 row references, and the slug errors markdown
 * validation reports, each stated by the spec tables that declare them.
 *
 * @module generators/spec-tree/leading-slug
 */

import {
  SPEC_TREE_EVIDENCE_KEY_KIND,
  SPEC_TREE_EVIDENCE_TARGET,
  SPEC_TREE_LEADING_SLUG_KIND,
  SPEC_TREE_METHODOLOGY_LINE,
  SPEC_TREE_VERIFICATION_TYPE,
  type SpecTreeEvidenceReference,
  type SpecTreeLeadingSlugKind,
  type SpecTreeMethodologyDeclaration,
} from "@/lib/spec-tree";

/** A declaration that selects only the 3.x grammar. */
export const THREE_X_ONLY_DECLARATION: SpecTreeMethodologyDeclaration = {
  version: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
};

/** A declaration that selects only the 4.0 grammar. */
export const FOUR_ZERO_ONLY_DECLARATION: SpecTreeMethodologyDeclaration = {
  version: SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO,
};

/** A declaration that selects the 4.0 grammar while migrating from the 3.2 line, which selects both grammars. */
export const FOUR_ZERO_MIGRATING_DECLARATION: SpecTreeMethodologyDeclaration = {
  version: SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO,
  migratingFrom: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
};

const FENCE = "```";
const TILDE_FENCE = "~~~";

/** One `leading-slug` case: the lines a file holds, the line the case reads, and the token it opens. */
export type LeadingSlugCase = {
  readonly label: string;
  readonly lines: readonly string[];
  /** The 1-based line of `lines` the case reads. */
  readonly line: number;
  readonly expected: { readonly kind: SpecTreeLeadingSlugKind; readonly token: string } | undefined;
};

function slugAt(line: string, token: string): Omit<LeadingSlugCase, "label"> {
  return { lines: [line], line: 1, expected: { kind: SPEC_TREE_LEADING_SLUG_KIND.SLUG, token } };
}

function malformedAt(line: string, token: string): Omit<LeadingSlugCase, "label"> {
  return { lines: [line], line: 1, expected: { kind: SPEC_TREE_LEADING_SLUG_KIND.MALFORMED, token } };
}

function noneAt(line: string): Omit<LeadingSlugCase, "label"> {
  return { lines: [line], line: 1, expected: undefined };
}

/** The cases of the `leading-slug` Mapping: one per row of its table, and further line forms its text states for some of them. */
export const LEADING_SLUG_CASES: readonly LeadingSlugCase[] = [
  { label: "plain-row", ...slugAt("- line-verbatim: NEVER: a task drops a character.", "line-verbatim") },
  {
    label: "linked-row",
    ...slugAt(
      "- [line-verbatim](tests/capture.compliance.l1.test.ts): NEVER: a task drops a character.",
      "line-verbatim",
    ),
  },
  {
    label: "scenario-row",
    lines: [
      "- capture-basic:",
      "  - Given the line \"buy milk\"",
      "  - When it is submitted",
      "  - Then one task exists",
    ],
    line: 1,
    expected: { kind: SPEC_TREE_LEADING_SLUG_KIND.SLUG, token: "capture-basic" },
  },
  { label: "digit-in-word", ...slugAt("- retry-in5s: ALWAYS: a failed capture retries.", "retry-in5s") },
  { label: "digit-led-word", ...malformedAt("- retry-in-5s: ALWAYS: a failed capture retries.", "retry-in-5s") },
  {
    label: "digit-led-word on a linked row",
    ...malformedAt(
      "- [retry-in-5s](tests/capture.compliance.l1.test.ts): ALWAYS: a failed capture retries.",
      "retry-in-5s",
    ),
  },
  { label: "reserved-word", ...slugAt("- title: ALWAYS: a task keeps its title.", "title") },
  { label: "mapping-heading", ...slugAt("### Test.Mapping: priority-order", "priority-order") },
  {
    label: "linked-mapping-heading",
    ...slugAt("### Test.Mapping: [priority-order](tests/priority.mapping.l1.test.ts)", "priority-order"),
  },
  { label: "evaluate-heading", ...slugAt("### Evaluate: capture-title", "capture-title") },
  {
    label: "evaluate-heading that is linked",
    ...slugAt("### Evaluate: [capture-title](evals/capture-title/eval.toml)", "capture-title"),
  },
  {
    label: "malformed-heading",
    ...malformedAt("### Test.Mapping: [priority-order-2](tests/priority.mapping.l1.test.ts)", "priority-order-2"),
  },
  {
    label: "malformed-heading that is plain",
    ...malformedAt("### Test.Mapping: priority-order-2", "priority-order-2"),
  },
  {
    label: "malformed-heading of an Evaluate subsection",
    ...malformedAt("### Evaluate: [capture-title-2](evals/capture-title/eval.toml)", "capture-title-2"),
  },
  {
    label: "malformed-heading of an Evaluate subsection that is plain",
    ...malformedAt("### Evaluate: capture-title-2", "capture-title-2"),
  },
  { label: "keyword-row", ...noneAt("- ALWAYS: a submitted line yields a task.") },
  { label: "prose-row", ...noneAt("- Given a node, when it is read, then it reports its state") },
  {
    label: "step-line",
    lines: ["- capture-basic:", "  - Given the line \"buy milk\""],
    line: 2,
    expected: undefined,
  },
  { label: "group-heading", ...noneAt("### Test.Compliance: capture") },
  { label: "no-space", ...noneAt("- line-verbatim:NEVER: a task drops a character.") },
  { label: "digit-first-word", ...malformedAt("- capture-2fa: ALWAYS: a code is asked once.", "capture-2fa") },
  { label: "uppercase", ...noneAt("- Line-verbatim: NEVER: a task drops a character.") },
  { label: "capitalized-label", ...noneAt("- Idempotence: for every input, sanitizing twice equals sanitizing once") },
  { label: "double-hyphen", ...malformedAt("- line--verbatim: NEVER: a task drops a character.", "line--verbatim") },
  {
    label: "fenced-row",
    lines: [FENCE, "- line-verbatim: NEVER: a task drops a character.", FENCE],
    line: 2,
    expected: undefined,
  },
  {
    label: "fenced-row in a tilde fence",
    lines: [TILDE_FENCE, "- line-verbatim: NEVER: a task drops a character.", TILDE_FENCE],
    line: 2,
    expected: undefined,
  },
  {
    label: "step-line that opens with a slug",
    lines: ["- capture-basic:", "  - line-verbatim: a step holds this text"],
    line: 2,
    expected: undefined,
  },
];

/** One `row-references` case: the group heading a row stands under, or none for a heading that is its own group. */
export type RowReferenceCase = {
  readonly label: string;
  readonly groupHeading: string | undefined;
  readonly row: string;
  readonly declaration: SpecTreeMethodologyDeclaration;
  /** The node-local link target a present file occupies, for a slug-link case. */
  readonly linkTarget?: string;
  readonly expected: SpecTreeEvidenceReference | undefined;
};

function linkedReference(
  verificationType: SpecTreeEvidenceReference["verificationType"],
  path: string,
): SpecTreeEvidenceReference {
  return {
    verificationType,
    key: { kind: SPEC_TREE_EVIDENCE_KEY_KIND.PATH, path },
    target: SPEC_TREE_EVIDENCE_TARGET.RESOLVED,
  };
}

/** The cases of the table whose slug links a file, each of which names the file its reference is keyed by. */
const SLUG_LINK_CASES: readonly (RowReferenceCase & { readonly linkTarget: string })[] = [
  {
    label: "test-slug-link",
    groupHeading: "### Test.Scenario: capture",
    row: "- [capture-basic](tests/capture.scenario.l1.test.ts):",
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    linkTarget: "tests/capture.scenario.l1.test.ts",
    expected: linkedReference(SPEC_TREE_VERIFICATION_TYPE.TEST, "tests/capture.scenario.l1.test.ts"),
  },
  {
    label: "mapping-slug-link",
    groupHeading: undefined,
    row: "### Test.Mapping: [priority-order](tests/priority.mapping.l1.test.ts)",
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    linkTarget: "tests/priority.mapping.l1.test.ts",
    expected: linkedReference(SPEC_TREE_VERIFICATION_TYPE.TEST, "tests/priority.mapping.l1.test.ts"),
  },
  {
    label: "evaluate-slug-link",
    groupHeading: undefined,
    row: "### Evaluate: [capture-title](evals/capture-title/eval.toml)",
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    linkTarget: "evals/capture-title/eval.toml",
    expected: linkedReference(SPEC_TREE_VERIFICATION_TYPE.EVAL, "evals/capture-title/eval.toml"),
  },
  {
    label: "probe-slug-link",
    groupHeading: "### Probe: capture",
    row: "- [representative-capture](probes/representative-capture/probe.md): the capture field keeps the line.",
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    linkTarget: "probes/representative-capture/probe.md",
    expected: linkedReference(SPEC_TREE_VERIFICATION_TYPE.PROBE, "probes/representative-capture/probe.md"),
  },
];

const AUDIT_REFERENCE: SpecTreeEvidenceReference = {
  verificationType: SPEC_TREE_VERIFICATION_TYPE.AUDIT,
  key: { kind: SPEC_TREE_EVIDENCE_KEY_KIND.SLUG, slug: "recovery-message" },
};

const AUDIT_ROW = "- recovery-message: ALWAYS: the message names the line.";

/**
 * The cases of the `row-references` Mapping: one per row of its table, and the parts of its rule the table leaves
 * to the text, which are a group heading at another level, a heading that only begins like one, a fenced row, and
 * a slug link that names no path, whose file is absent, or that a declaration of the 3.x grammar alone reads.
 */
export const ROW_REFERENCE_CASES: readonly RowReferenceCase[] = [
  ...SLUG_LINK_CASES,
  {
    label: "plain-test-row",
    groupHeading: "### Test.Compliance: capture",
    row: "- line-verbatim: NEVER: a task drops a character.",
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    expected: undefined,
  },
  {
    label: "audit-row",
    groupHeading: "### Audit",
    row: AUDIT_ROW,
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    expected: AUDIT_REFERENCE,
  },
  {
    label: "audit-subject-row",
    groupHeading: "### Audit: messages",
    row: AUDIT_ROW,
    declaration: FOUR_ZERO_MIGRATING_DECLARATION,
    expected: AUDIT_REFERENCE,
  },
  {
    label: "unslugged-audit-row",
    groupHeading: "### Audit",
    row: "- ALWAYS: the message names the line.",
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    expected: undefined,
  },
  {
    label: "three-x-heading",
    groupHeading: "### Compliance",
    row: AUDIT_ROW,
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    expected: undefined,
  },
  {
    label: "three-x-declaration",
    groupHeading: "### Audit: messages",
    row: AUDIT_ROW,
    declaration: THREE_X_ONLY_DECLARATION,
    expected: undefined,
  },
  ...["## Audit", "#### Audit: messages"].map((groupHeading): RowReferenceCase => ({
    label: `audit-row under ${groupHeading}`,
    groupHeading,
    row: AUDIT_ROW,
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    expected: AUDIT_REFERENCE,
  })),
  ...["### Auditing", "### Audit messages"].map((groupHeading): RowReferenceCase => ({
    label: `row under ${groupHeading}, which is no Audit group`,
    groupHeading,
    row: AUDIT_ROW,
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    expected: undefined,
  })),
  ...[FENCE, TILDE_FENCE].map((fence): RowReferenceCase => ({
    label: `audit-row inside a ${fence} fence`,
    groupHeading: "### Audit",
    row: [fence, AUDIT_ROW, fence].join("\n"),
    declaration: FOUR_ZERO_ONLY_DECLARATION,
    expected: undefined,
  })),
  ...SLUG_LINK_CASES.map(({ label, groupHeading, row, declaration, linkTarget, expected }): RowReferenceCase => ({
    label: `${label} to the absent file ${linkTarget}`,
    groupHeading,
    row,
    declaration,
    expected: expected === undefined ? undefined : { ...expected, target: SPEC_TREE_EVIDENCE_TARGET.DANGLING },
  })),
  ...SLUG_LINK_CASES.map((slugLinkCase): RowReferenceCase => ({
    ...slugLinkCase,
    label: `${slugLinkCase.label} under a declaration that selects only the 3.x grammar`,
    declaration: THREE_X_ONLY_DECLARATION,
    expected: undefined,
  })),
  ...["", "#anchor", "?query"].flatMap((pathlessTarget) =>
    SLUG_LINK_CASES.map(({ label, groupHeading, row, declaration, linkTarget }): RowReferenceCase => ({
      label: `${label} whose target "${pathlessTarget}" holds no path`,
      groupHeading,
      row: row.replace(`(${linkTarget})`, `(${pathlessTarget})`),
      declaration,
      expected: undefined,
    }))
  ),
];

/** One leading slug a file of a `slug-errors` case holds at a line. */
export type SlugErrorLine = { readonly line: number; readonly text: string };

/** One `slug-errors` case: the slugged lines of each file, and the errors each file reports. */
export type SlugErrorCase = {
  readonly label: string;
  readonly files: readonly (readonly SlugErrorLine[])[];
  /** Per file, the line and token of each error, in line order. */
  readonly expected: readonly (readonly { readonly line: number; readonly token: string }[])[];
};

const CAPTURE_BASIC_ROW = "- capture-basic: ALWAYS: a submitted line yields a task.";

/** The cases of the `slug-errors` Mapping, one per row of its table. */
export const SLUG_ERROR_CASES: readonly SlugErrorCase[] = [
  {
    label: "no-slug",
    files: [[
      { line: 9, text: "- ALWAYS: a submitted line yields a task." },
      { line: 12, text: "- NEVER: a task drops a character." },
      { line: 15, text: "- Given a node, when it is read, then it reports its state" },
    ]],
    expected: [[]],
  },
  {
    label: "unique",
    files: [[{ line: 9, text: CAPTURE_BASIC_ROW }, {
      line: 12,
      text: "- line-verbatim: NEVER: a task drops a character.",
    }]],
    expected: [[]],
  },
  {
    label: "partly-slugged",
    files: [[{ line: 9, text: CAPTURE_BASIC_ROW }, { line: 12, text: "- ALWAYS: a submitted line yields a task." }]],
    expected: [[]],
  },
  {
    label: "repeated",
    files: [[{ line: 9, text: CAPTURE_BASIC_ROW }, { line: 14, text: CAPTURE_BASIC_ROW }]],
    expected: [[{ line: 14, token: "capture-basic" }]],
  },
  {
    label: "heading-and-row",
    files: [[
      { line: 20, text: "### Test.Mapping: priority-order" },
      { line: 31, text: "- priority-order: ALWAYS: tasks stand in priority order." },
    ]],
    expected: [[{ line: 31, token: "priority-order" }]],
  },
  {
    label: "thrice",
    files: [[{ line: 9, text: CAPTURE_BASIC_ROW }, { line: 14, text: CAPTURE_BASIC_ROW }, {
      line: 22,
      text: CAPTURE_BASIC_ROW,
    }]],
    expected: [[{ line: 14, token: "capture-basic" }, { line: 22, token: "capture-basic" }]],
  },
  {
    label: "reserved",
    files: [[{ line: 9, text: "- title: ALWAYS: a task keeps its title." }]],
    expected: [[{ line: 9, token: "title" }]],
  },
  {
    label: "malformed",
    files: [[{ line: 9, text: "- retry-in-5s: ALWAYS: a failed capture retries." }]],
    expected: [[{ line: 9, token: "retry-in-5s" }]],
  },
  {
    label: "heading",
    files: [[{ line: 20, text: "### Test.Mapping: priority-order-2" }]],
    expected: [[{ line: 20, token: "priority-order-2" }]],
  },
  {
    label: "label",
    files: [[{ line: 12, text: "- Idempotence: for every input, sanitizing twice equals sanitizing once" }]],
    expected: [[]],
  },
  {
    label: "two-files",
    files: [[{ line: 9, text: CAPTURE_BASIC_ROW }], [{ line: 9, text: CAPTURE_BASIC_ROW }]],
    expected: [[], []],
  },
];

/** The text of a file that holds each line at its line number, every other line blank. */
export function textHoldingLines(lines: readonly SlugErrorLine[]): string {
  const last = Math.max(...lines.map(({ line }) => line));
  const rows = Array.from({ length: last }, () => "");
  for (const { line, text } of lines) rows[line - 1] = text;
  return `${rows.join("\n")}\n`;
}

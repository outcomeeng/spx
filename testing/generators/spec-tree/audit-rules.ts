/**
 * Cases for the audit-rule reader, each a text with the audit rules it holds under each grammar.
 *
 * A case is written from drawn words and a drawn slug. The rules it expects are written beside its
 * lines, never read from them, and each rule names the grammars under which it is an audit rule.
 *
 * @module generators/spec-tree/audit-rules
 */

import * as fc from "fast-check";

import { SPEC_TREE_METHODOLOGY_LINE, type SpecTreeMethodologyDeclaration } from "@/lib/spec-tree";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { arbitraryRuleSlug } from "@testing/generators/spec-tree/evidence-references";

/** The words and the slug a case is written from. */
interface RuleWords {
  readonly first: string;
  readonly second: string;
  readonly third: string;
  readonly slug: string;
}

/** One rule a case expects, and the grammars under which it is an audit rule. */
interface ExpectedRule {
  readonly text: string;
  readonly threeX: boolean;
  readonly fourZero: boolean;
}

export interface AuditRuleCase {
  readonly label: string;
  readonly lines: (words: RuleWords) => readonly string[];
  readonly rules: (words: RuleWords) => readonly ExpectedRule[];
}

/** One grammar selection the cases are read under. */
export interface AuditRuleGrammar {
  readonly label: string;
  readonly declaration: SpecTreeMethodologyDeclaration;
  readonly admits: (rule: { readonly threeX: boolean; readonly fourZero: boolean }) => boolean;
}

export const AUDIT_RULE_GRAMMARS: readonly AuditRuleGrammar[] = [
  {
    label: "3.x",
    declaration: { version: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO },
    admits: ({ threeX }) => threeX,
  },
  {
    label: "4.0",
    declaration: { version: SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO },
    admits: ({ fourZero }) => fourZero,
  },
  {
    label: "4.0 migrating from 3.x",
    declaration: {
      version: SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO,
      migratingFrom: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
    },
    admits: ({ threeX, fourZero }) => threeX || fourZero,
  },
];

const AUDIT_HEADING = "### Audit";
const OTHER_HEADING = "### Compliance";
const FENCE = "```";

function inBothForms(text: string): readonly ExpectedRule[] {
  return [{ text, threeX: true, fourZero: true }];
}

function noRule(): readonly ExpectedRule[] {
  return [];
}

/** Lines under an Audit heading whose tag makes them a rule of either grammar, so only their extent decides. */
function extentCase(
  label: string,
  lines: AuditRuleCase["lines"],
  text?: (words: RuleWords) => string,
): AuditRuleCase {
  return {
    label,
    lines: (words) => [AUDIT_HEADING, "", ...lines(words)],
    rules: text === undefined ? noRule : (words) => inBothForms(text(words)),
  };
}

/** Texts that decide which lines belong to one rule, and which items are no rule. */
export const AUDIT_RULE_EXTENT_CASES: readonly AuditRuleCase[] = [
  extentCase(
    "indented lines",
    ({ first, second, third }) => [`- ${first}`, `  ${second}`, `\t${third} ([audit])`],
    ({ first, second, third }) => `- ${first} ${second} ${third} ([audit])`,
  ),
  extentCase(
    "nested items",
    ({ first, second, third }) => [`- ${first}`, `  - ${second} ([audit])`, `  - ${third}`],
    ({ first, second, third }) => `- ${first} - ${second} ([audit]) - ${third}`,
  ),
  extentCase(
    "an indented line after an empty line",
    ({ first, second }) => [`- ${first}`, "", `  ${second} ([audit])`],
    ({ first, second }) => `- ${first} ${second} ([audit])`,
  ),
  extentCase(
    "a line without indentation, which ends the rule",
    ({ first, second, third }) => [`- ${first} ([audit])`, second, `  ${third}`],
    ({ first }) => `- ${first} ([audit])`,
  ),
  extentCase(
    "an indented fenced code block, which stays out",
    ({ first, second, third }) => [
      `- ${first}`,
      `  ${FENCE}`,
      `  - ${second} ([audit])`,
      `  ${FENCE}`,
      `  ${third} ([audit])`,
    ],
    ({ first, third }) => `- ${first} ${third} ([audit])`,
  ),
  extentCase(
    "a fenced code block without indentation, which ends nothing",
    ({ first, second, third }) => [`- ${first}`, FENCE, second, FENCE, `  ${third} ([audit])`],
    ({ first, third }) => `- ${first} ${third} ([audit])`,
  ),
  extentCase("an item inside a fenced code block", ({ first }) => [FENCE, `- ${first} ([audit])`, FENCE]),
  extentCase("a paragraph", ({ first }) => [`${first} ([audit])`]),
  extentCase("a table row", ({ first }) => [`| ${first} | [audit] |`]),
  extentCase("a numbered item", ({ first }) => [`1. ${first} ([audit])`]),
  extentCase("an item that opens with an asterisk", ({ first }) => [`* ${first} ([audit])`]),
  extentCase("an indented item with no rule above it", ({ first }) => [`  - ${first} ([audit])`]),
];

/** A rule that carries one written tag, under a heading that is no Audit heading. */
function taggedCase(label: string, tag: (slug: string) => string, carries = true): AuditRuleCase {
  return {
    label,
    lines: ({ first, slug }) => [OTHER_HEADING, "", `- ${first} ${tag(slug)}`],
    rules: ({ first, slug }) => carries ? [{ text: `- ${first} ${tag(slug)}`, threeX: true, fourZero: false }] : [],
  };
}

/** A rule without a tag under one written heading. */
function headedCase(label: string, headings: readonly string[], groups: boolean): AuditRuleCase {
  return {
    label,
    lines: ({ first, slug }) => [...headings.flatMap((heading) => [heading, ""]), `- ${slug}: ${first}`],
    rules: ({ first, slug }) => groups ? [{ text: `- ${slug}: ${first}`, threeX: false, fourZero: true }] : [],
  };
}

/** Texts that decide which rules are audit rules, by their tag or by their heading. */
export const AUDIT_RULE_FORM_CASES: readonly AuditRuleCase[] = [
  taggedCase("an audit tag with a slug", (slug) => `([audit:${slug}])`),
  taggedCase("an audit tag with a slug before more text", (slug) => `([audit:${slug}]) holds`),
  taggedCase("an audit link", (slug) => `([audit](audits/${slug}.md))`),
  taggedCase("an audit link to a decision before more text", (slug) => `([audit](21-${slug}.adr.md)) holds`),
  taggedCase("an audit tag alone at the end", () => "([audit])."),
  taggedCase("a review tag with a slug", (slug) => `([review:${slug}])`),
  taggedCase("a review link", (slug) => `([review](21-${slug}.adr.md))`),
  taggedCase("a review tag alone at the end", () => "([review])"),
  taggedCase("an audit tag alone before more text", () => "([audit]) holds", false),
  taggedCase("a review tag alone before more text", () => "([review]) holds", false),
  taggedCase("an audit tag in a code span", (slug) => `\`[audit:${slug}]\``, false),
  taggedCase("an audit link in a code span", (slug) => `\`[audit](audits/${slug}.md)\``, false),
  taggedCase("a test tag", (slug) => `([test](tests/${slug}.test.ts))`, false),
  {
    label: "an audit tag that ends a line before the last",
    lines: ({ first, second }) => [OTHER_HEADING, "", `- ${first} ([audit])`, `  ${second}`],
    rules: ({ first, second }) => [{ text: `- ${first} ([audit]) ${second}`, threeX: true, fourZero: false }],
  },
  {
    label: "an audit tag under a section that is not Assertions",
    lines: ({ first }) => ["## Verification", "", `- ${first} ([audit])`],
    rules: ({ first }) => [{ text: `- ${first} ([audit])`, threeX: true, fourZero: false }],
  },
  {
    label: "a rule without a slug under an Audit heading",
    lines: ({ first }) => [AUDIT_HEADING, "", `- ${first}`],
    rules: ({ first }) => [{ text: `- ${first}`, threeX: false, fourZero: true }],
  },
  {
    label: "a tagged rule under an Audit heading, which counts once",
    lines: ({ first }) => [AUDIT_HEADING, "", `- ${first} ([audit])`],
    rules: ({ first }) => inBothForms(`- ${first} ([audit])`),
  },
  headedCase("a rule under an Audit heading", [AUDIT_HEADING], true),
  headedCase("a rule under an Audit heading with a subject", ["### Audit: size"], true),
  headedCase("a rule under an Audit heading at the second level", ["## Audit"], true),
  headedCase("a rule under an Audit heading at the fourth level", ["#### Audit"], true),
  headedCase("a rule under a deeper heading below Audit", [AUDIT_HEADING, "#### Size"], false),
  headedCase("a rule under a heading that only starts with the word", ["### Auditing"], false),
  headedCase("a rule under a test heading", ["### Test.Compliance: size"], false),
];

/** Texts that decide the order, the joined lines, and the repetition of the rules returned. */
export const AUDIT_RULE_TEXT_CASES: readonly AuditRuleCase[] = [
  {
    label: "rules of both forms in document order",
    lines: ({ first, second, third, slug }) => [
      AUDIT_HEADING,
      "",
      `- ${slug}: ${first}`,
      "",
      OTHER_HEADING,
      "",
      `- ${second} ([audit])`,
      "",
      "### Audit: size",
      "",
      `- ${third}`,
    ],
    rules: ({ first, second, third, slug }) => [
      { text: `- ${slug}: ${first}`, threeX: false, fourZero: true },
      { text: `- ${second} ([audit])`, threeX: true, fourZero: false },
      { text: `- ${third}`, threeX: false, fourZero: true },
    ],
  },
  extentCase(
    "lines of different indentation joined by one space",
    ({ first, second, third }) => [`- ${first}`, `    ${second}`, `  ${third} ([audit])`],
    ({ first, second, third }) => `- ${first} ${second} ${third} ([audit])`,
  ),
  {
    label: "a repeated rule as often as it stands",
    lines: ({ first }) => [AUDIT_HEADING, "", `- ${first} ([audit])`, `- ${first} ([audit])`],
    rules: ({ first }) => [...inBothForms(`- ${first} ([audit])`), ...inBothForms(`- ${first} ([audit])`)],
  },
];

/** One text and the audit rules a read of it under one grammar returns. */
export interface AuditRuleScenario {
  readonly text: string;
  readonly expected: readonly string[];
}

export function arbitraryAuditRuleScenario(
  ruleCase: AuditRuleCase,
  grammar: AuditRuleGrammar,
): fc.Arbitrary<AuditRuleScenario> {
  return fc
    .tuple(fc.uniqueArray(arbitraryPathSegment(), { minLength: 3, maxLength: 3 }), arbitraryRuleSlug())
    .map(([[first, second, third], slug]) => {
      const words = { first, second, third, slug };
      return {
        text: ["# Title", "", ...ruleCase.lines(words), ""].join("\n"),
        expected: ruleCase.rules(words).filter(grammar.admits).map(({ text }) => text),
      };
    });
}

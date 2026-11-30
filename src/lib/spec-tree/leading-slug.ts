/**
 * Leading slugs of node specs and decision records.
 *
 * A row is a list item that starts its line outside a fenced code block and
 * opens with a token, plain or as the text of a link, followed by a colon at
 * the end of the line or before a space. A Mapping or Evaluate heading carries
 * the token of its subsection, plain or as the text of a link. A token in the
 * slug grammar — words of a lowercase letter followed by lowercase letters and
 * digits, joined by single hyphens — is the line's leading slug. A token that
 * starts with a lowercase letter and holds only lowercase letters, digits and
 * hyphens but breaks the slug grammar is malformed. Every other line opens no
 * slug, and no line fails the read.
 *
 * Every consumer that judges, keys, or reports a leading slug reads it here.
 *
 * @module lib/spec-tree/leading-slug
 */

import { SPEC_TREE_GRAMMAR } from "./config";

/** Whether a line's opening token is in the slug grammar or breaks it. */
export const SPEC_TREE_LEADING_SLUG_KIND = {
  SLUG: "slug",
  MALFORMED: "malformed",
} as const;

export type SpecTreeLeadingSlugKind = (typeof SPEC_TREE_LEADING_SLUG_KIND)[keyof typeof SPEC_TREE_LEADING_SLUG_KIND];

/** Where a leading slug stands: on a row, or on the heading of a Mapping or Evaluate subsection. */
export const SPEC_TREE_LEADING_SLUG_FORM = {
  ROW: "row",
  HEADING: "heading",
} as const;

export type SpecTreeLeadingSlugForm = (typeof SPEC_TREE_LEADING_SLUG_FORM)[keyof typeof SPEC_TREE_LEADING_SLUG_FORM];

/** The heading keywords whose subsection carries its slug on the heading. */
export const SPEC_TREE_SLUGGED_HEADING_KEYWORD = {
  MAPPING: "Test.Mapping",
  EVALUATE: "Evaluate",
} as const;

/** The heading text that opens a group of Audit rows, alone or followed by its subject. */
export const SPEC_TREE_AUDIT_GROUP_KEYWORD = "Audit";

/** The reserved word that names no Assertion and no rule. */
export const SPEC_TREE_RESERVED_SLUG = "title";

/** One line's opening token. */
export type SpecTreeLeadingSlug = {
  /** The 1-based line number in the text read. */
  readonly line: number;
  readonly token: string;
  readonly kind: SpecTreeLeadingSlugKind;
  readonly form: SpecTreeLeadingSlugForm;
  /** The link target the token is the text of, when it is linked. */
  readonly href?: string;
};

const LINE_BREAK_PATTERN = /\r?\n/u;
const FENCE_PATTERN = /^ {0,3}(?<marker>`{3,}|~{3,})/u;
const HEADING_PATTERN = /^#{1,6}[ \t]+(?<text>.*?)[ \t]*#*[ \t]*$/u;
const TOKEN_CANDIDATE_PATTERN = /^[a-z][a-z0-9-]*$/u;
const ROW_PATTERN = /^- (?:\[(?<linked>[^\]]+)\]\((?<href>[^)]*)\)|(?<plain>[^\s:[\]]+)):(?:\s|$)/u;
const HEADING_SLUG_SEPARATOR = ": ";
const LINKED_TOKEN_PATTERN = /^\[(?<linked>[^\]]+)\]\((?<href>[^)]*)\)$/u;
const FENCE_GROUP = "marker";
const HEADING_TEXT_GROUP = "text";
const LINKED_GROUP = "linked";
const HREF_GROUP = "href";
const PLAIN_GROUP = "plain";
const FIRST_LINE_NUMBER = 1;

/** Whether a token is in the slug grammar: lowercase-led words of lowercase letters and digits, joined by single hyphens. */
export function isSpecTreeSlug(token: string): boolean {
  const { WORD_SEPARATOR, WORD_PATTERN } = SPEC_TREE_GRAMMAR.EVIDENCE;
  return token.split(WORD_SEPARATOR).every((word) => WORD_PATTERN.test(word));
}

function classify(token: string): SpecTreeLeadingSlugKind | undefined {
  if (isSpecTreeSlug(token)) return SPEC_TREE_LEADING_SLUG_KIND.SLUG;
  if (TOKEN_CANDIDATE_PATTERN.test(token)) return SPEC_TREE_LEADING_SLUG_KIND.MALFORMED;
  return undefined;
}

type Opening = { readonly token: string; readonly href?: string; readonly form: SpecTreeLeadingSlugForm };

/** The heading text of a heading line, or `undefined` for any other line. */
export function specTreeHeadingText(line: string): string | undefined {
  return HEADING_PATTERN.exec(line)?.groups?.[HEADING_TEXT_GROUP];
}

/** Whether a heading's text opens a group of Audit rows: `Audit` alone or `Audit: <subject>`. */
export function isSpecTreeAuditGroupHeading(headingText: string): boolean {
  return headingText === SPEC_TREE_AUDIT_GROUP_KEYWORD
    || headingText.startsWith(`${SPEC_TREE_AUDIT_GROUP_KEYWORD}${HEADING_SLUG_SEPARATOR}`);
}

/** The verification type a group heading names: a test, an eval, a probe, or an audit. */
export const SPEC_TREE_GROUP_TYPE = {
  TEST: "test",
  EVAL: "eval",
  PROBE: "probe",
  AUDIT: "audit",
} as const;

export type SpecTreeGroupType = (typeof SPEC_TREE_GROUP_TYPE)[keyof typeof SPEC_TREE_GROUP_TYPE];

/** The group-heading keywords of the evidence-bearing verification types; a test keyword carries its assertion type after a dot. */
const GROUP_KEYWORD = {
  TEST_PREFIX: "Test.",
  EVALUATE: SPEC_TREE_SLUGGED_HEADING_KEYWORD.EVALUATE,
  PROBE: "Probe",
} as const;

function namesKeyword(headingText: string, keyword: string): boolean {
  return headingText === keyword || headingText.startsWith(`${keyword}${HEADING_SLUG_SEPARATOR}`);
}

/** The verification type a heading's text names, or `undefined` for a heading that names none. */
export function specTreeGroupType(headingText: string): SpecTreeGroupType | undefined {
  if (headingText.startsWith(GROUP_KEYWORD.TEST_PREFIX)) return SPEC_TREE_GROUP_TYPE.TEST;
  if (namesKeyword(headingText, GROUP_KEYWORD.EVALUATE)) return SPEC_TREE_GROUP_TYPE.EVAL;
  if (namesKeyword(headingText, GROUP_KEYWORD.PROBE)) return SPEC_TREE_GROUP_TYPE.PROBE;
  if (isSpecTreeAuditGroupHeading(headingText)) return SPEC_TREE_GROUP_TYPE.AUDIT;
  return undefined;
}

function headingOpening(headingText: string): Opening | undefined {
  for (const keyword of Object.values(SPEC_TREE_SLUGGED_HEADING_KEYWORD)) {
    const prefix = `${keyword}${HEADING_SLUG_SEPARATOR}`;
    if (!headingText.startsWith(prefix)) continue;
    const rest = headingText.slice(prefix.length);
    const linked = LINKED_TOKEN_PATTERN.exec(rest)?.groups;
    if (linked !== undefined) {
      return { token: linked[LINKED_GROUP] ?? "", href: linked[HREF_GROUP], form: SPEC_TREE_LEADING_SLUG_FORM.HEADING };
    }
    return { token: rest, form: SPEC_TREE_LEADING_SLUG_FORM.HEADING };
  }
  return undefined;
}

function rowOpening(line: string): Opening | undefined {
  const groups = ROW_PATTERN.exec(line)?.groups;
  if (groups === undefined) return undefined;
  const linked = groups[LINKED_GROUP];
  if (linked !== undefined) return { token: linked, href: groups[HREF_GROUP], form: SPEC_TREE_LEADING_SLUG_FORM.ROW };
  return { token: groups[PLAIN_GROUP] ?? "", form: SPEC_TREE_LEADING_SLUG_FORM.ROW };
}

/** One line of a node spec or decision record, with whether it stands inside a fenced code block. */
export type SpecTreeTextLine = {
  readonly line: number;
  readonly text: string;
  readonly fenced: boolean;
};

/** Every line of a text, numbered from 1, each marked with whether a fenced code block holds it. */
export function specTreeTextLines(text: string): readonly SpecTreeTextLine[] {
  let openFence: string | undefined;
  return text.split(LINE_BREAK_PATTERN).map((lineText, index) => {
    const marker = FENCE_PATTERN.exec(lineText)?.groups?.[FENCE_GROUP];
    const line = index + FIRST_LINE_NUMBER;
    if (openFence === undefined) {
      if (marker === undefined) return { line, text: lineText, fenced: false };
      openFence = marker;
      return { line, text: lineText, fenced: true };
    }
    if (marker !== undefined && marker.startsWith(openFence.charAt(0)) && marker.length >= openFence.length) {
      openFence = undefined;
    }
    return { line, text: lineText, fenced: true };
  });
}

/** The opening token of one line outside a fenced code block, or `undefined` when the line opens none. */
export function readLineLeadingSlug(line: number, text: string): SpecTreeLeadingSlug | undefined {
  const headingText = specTreeHeadingText(text);
  const opening = headingText === undefined ? rowOpening(text) : headingOpening(headingText);
  if (opening === undefined) return undefined;
  const kind = classify(opening.token);
  if (kind === undefined) return undefined;
  return {
    line,
    token: opening.token,
    kind,
    form: opening.form,
    ...(opening.href === undefined ? {} : { href: opening.href }),
  };
}

/** The opening token of every row and Mapping or Evaluate heading of a node spec or decision record, in line order. */
export function readSpecTreeLeadingSlugs(text: string): readonly SpecTreeLeadingSlug[] {
  return specTreeTextLines(text).flatMap(({ line, text: lineText, fenced }) => {
    if (fenced) return [];
    const slug = readLineLeadingSlug(line, lineText);
    return slug === undefined ? [] : [slug];
  });
}

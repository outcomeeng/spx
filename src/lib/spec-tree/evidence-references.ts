import { SPEC_TREE_METHODOLOGY_LINE, type SpecTreeMethodologyLine } from "./config";
import type { SpecTreeGrammarSelection } from "./grammar-selection";
import {
  readLineLeadingSlug,
  SPEC_TREE_GROUP_TYPE,
  SPEC_TREE_LEADING_SLUG_FORM,
  SPEC_TREE_LEADING_SLUG_KIND,
  type SpecTreeGroupType,
  specTreeGroupType,
  specTreeHeadingText,
  type SpecTreeLeadingSlug,
  specTreeTextLines,
} from "./leading-slug";
import {
  SPEC_TREE_ASSERTION_BULLET_PREFIX,
  SPEC_TREE_ASSERTIONS_HEADING,
  SPEC_TREE_AUDIT_TAG_SLUG_SEPARATOR,
  SPEC_TREE_AUDIT_TAG_TEXT,
  SPEC_TREE_EVIDENCE_LINK_TEXT,
  SPEC_TREE_LINK_KIND,
  SPEC_TREE_LINKED_AUDIT_FILE,
  SPEC_TREE_SECTION_HEADING_PREFIX,
  type SpecTreeEvidenceLinkText,
  type SpecTreeLinkGrammar,
} from "./link-grammar";

/** The verification types an assertion's tag declares. */
export const SPEC_TREE_VERIFICATION_TYPE = {
  TEST: "test",
  EVAL: "eval",
  PROBE: "probe",
  AUDIT: "audit",
} as const;

export type SpecTreeVerificationType = (typeof SPEC_TREE_VERIFICATION_TYPE)[keyof typeof SPEC_TREE_VERIFICATION_TYPE];

/** What identifies an evidence reference: a node-local path, an audit rule slug, or nothing. */
export const SPEC_TREE_EVIDENCE_KEY_KIND = {
  PATH: "path",
  SLUG: "slug",
  UNKEYED: "unkeyed",
} as const;

/** Whether the source reads a link's target. */
export const SPEC_TREE_EVIDENCE_TARGET = {
  RESOLVED: "resolved",
  DANGLING: "dangling",
} as const;

export type SpecTreeEvidenceTarget = (typeof SPEC_TREE_EVIDENCE_TARGET)[keyof typeof SPEC_TREE_EVIDENCE_TARGET];

export type SpecTreeEvidenceKey =
  | { readonly kind: typeof SPEC_TREE_EVIDENCE_KEY_KIND.PATH; readonly path: string }
  | { readonly kind: typeof SPEC_TREE_EVIDENCE_KEY_KIND.SLUG; readonly slug: string }
  | { readonly kind: typeof SPEC_TREE_EVIDENCE_KEY_KIND.UNKEYED };

/** One tagged assertion's declared evidence; a link reference also reports whether its target resolves. */
export type SpecTreeEvidenceReference = {
  readonly verificationType: SpecTreeVerificationType;
  readonly key: SpecTreeEvidenceKey;
  readonly target?: SpecTreeEvidenceTarget;
};

/** Reads a link target's text; it rejects when the source holds no such file. */
export type SpecTreeEvidenceTargetReader = (productRelativePath: string) => Promise<unknown>;

const FILE_NOT_FOUND_CODE = "ENOENT";
const CODE_SPAN_PATTERN = /`[^`]*`/gu;
const CODE_SPAN_REPLACEMENT = " ";
const TAG_POSITION_TAIL_PATTERN = /^\)?\.?\s*$/u;

const VERIFICATION_TYPE_OF_LINK_TEXT: Readonly<Record<SpecTreeEvidenceLinkText, SpecTreeVerificationType>> = {
  [SPEC_TREE_EVIDENCE_LINK_TEXT.TEST]: SPEC_TREE_VERIFICATION_TYPE.TEST,
  [SPEC_TREE_EVIDENCE_LINK_TEXT.EVAL]: SPEC_TREE_VERIFICATION_TYPE.EVAL,
  [SPEC_TREE_EVIDENCE_LINK_TEXT.PROBE]: SPEC_TREE_VERIFICATION_TYPE.PROBE,
};

const LINK_TAG_GROUP = {
  TEXT: "linkText",
  HREF: "href",
  AUDIT_TEXT: "auditText",
  SLUG: "slug",
  LINKED_SLUG: "linkedSlug",
} as const;

function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

function alternation(values: readonly string[]): string {
  return values.map(escapeRegExp).join("|");
}

/**
 * An evidence tag inside an assertion line: a link whose text names an evidence type, an audit tag
 * with an optional rule slug that no link target follows, or an audit link to the file named by its
 * rule slug. Code-span content is excluded before matching.
 */
const EVIDENCE_TAG_PATTERN = new RegExp(
  String.raw`\[(?<${LINK_TAG_GROUP.TEXT}>${
    alternation(Object.values(SPEC_TREE_EVIDENCE_LINK_TEXT))
  })\]\((?<${LINK_TAG_GROUP.HREF}>[^)]*)\)`
    + String.raw`|\[(?<${LINK_TAG_GROUP.AUDIT_TEXT}>${alternation(Object.values(SPEC_TREE_AUDIT_TAG_TEXT))})`
    + String.raw`(?:${escapeRegExp(SPEC_TREE_AUDIT_TAG_SLUG_SEPARATOR)}(?<${LINK_TAG_GROUP.SLUG}>[^\]\s]+))?\](?!\()`
    + String.raw`|\[${escapeRegExp(SPEC_TREE_AUDIT_TAG_TEXT.CURRENT)}\]\(${
      escapeRegExp(SPEC_TREE_LINKED_AUDIT_FILE.PREFIX)
    }`
    + String.raw`(?<${LINK_TAG_GROUP.LINKED_SLUG}>[^)/\s]+)${escapeRegExp(SPEC_TREE_LINKED_AUDIT_FILE.SUFFIX)}\)`,
  "gu",
);

function withoutCodeSpans(line: string): string {
  return line.replaceAll(CODE_SPAN_PATTERN, CODE_SPAN_REPLACEMENT);
}

type TagGroups = Readonly<Record<string, string | undefined>>;

const THREE_X_LINES: ReadonlySet<SpecTreeMethodologyLine> = new Set([
  SPEC_TREE_METHODOLOGY_LINE.THREE_ZERO,
  SPEC_TREE_METHODOLOGY_LINE.THREE_ONE,
  SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
]);

/** Whether a selection selects the 3.x grammar, whose assertions declare evidence through tags. */
export function selectsThreeXGrammar(selection: SpecTreeGrammarSelection): boolean {
  return selection.selected.some((version) => version.lines.some((line) => THREE_X_LINES.has(line)));
}

/** Whether a selection selects the 4.0 grammar, whose rows declare evidence through slug links and Audit groups. */
export function selectsFourZeroGrammar(selection: SpecTreeGrammarSelection): boolean {
  return selection.selected.some((version) => version.lines.includes(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO));
}

/** The verification type of the evidence a slug link under each evidence-bearing group heading declares. */
const LINKED_VERIFICATION_TYPE: Readonly<Partial<Record<SpecTreeGroupType, SpecTreeVerificationType>>> = {
  [SPEC_TREE_GROUP_TYPE.TEST]: SPEC_TREE_VERIFICATION_TYPE.TEST,
  [SPEC_TREE_GROUP_TYPE.EVAL]: SPEC_TREE_VERIFICATION_TYPE.EVAL,
  [SPEC_TREE_GROUP_TYPE.PROBE]: SPEC_TREE_VERIFICATION_TYPE.PROBE,
};

/** One line of a spec, with where it stands: inside the assertions section, under which group heading, inside a fence. */
type SpecLine = {
  readonly line: number;
  readonly text: string;
  readonly fenced: boolean;
  readonly inAssertions: boolean;
  readonly groupType: SpecTreeGroupType | undefined;
};

function specLines(specText: string): readonly SpecLine[] {
  let inAssertions = false;
  let groupType: SpecTreeGroupType | undefined;
  return specTreeTextLines(specText).map(({ line, text, fenced }) => {
    if (!fenced) {
      if (text.trim() === SPEC_TREE_ASSERTIONS_HEADING) {
        inAssertions = true;
      } else if (text.startsWith(SPEC_TREE_SECTION_HEADING_PREFIX)) {
        inAssertions = false;
      }
      const headingText = specTreeHeadingText(text);
      if (headingText !== undefined) groupType = specTreeGroupType(headingText);
    }
    return { line, text, fenced, inAssertions, groupType };
  });
}

/** Whether a line can hold real tags: a list item under the assertions heading, outside a fenced code block. */
function isTagEligible(specLine: SpecLine): boolean {
  return specLine.inAssertions && !specLine.fenced
    && specLine.text.trimStart().startsWith(SPEC_TREE_ASSERTION_BULLET_PREFIX);
}

/**
 * The real evidence tags of one assertion line. A pathless audit tag counts only in the tag
 * position at the end of the line; a link tag and a slugged audit tag count anywhere outside a code span.
 */
function evidenceTagGroups(line: string): readonly TagGroups[] {
  const text = withoutCodeSpans(line);
  return [...text.matchAll(EVIDENCE_TAG_PATTERN)]
    .filter((match) => {
      const groups: TagGroups = match.groups ?? {};
      const pathless = groups[LINK_TAG_GROUP.AUDIT_TEXT] !== undefined && groups[LINK_TAG_GROUP.SLUG] === undefined;
      return !pathless || TAG_POSITION_TAIL_PATTERN.test(text.slice(match.index + match[0].length));
    })
    .map((match): TagGroups => match.groups ?? {});
}

/** Whether a read rejection is a file-not-found rejection. */
export function isFileNotFound(error: unknown): boolean {
  return error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === FILE_NOT_FOUND_CODE;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function targetOf(
  specPath: string,
  href: string,
  grammar: SpecTreeLinkGrammar,
  readTarget: SpecTreeEvidenceTargetReader,
): Promise<{ readonly path: string; readonly target: SpecTreeEvidenceTarget }> {
  const link = grammar.parseSpecTreeLink(href);
  const resolved = link.kind === SPEC_TREE_LINK_KIND.NODE_LOCAL ? grammar.resolveSpecTreeLink(specPath, link) : null;
  if (resolved === null) return { path: link.path, target: SPEC_TREE_EVIDENCE_TARGET.DANGLING };
  const present = await readTarget(resolved).then(() => true, (error: unknown) => {
    if (isFileNotFound(error)) return false;
    throw new Error(`${specPath} link target ${link.path} cannot be read: ${errorMessage(error)}`, {
      cause: error,
    });
  });
  return {
    path: link.path,
    target: present ? SPEC_TREE_EVIDENCE_TARGET.RESOLVED : SPEC_TREE_EVIDENCE_TARGET.DANGLING,
  };
}

/** The rule slug an audit tag carries, after its text or as the name of the file it links. */
function auditTagSlug(groups: TagGroups): string | undefined {
  return groups[LINK_TAG_GROUP.SLUG] ?? groups[LINK_TAG_GROUP.LINKED_SLUG];
}

async function tagReference(
  specPath: string,
  groups: TagGroups,
  grammar: SpecTreeLinkGrammar,
  readTarget: SpecTreeEvidenceTargetReader,
): Promise<SpecTreeEvidenceReference> {
  const linkText = groups[LINK_TAG_GROUP.TEXT] as SpecTreeEvidenceLinkText | undefined;
  const href = groups[LINK_TAG_GROUP.HREF];
  if (linkText !== undefined && href !== undefined) {
    const { path, target } = await targetOf(specPath, href, grammar, readTarget);
    return {
      verificationType: VERIFICATION_TYPE_OF_LINK_TEXT[linkText],
      key: { kind: SPEC_TREE_EVIDENCE_KEY_KIND.PATH, path },
      target,
    };
  }
  const slug = auditTagSlug(groups);
  return {
    verificationType: SPEC_TREE_VERIFICATION_TYPE.AUDIT,
    key: slug === undefined
      ? { kind: SPEC_TREE_EVIDENCE_KEY_KIND.UNKEYED }
      : { kind: SPEC_TREE_EVIDENCE_KEY_KIND.SLUG, slug },
  };
}

async function rowReference(
  specPath: string,
  specLine: SpecLine,
  leading: SpecTreeLeadingSlug,
  grammar: SpecTreeLinkGrammar,
  readTarget: SpecTreeEvidenceTargetReader,
): Promise<SpecTreeEvidenceReference | undefined> {
  if (leading.href !== undefined) {
    const verificationType = specLine.groupType === undefined
      ? undefined
      : LINKED_VERIFICATION_TYPE[specLine.groupType];
    if (verificationType === undefined) return undefined;
    const { path, target } = await targetOf(specPath, leading.href, grammar, readTarget);
    return { verificationType, key: { kind: SPEC_TREE_EVIDENCE_KEY_KIND.PATH, path }, target };
  }
  if (leading.form === SPEC_TREE_LEADING_SLUG_FORM.ROW && specLine.groupType === SPEC_TREE_GROUP_TYPE.AUDIT) {
    return {
      verificationType: SPEC_TREE_VERIFICATION_TYPE.AUDIT,
      key: { kind: SPEC_TREE_EVIDENCE_KEY_KIND.SLUG, slug: leading.token },
    };
  }
  return undefined;
}

/** Records an audit tag's rule slug, failing the read when the spec already holds an audit tag with that slug. */
function recordAuditTagSlug(specPath: string, reference: SpecTreeEvidenceReference, slugs: Set<string>): void {
  if (reference.verificationType !== SPEC_TREE_VERIFICATION_TYPE.AUDIT) return;
  if (reference.key.kind !== SPEC_TREE_EVIDENCE_KEY_KIND.SLUG) return;
  if (slugs.has(reference.key.slug)) {
    throw new Error(`${specPath} holds more than one audit tag with the rule slug ${reference.key.slug}`);
  }
  slugs.add(reference.key.slug);
}

/**
 * The evidence references a node spec declares, at most one per line, in order of appearance.
 * Under a selection of the 3.x grammar, an assertion line's first real evidence tag yields its
 * reference: a link is keyed by its node-local path and reports whether its target is read, and
 * an audit tag is keyed by its rule slug, or unkeyed when it carries none. Under a selection of
 * the 4.0 grammar, a line with no such tag yields the reference its leading slug declares: a slug
 * linked into a node's tests, evals or probes is keyed by that path, and a plain slug on a row
 * under an Audit group is keyed by the slug. Two audit tags with one rule slug in one spec fail
 * the read, naming the spec and the slug.
 */
export async function readSpecEvidenceReferences(
  specPath: string,
  specText: string,
  grammar: SpecTreeLinkGrammar,
  selection: SpecTreeGrammarSelection,
  readTarget: SpecTreeEvidenceTargetReader,
): Promise<readonly SpecTreeEvidenceReference[]> {
  const readsTags = selectsThreeXGrammar(selection);
  const readsRows = selectsFourZeroGrammar(selection);
  const references: SpecTreeEvidenceReference[] = [];
  const tagSlugs = new Set<string>();
  for (const specLine of specLines(specText)) {
    const groups = readsTags && isTagEligible(specLine) ? evidenceTagGroups(specLine.text).at(0) : undefined;
    if (groups !== undefined) {
      const reference = await tagReference(specPath, groups, grammar, readTarget);
      recordAuditTagSlug(specPath, reference, tagSlugs);
      references.push(reference);
      continue;
    }
    if (!readsRows || specLine.fenced) continue;
    const leading = readLineLeadingSlug(specLine.line, specLine.text);
    if (leading?.kind !== SPEC_TREE_LEADING_SLUG_KIND.SLUG) continue;
    const reference = await rowReference(specPath, specLine, leading, grammar, readTarget);
    if (reference !== undefined) references.push(reference);
  }
  return references;
}

/**
 * The node-local path of every test a node spec links, in order of appearance and each path once.
 * Under a selection of the 3.x grammar, every real `test` link tag of an assertion line yields its
 * target, several on one line included. Under a selection of the 4.0 grammar, the slug of a row or
 * of a Mapping heading under a test group yields the test it links. A target outside the node
 * yields nothing.
 */
export function readSpecLinkedTests(
  specText: string,
  grammar: SpecTreeLinkGrammar,
  selection: SpecTreeGrammarSelection,
): readonly string[] {
  const readsTags = selectsThreeXGrammar(selection);
  const readsRows = selectsFourZeroGrammar(selection);
  const paths = new Set<string>();
  for (const specLine of specLines(specText)) {
    const hrefs = [
      ...(readsRows ? linkedTestSlugTargets(specLine) : []),
      ...(readsTags && isTagEligible(specLine) ? testTagTargets(specLine.text) : []),
    ];
    for (const href of hrefs) {
      const link = grammar.parseSpecTreeLink(href);
      if (link.kind === SPEC_TREE_LINK_KIND.NODE_LOCAL) paths.add(link.path);
    }
  }
  return [...paths];
}

function linkedTestSlugTargets(specLine: SpecLine): readonly string[] {
  if (specLine.fenced || specLine.groupType !== SPEC_TREE_GROUP_TYPE.TEST) return [];
  const leading = readLineLeadingSlug(specLine.line, specLine.text);
  return leading?.kind === SPEC_TREE_LEADING_SLUG_KIND.SLUG && leading.href !== undefined ? [leading.href] : [];
}

function testTagTargets(line: string): readonly string[] {
  return evidenceTagGroups(line).flatMap((groups) => {
    const href = groups[LINK_TAG_GROUP.HREF];
    return groups[LINK_TAG_GROUP.TEXT] === SPEC_TREE_EVIDENCE_LINK_TEXT.TEST && href !== undefined ? [href] : [];
  });
}

/** An audit tag linked to a document, the 3.x form whose link names the decision the audit reads. */
const LINKED_AUDIT_TAG_PATTERN = new RegExp(
  String.raw`\[(?:${alternation(Object.values(SPEC_TREE_AUDIT_TAG_TEXT))})\]\([^)]+\)`,
  "u",
);

function carriesAuditTag(text: string): boolean {
  return LINKED_AUDIT_TAG_PATTERN.test(withoutCodeSpans(text))
    || evidenceTagGroups(text).some((groups) => groups[LINK_TAG_GROUP.AUDIT_TEXT] !== undefined);
}

const INDENTED_LINE_PATTERN = /^\s+\S/u;
const RULE_LINE_SEPARATOR = " ";

type ListItem = { readonly lines: readonly string[]; readonly groupType: SpecTreeGroupType | undefined };

/** The top-level list items of a text outside fenced code blocks, each with its indented lines. */
function listItems(text: string): readonly ListItem[] {
  const items: { lines: string[]; groupType: SpecTreeGroupType | undefined }[] = [];
  let open = false;
  for (const specLine of specLines(text)) {
    if (specLine.fenced) continue;
    if (specLine.text.startsWith(SPEC_TREE_ASSERTION_BULLET_PREFIX)) {
      items.push({ lines: [specLine.text], groupType: specLine.groupType });
      open = true;
    } else if (open && INDENTED_LINE_PATTERN.test(specLine.text)) {
      items.at(-1)?.lines.push(specLine.text.trim());
    } else if (specLine.text.trim().length > 0) {
      open = false;
    }
  }
  return items;
}

/**
 * The text of every audit rule of a node spec or decision record, in document order. A rule is a
 * list item with its indented lines. Under a selection of the 3.x grammar, an audit rule carries an
 * audit tag on one of its lines: slugged, pathless, linked, or in the legacy review spelling. A
 * pathless tag stands at the end of its own line, whichever line follows. Under a selection of the
 * 4.0 grammar, it stands under an Audit heading.
 */
export function readSpecTreeAuditRules(text: string, selection: SpecTreeGrammarSelection): readonly string[] {
  const readsTags = selectsThreeXGrammar(selection);
  const readsRows = selectsFourZeroGrammar(selection);
  return listItems(text)
    .filter((item) =>
      (readsRows && item.groupType === SPEC_TREE_GROUP_TYPE.AUDIT) || (readsTags && item.lines.some(carriesAuditTag))
    )
    .map((item) => item.lines.join(RULE_LINE_SEPARATOR));
}

/** The rule slugs of a spec's slugged audit tags, in document order, each once. */
export function readSpecAuditTagSlugs(specText: string): readonly string[] {
  const slugs = new Set<string>();
  for (const specLine of specLines(specText)) {
    if (!isTagEligible(specLine)) continue;
    const groups = evidenceTagGroups(specLine.text).at(0);
    const slug = groups === undefined ? undefined : auditTagSlug(groups);
    if (slug !== undefined) slugs.add(slug);
  }
  return [...slugs];
}

/** The leading slugs of a spec's rows under an Audit group, in document order, each once. */
export function readSpecAuditRowSlugs(specText: string): readonly string[] {
  const slugs = new Set<string>();
  for (const specLine of specLines(specText)) {
    if (specLine.fenced || specLine.groupType !== SPEC_TREE_GROUP_TYPE.AUDIT) continue;
    const leading = readLineLeadingSlug(specLine.line, specLine.text);
    if (leading?.kind === SPEC_TREE_LEADING_SLUG_KIND.SLUG && leading.form === SPEC_TREE_LEADING_SLUG_FORM.ROW) {
      slugs.add(leading.token);
    }
  }
  return [...slugs];
}

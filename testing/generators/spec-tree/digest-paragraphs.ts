/**
 * Spec and decision bodies for the paragraph a Digest selects, each paired with the paragraph
 * expected from its construction.
 *
 * The definition keyword is stated here and not read from production, so a production constant
 * that changes leaves the expected paragraphs standing.
 *
 * @module generators/spec-tree/digest-paragraphs
 */

import * as fc from "fast-check";

import { sampleGeneratedValue } from "@testing/generators/sample";
import { type KindOpeningCase, kindOpeningCases } from "@testing/generators/spec-tree/kind-grammar";
import { SPEC_TREE_TEST_GENERATOR } from "@testing/generators/spec-tree/spec-tree";

const DEFINITION_KEYWORD = "DEFINES";
const BLANK_LINE = "\n";
const CASE_DEFINITION_COUNT = 3;
const MAX_DEFINITION_COUNT = 12;

/** A body below a title, and the paragraph its Digest holds, or none when the projection fails. */
export type DigestParagraphCase = {
  readonly label: string;
  readonly body: string;
  readonly expected: string | undefined;
};

function sampleSlugs(count: number): readonly string[] {
  return sampleGeneratedValue(
    fc.uniqueArray(SPEC_TREE_TEST_GENERATOR.sourceSlug(), { minLength: count, maxLength: count }),
  );
}

function keywordLine(keyword: string, subject: string): string {
  return `${keyword} ${subject}\n`;
}

function definitionLines(subject: string, count: number): string {
  return Array.from({ length: count }, (_, index) => keywordLine(DEFINITION_KEYWORD, `${subject} ${index}`)).join("");
}

function titledBody(title: string, paragraphs: readonly string[]): string {
  return [`# ${title}\n`, ...paragraphs].join(BLANK_LINE);
}

/** The kind opening cases, each with the keyword of another kind that differs from its own. */
export function kindOpeningCasesWithOtherKeyword(): readonly (KindOpeningCase & { readonly otherKeyword: string })[] {
  const cases = kindOpeningCases();
  return cases.map((each, index) => {
    const rotated = [...cases.slice(index + 1), ...cases.slice(0, index)];
    const other = rotated.find(({ expectedOpening }) => expectedOpening !== each.expectedOpening);
    if (other === undefined) throw new Error(`Expected a kind whose opening keyword differs from ${each.label}'s`);
    return { ...each, otherKeyword: other.expectedOpening };
  });
}

/** Each arrangement of definition lines, keyword lines, and other lines below the title of a node spec. */
export function openingLineCases(keyword: string, otherKeyword: string): readonly DigestParagraphCase[] {
  const [title, first, second, term] = sampleSlugs(4) as readonly [string, string, string, string];
  const further = `SO THAT readers of ${term}\nCAN find it\n`;
  const plain = `${keywordLine(keyword, first)}${further}`;
  const later = `${keywordLine(keyword, second)}${further}`;
  const defined = `${definitionLines(term, 1)}${plain}`;
  const severallyDefined = `${definitionLines(term, CASE_DEFINITION_COUNT)}${plain}`;
  const definitionsAlone = definitionLines(term, CASE_DEFINITION_COUNT);
  const neither = `The ${term} line has neither form.\n`;
  const arrangement = (
    label: string,
    paragraphs: readonly string[],
    expected: string | undefined,
  ): DigestParagraphCase => ({ label, body: titledBody(title, paragraphs), expected });
  return [
    arrangement("keyword-first", [plain], plain),
    arrangement("one-definition", [defined], defined),
    arrangement("several-definitions", [severallyDefined], severallyDefined),
    arrangement("defined-first", [defined, later], defined),
    arrangement("plain-first", [plain, `${definitionLines(term, 1)}${later}`], plain),
    arrangement("definitions-apart", [definitionsAlone, later], later),
    arrangement("line-before", [`${neither}${plain}`, later], later),
    arrangement("line-between", [`${definitionLines(term, 1)}${neither}${plain}`, later], later),
    arrangement("other-keyword", [`${definitionLines(term, 1)}${keywordLine(otherKeyword, first)}`, later], later),
    arrangement("definitions-only", [definitionsAlone], undefined),
  ];
}

/** An opening behind any number of definition lines, the counts beyond the mapped arrangements included. */
export function arbitraryDefinedOpening(keyword: string): fc.Arbitrary<{
  readonly body: string;
  readonly opening: string;
}> {
  return fc.record({
    title: SPEC_TREE_TEST_GENERATOR.sourceSlug(),
    subject: SPEC_TREE_TEST_GENERATOR.sourceSlug(),
    count: fc.integer({ min: 0, max: MAX_DEFINITION_COUNT }),
  }).map(({ title, subject, count }) => {
    const opening = `${definitionLines(subject, count)}${keywordLine(keyword, subject)}`;
    return { body: titledBody(title, [opening]), opening };
  });
}

/**
 * Lines that resemble a definition line or a keyword line and are neither: indented, with no space
 * after the keyword, and in another case. Each stands first in a paragraph that would otherwise be
 * the opening, ahead of the paragraph that is.
 */
export function nearKeywordLineCases(keyword: string): readonly DigestParagraphCase[] {
  const [title, first, second] = sampleSlugs(3) as readonly [string, string, string];
  const opening = keywordLine(keyword, second);
  const nearLines = (word: string): readonly (readonly [string, string])[] => [
    ["indented", `  ${keywordLine(word, first)}`],
    ["tab-indented", `\t${keywordLine(word, first)}`],
    ["glued", `${word}${first}\n`],
    ["tab-separated", `${word}\t${first}\n`],
    ["lowercased", keywordLine(word.toLowerCase(), first)],
  ];
  return [
    ...nearLines(DEFINITION_KEYWORD).map(([label, line]) => ({
      label: `${label} definition`,
      body: titledBody(title, [`${line}${keywordLine(keyword, first)}`, opening]),
      expected: opening,
    })),
    ...nearLines(keyword).map(([label, line]) => ({
      label: `${label} keyword`,
      body: titledBody(title, [`${definitionLines(first, 1)}${line}`, opening]),
      expected: opening,
    })),
  ];
}

/** Every Markdown block that is no prose paragraph, by name; some hold a blank line, which ends a source paragraph but not the block. */
export function nonProseBlocks(subject: string): Readonly<Record<string, string>> {
  return {
    "heading": `## ${subject} context\n`,
    "heading underlined with equals signs": `${subject}\n=====\n`,
    "heading underlined with hyphens": `${subject}\n---\n`,
    "table": `| ${subject} | value |\n| - | - |\n`,
    "table without outer pipes": `${subject} | value\n--- | ---\n1 | 2\n`,
    "bullet list": `- ${subject} item\n`,
    "bullet list holding a blank line": `- ${subject} item\n\n  ${subject} continued\n`,
    "ordered list": `1. ${subject} step\n`,
    "block quote": `> ${subject} quoted\n`,
    "fenced block": `\`\`\`\n${subject} code\n\`\`\`\n`,
    "fenced block holding a blank line": `\`\`\`\n${subject} code\n\n${subject} more code\n\`\`\`\n`,
    "tilde-fenced block holding a blank line": `~~~\n${subject} code\n\n${subject} more code\n~~~\n`,
    "thematic break": `***\n`,
    "indented code after a thematic break": `***\n\n    ${subject} code\n`,
    "HTML block": `<div>\n${subject} block\n</div>\n`,
    "HTML comment holding a blank line": `<!--\n${subject} note\n\n${subject} more\n-->\n`,
    "link definition": `[${subject}]: https://example.org\n`,
  };
}

/** Blocks a source never closes: Markdown reads everything below their first line as the block. */
export function unclosedBlocks(subject: string): Readonly<Record<string, string>> {
  return {
    "unclosed fence": `\`\`\`\n${subject} code\n`,
    "unclosed comment": `<!--\n${subject} note\n`,
  };
}

/**
 * Titled decision bodies in which the lines Markdown counts, or the paragraphs it joins, differ from
 * the source's own: carriage returns, and whitespace Markdown does not take for a blank line.
 */
export function decisionLineCases(title: string, statement: string): readonly DigestParagraphCase[] {
  const carriageReturns = (text: string): string => text.replaceAll("\n", "\r\n");
  const listed = `- ${title} item\n- ${title} further item\n`;
  return [
    {
      label: "carriage return and line feed",
      body: carriageReturns(titledBody(title, [listed, statement])),
      expected: carriageReturns(statement),
    },
    {
      label: "lone carriage return in a list",
      body: titledBody(title, [`- ${title}\r- ${title}\r- ${title}\n`, statement]),
      expected: statement,
    },
    {
      label: "no-break space alone on the line above",
      body: titledBody(title, [`\u00A0\n${statement}`]),
      expected: statement,
    },
    {
      label: "form feed alone on the line above",
      body: titledBody(title, [`\f\n${statement}`]),
      expected: statement,
    },
    {
      label: "text right below the title",
      body: `# ${title}\n${title} below the title.\n\n${statement}`,
      expected: statement,
    },
    {
      label: "list below text and a no-break space",
      body: titledBody(title, [statement]).replace("\n", `\n${title} below the title.\n\u00A0\n${listed}`),
      expected: statement,
    },
  ];
}

/** Front matter with one key: closed, and followed by nothing, or never closed and followed by a title. */
export function singleKeyFrontMatter(key: string, value: string): {
  readonly alone: string;
  readonly unterminated: string;
} {
  const open = `---\n${key}: ${value}\n`;
  return { alone: `${open}---\n`, unterminated: `${open}\n# ${value}\n` };
}

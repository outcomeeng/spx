/**
 * Harness for the leading-slug reader, the 4.0 row references, and the markdown leading-slug rule.
 *
 * Every read runs in memory: the reader takes a text, the row references come from a spec-tree
 * source that serves one node spec and its link target, and the markdown rule runs on the
 * parameters markdownlint hands a custom rule. No read reaches the file system.
 *
 * @module harnesses/spec-tree/leading-slug
 */

import {
  readSpecTree,
  readSpecTreeLeadingSlugs,
  selectSpecTreeGrammar,
  SPEC_TREE_ENTRY_TYPE,
  type SpecTreeEvidenceReference,
  type SpecTreeLeadingSlug,
  type SpecTreeSource,
} from "@/lib/spec-tree";
import {
  MARKDOWN_LEADING_SLUG_RULE_CONFIG,
  markdownLeadingSlugRule,
} from "@/validation/steps/markdown-leading-slug-rule";
import type { NodeSpecIdentity } from "@/validation/steps/markdown-node-spec-rule";
import type { LeadingSlugCase, RowReferenceCase } from "@testing/generators/spec-tree/leading-slug";

/** The opening token the reader reads on the case's line, or `undefined` when that line opens none. */
export function readCaseLeadingSlug(slugCase: LeadingSlugCase): SpecTreeLeadingSlug | undefined {
  return readSpecTreeLeadingSlugs(slugCase.lines.join("\n")).find(({ line }) => line === slugCase.line);
}

const NODE_DIRECTORY = "spx/21-capture.capability";
const NODE_SPEC_PATH = `${NODE_DIRECTORY}/capture.spec.md`;
const NODE_ID = "01a22a10-0000-7000-8000-000000000001";

/** The text of a node spec holding the case's row under its group heading. */
function rowCaseSpecText(rowCase: RowReferenceCase): string {
  return [
    "# Capture",
    "",
    ...(rowCase.groupHeading === undefined ? [] : [rowCase.groupHeading, ""]),
    rowCase.row,
    "",
  ].join("\n");
}

/** The evidence references a read of the case's one node spec yields under the case's declaration. */
export async function readRowCaseReferences(rowCase: RowReferenceCase): Promise<readonly SpecTreeEvidenceReference[]> {
  const texts = new Map<string, string>([[NODE_SPEC_PATH, rowCaseSpecText(rowCase)]]);
  if (rowCase.linkTarget !== undefined) texts.set(`${NODE_DIRECTORY}/${rowCase.linkTarget}`, rowCase.row);
  const selection = selectSpecTreeGrammar(rowCase.declaration);
  const source: SpecTreeSource = {
    async *entries() {
      yield {
        type: SPEC_TREE_ENTRY_TYPE.NODE,
        id: NODE_ID,
        kind: "capability",
        orderSegments: [21],
        slug: "capture",
        title: "Capture",
        ref: { id: NODE_SPEC_PATH, path: NODE_SPEC_PATH },
      };
    },
    async readText(ref) {
      const text = ref.path === undefined ? undefined : texts.get(ref.path);
      if (text === undefined) throw Object.assign(new Error(`no file ${ref.path}`), { code: "ENOENT" });
      return text;
    },
    grammarSelection: () => Promise.resolve(selection),
  };
  const snapshot = await readSpecTree({ source });
  return snapshot.allNodes.find(({ id }) => id === NODE_ID)?.evidenceReferences ?? [];
}

/** One error the markdown leading-slug rule reports. */
export type ReportedSlugError = { readonly line: number; readonly detail: string };

const PRODUCT_ROOT = "/product";

/** The file a rule run judges: its product-relative path and its body lines. */
export type RuleFile = { readonly path: string; readonly text: string };

/**
 * The errors the markdown leading-slug rule reports for one file, under a configuration that
 * selects the 4.0 grammar or not and lists the given node specs.
 */
export function judgeLeadingSlugs(
  file: RuleFile,
  options: { readonly selectsFourZero: boolean; readonly nodeSpecs: readonly NodeSpecIdentity[] },
): readonly ReportedSlugError[] {
  const errors: ReportedSlugError[] = [];
  const params = {
    name: `${PRODUCT_ROOT}/${file.path}`,
    config: {
      [MARKDOWN_LEADING_SLUG_RULE_CONFIG.ROOT_PATH]: PRODUCT_ROOT,
      [MARKDOWN_LEADING_SLUG_RULE_CONFIG.NODE_SPECS]: options.nodeSpecs,
      [MARKDOWN_LEADING_SLUG_RULE_CONFIG.SELECTS_FOUR_ZERO]: options.selectsFourZero,
    },
    lines: file.text.split("\n"),
    frontMatterLines: [],
  };
  markdownLeadingSlugRule.function(params as never, (error) => {
    errors.push({ line: error.lineNumber, detail: error.detail ?? "" });
  });
  return errors;
}

/** The identity of a canonical node spec at a product-relative path. */
export function nodeSpecIdentityAt(path: string): NodeSpecIdentity {
  return { path, canonical: true, id: NODE_ID };
}

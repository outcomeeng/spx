/**
 * Spec-tree leading-slug rule.
 *
 * Under a methodology declaration that selects the 4.0 grammar, a row or a
 * Mapping or Evaluate heading of a node spec or decision record opens with its
 * leading slug, which names its Assertion or rule once within the file. This
 * rule reports, for each node spec the rule configuration lists and each
 * decision record inside the spec tree, every leading slug that repeats an
 * earlier one of the file, every leading slug that is the reserved word, and
 * every opening token that breaks the slug grammar. The spec-tree library reads
 * the slugs; this rule declares no slug pattern of its own.
 *
 * @module validation/steps/markdown-leading-slug-rule
 */

import { relative, resolve, sep } from "node:path";

import { TRACKED_PATH_DIRECTORY_SEPARATOR } from "@/lib/git/tracked-paths";
import {
  DECISION_SUFFIXES,
  readSpecTreeLeadingSlugs,
  SPEC_TREE_LEADING_SLUG_KIND,
  SPEC_TREE_RESERVED_SLUG,
} from "@/lib/spec-tree";

import type { MarkdownlintCustomRule } from "./markdown-link-shape-rule";
import { MARKDOWN_NODE_SPEC_RULE_CONFIG, type NodeSpecIdentity } from "./markdown-node-spec-rule";

// =============================================================================
// CONSTANTS
// =============================================================================

export const MARKDOWN_LEADING_SLUG_RULE_NAME = "spx-leading-slugs";

/** Rule configuration keys: the product root, the node specs of the tree, and whether the 4.0 grammar is selected. */
export const MARKDOWN_LEADING_SLUG_RULE_CONFIG = {
  ROOT_PATH: MARKDOWN_NODE_SPEC_RULE_CONFIG.ROOT_PATH,
  NODE_SPECS: MARKDOWN_NODE_SPEC_RULE_CONFIG.NODE_SPECS,
  SELECTS_FOUR_ZERO: "selects_four_zero",
} as const;

export const LEADING_SLUG_DIAGNOSTICS = {
  REPEATED: "repeats the leading slug of an earlier row or heading of this file",
  RESERVED: "is the reserved word, which names no Assertion and no rule",
  MALFORMED:
    "breaks the slug grammar: each word starts with a lowercase letter and holds only lowercase letters and digits",
} as const;

// =============================================================================
// TYPES
// =============================================================================

interface LeadingSlugRuleParams {
  readonly name: string;
  readonly config: Readonly<Record<string, unknown>>;
  readonly lines: readonly string[];
}

// =============================================================================
// RULE
// =============================================================================

function citingFile(params: LeadingSlugRuleParams): string | undefined {
  const rootPath = params.config[MARKDOWN_LEADING_SLUG_RULE_CONFIG.ROOT_PATH];
  if (typeof rootPath !== "string") return undefined;
  return relative(rootPath, resolve(params.name)).split(sep).join(TRACKED_PATH_DIRECTORY_SEPARATOR);
}

function isNodeSpecIdentity(value: unknown): value is NodeSpecIdentity {
  return typeof value === "object" && value !== null && "path" in value;
}

function isJudgedFile(path: string, config: Readonly<Record<string, unknown>>): boolean {
  if (DECISION_SUFFIXES.some((suffix) => path.endsWith(suffix))) return true;
  const identities = config[MARKDOWN_LEADING_SLUG_RULE_CONFIG.NODE_SPECS];
  return Array.isArray(identities)
    && identities.some((identity) => isNodeSpecIdentity(identity) && identity.path === path);
}

function quoted(value: string): string {
  return `"${value}"`;
}

/**
 * The markdownlint custom rule judging the leading slugs of node specs and
 * decision records. A file is judged only when the configuration selects the
 * 4.0 grammar and the file is a listed node spec or a decision record.
 */
export const markdownLeadingSlugRule: MarkdownlintCustomRule = {
  names: [MARKDOWN_LEADING_SLUG_RULE_NAME],
  description: "Leading slugs of node specs and decision records should be unique, unreserved and in the slug grammar",
  tags: ["slugs"],
  parser: "none",
  function: (params, reportToMarkdownlint) => {
    const ruleParams = params as unknown as LeadingSlugRuleParams;
    if (ruleParams.config[MARKDOWN_LEADING_SLUG_RULE_CONFIG.SELECTS_FOUR_ZERO] !== true) return;
    const path = citingFile(ruleParams);
    if (path === undefined || !isJudgedFile(path, ruleParams.config)) return;

    const seen = new Set<string>();
    for (const leading of readSpecTreeLeadingSlugs(ruleParams.lines.join("\n"))) {
      if (leading.kind === SPEC_TREE_LEADING_SLUG_KIND.MALFORMED) {
        reportToMarkdownlint({
          lineNumber: leading.line,
          detail: `${quoted(leading.token)} ${LEADING_SLUG_DIAGNOSTICS.MALFORMED}`,
        });
        continue;
      }
      if (leading.token === SPEC_TREE_RESERVED_SLUG) {
        reportToMarkdownlint({
          lineNumber: leading.line,
          detail: `${quoted(leading.token)} ${LEADING_SLUG_DIAGNOSTICS.RESERVED}`,
        });
      }
      if (seen.has(leading.token)) {
        reportToMarkdownlint({
          lineNumber: leading.line,
          detail: `${quoted(leading.token)} ${LEADING_SLUG_DIAGNOSTICS.REPEATED}`,
        });
      }
      seen.add(leading.token);
    }
  },
};

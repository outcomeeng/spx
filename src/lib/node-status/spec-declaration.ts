import { join } from "node:path";

import { parse } from "yaml";

import { type FileTree, nodeFileTree } from "@/lib/file-system/file-tree";
import {
  parseSpecTreeNodeDirectoryName,
  readSpecAuditRowSlugs,
  readSpecAuditTagSlugs,
  SPEC_CONTEXT_SELECTED_METADATA_KEY,
  SPEC_TREE_CONFIG,
  SPEC_TREE_GRAMMAR,
  specDeclaresOnlyKeyedAuditAssertions,
  splitSpecContextFrontMatter,
} from "@/lib/spec-tree";

import { NODE_STATUS_DEFAULT_MALLEABILITY, NODE_STATUS_MALLEABILITY, type NodeStatusMalleability } from "./claim";

/** What a node's spec declares that its claim is measured against. */
export interface NodeSpecDeclaration {
  /** Product-relative path of the spec file. */
  readonly specPath: string;
  readonly malleability: NodeStatusMalleability;
  /** The rule slugs of the spec's `[audit:{rule-slug}]` assertions, in document order. */
  readonly auditRuleSlugs: readonly string[];
  /** The slugs of the spec's 4.0 Audit rows, `- {slug}:` lines under an `### Audit` heading, in document order. */
  readonly auditRowSlugs: readonly string[];
  /** Whether the spec declares Assertions and each is an Audit Assertion whose slug keys an `audit` entry. */
  readonly declaresOnlyKeyedAuditAssertions: boolean;
}

const MALLEABILITIES: ReadonlySet<string> = new Set(Object.values(NODE_STATUS_MALLEABILITY));

/**
 * Read a node's spec: the malleability its front matter declares (the absent field means the implementation
 * layer) and the audit rule slugs its assertions tag. A spec that cannot be read declares the defaults.
 */
export async function readNodeSpecDeclaration(
  productDir: string,
  nodeId: string,
  files: FileTree = nodeFileTree,
): Promise<NodeSpecDeclaration> {
  const nodePath = `${SPEC_TREE_CONFIG.ROOT_DIRECTORY}${SPEC_TREE_GRAMMAR.PATH_SEPARATOR}${nodeId}`;
  const directoryName = nodeId.slice(nodeId.lastIndexOf(SPEC_TREE_GRAMMAR.PATH_SEPARATOR) + 1);
  const slug = parseSpecTreeNodeDirectoryName(directoryName)?.slug ?? directoryName;
  const candidates = [
    SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX,
    SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX,
  ].map((suffix) => `${nodePath}${SPEC_TREE_GRAMMAR.PATH_SEPARATOR}${slug}${suffix}`);
  for (const specPath of candidates) {
    let source: string;
    try {
      source = await files.readText(join(productDir, specPath));
    } catch {
      continue;
    }
    return {
      specPath,
      malleability: declaredMalleability(source, specPath),
      auditRuleSlugs: readSpecAuditTagSlugs(source),
      auditRowSlugs: readSpecAuditRowSlugs(source),
      declaresOnlyKeyedAuditAssertions: specDeclaresOnlyKeyedAuditAssertions(source),
    };
  }
  return {
    specPath: candidates[candidates.length - 1] ?? nodePath,
    malleability: NODE_STATUS_DEFAULT_MALLEABILITY,
    auditRuleSlugs: [],
    auditRowSlugs: [],
    declaresOnlyKeyedAuditAssertions: false,
  };
}

function declaredMalleability(source: string, specPath: string): NodeStatusMalleability {
  const { frontMatter } = splitSpecContextFrontMatter(source, specPath);
  if (frontMatter === undefined) return NODE_STATUS_DEFAULT_MALLEABILITY;
  const metadata: unknown = parse(frontMatter);
  const declared = typeof metadata === "object" && metadata !== null
    ? (metadata as Readonly<Record<string, unknown>>)[SPEC_CONTEXT_SELECTED_METADATA_KEY]
    : undefined;
  return typeof declared === "string" && MALLEABILITIES.has(declared)
    ? (declared as NodeStatusMalleability)
    : NODE_STATUS_DEFAULT_MALLEABILITY;
}

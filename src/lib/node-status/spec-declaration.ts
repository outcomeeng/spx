import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { parse } from "yaml";

import {
  parseSpecTreeNodeDirectoryName,
  SPEC_CONTEXT_SELECTED_METADATA_KEY,
  SPEC_TREE_CONFIG,
  SPEC_TREE_EVIDENCE_KEY_KIND,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_VERIFICATION_TYPE,
  type SpecTreeEvidenceReference,
  splitSpecContextFrontMatter,
} from "@/lib/spec-tree";

import { NODE_STATUS_DEFAULT_MALLEABILITY, NODE_STATUS_MALLEABILITY, type NodeStatusMalleability } from "./claim";

const TEXT_ENCODING = "utf8";

/** What a node's spec declares that its claim is measured against. */
export interface NodeSpecDeclaration {
  /** Product-relative path of the spec file. */
  readonly specPath: string;
  readonly malleability: NodeStatusMalleability;
  /** The keys of the audit references the spec-tree reader reads from the spec, in document order, each once. */
  readonly auditSlugs: readonly string[];
  /** How many audit references the spec-tree reader reads from the spec with no rule slug to key them. */
  readonly unkeyedAudits: number;
}

const MALLEABILITIES: ReadonlySet<string> = new Set(Object.values(NODE_STATUS_MALLEABILITY));

/**
 * Read a node's spec declaration: the malleability its front matter declares (the absent field means the
 * implementation layer), and the audit slugs of the keyed audit references the spec-tree reader read from the
 * spec, with the count of its unkeyed ones. A spec that cannot be read declares the default malleability.
 */
export async function readNodeSpecDeclaration(
  productDir: string,
  nodeId: string,
  evidenceReferences: readonly SpecTreeEvidenceReference[],
): Promise<NodeSpecDeclaration> {
  const audit = auditDeclaration(evidenceReferences);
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
      source = await readFile(join(productDir, specPath), TEXT_ENCODING);
    } catch {
      continue;
    }
    return { specPath, malleability: declaredMalleability(source, specPath), ...audit };
  }
  return {
    specPath: candidates[candidates.length - 1] ?? nodePath,
    malleability: NODE_STATUS_DEFAULT_MALLEABILITY,
    ...audit,
  };
}

function auditDeclaration(
  evidenceReferences: readonly SpecTreeEvidenceReference[],
): Pick<NodeSpecDeclaration, "auditSlugs" | "unkeyedAudits"> {
  const slugs = new Set<string>();
  let unkeyedAudits = 0;
  for (const reference of evidenceReferences) {
    if (reference.verificationType !== SPEC_TREE_VERIFICATION_TYPE.AUDIT) continue;
    if (reference.key.kind === SPEC_TREE_EVIDENCE_KEY_KIND.SLUG) slugs.add(reference.key.slug);
    else unkeyedAudits += 1;
  }
  return { auditSlugs: [...slugs], unkeyedAudits };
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

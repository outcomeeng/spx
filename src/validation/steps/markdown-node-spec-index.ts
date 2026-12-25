/**
 * Node-spec identity index for the markdown node-spec rule.
 *
 * Reads the `id` of every spec the spec-tree library recognizes under the
 * spec-tree root from the directory, tracked or not, so a run that validates a
 * subset of the tree still sees every identity and a newly authored spec
 * git has not yet seen is judged like any other.
 *
 * @module validation/steps/markdown-node-spec-index
 */

import type { FileTree } from "@/lib/file-system/file-tree";
import {
  createFilesystemSpecTreeSource,
  selectsFourZeroGrammar,
  selectsThreeXGrammar,
  SPEC_TREE_CONFIG,
  SPEC_TREE_ENTRY_TYPE,
  SPEC_TREE_FRONT_MATTER_KIND_KEY,
  SPEC_TREE_GRAMMAR,
  type SpecTreeGrammarSelection,
  type SpecTreeNodeSourceEntry,
  type SpecTreeProductSourceEntry,
  splitSpecContextFrontMatter,
} from "@/lib/spec-tree";

import {
  declaredText,
  NODE_SPEC_FRONT_MATTER_KEY,
  type NodeSpecIdentity,
  parseFrontMatterMapping,
} from "./markdown-node-spec-rule";

function declaredFrontMatter(
  text: string,
  path: string,
): { readonly id: string | undefined; readonly kind: string | undefined } {
  try {
    const { frontMatter } = splitSpecContextFrontMatter(text, path);
    if (frontMatter === undefined) return { id: undefined, kind: undefined };
    const mapping = parseFrontMatterMapping(frontMatter);
    return {
      id: declaredText(mapping?.[NODE_SPEC_FRONT_MATTER_KEY.ID]),
      kind: declaredText(mapping?.[SPEC_TREE_FRONT_MATTER_KIND_KEY]),
    };
  } catch {
    return { id: undefined, kind: undefined };
  }
}

function requiresCanonicalId(
  entry: SpecTreeNodeSourceEntry | SpecTreeProductSourceEntry,
  path: string,
  kind: string | undefined,
  selection: SpecTreeGrammarSelection,
): boolean {
  if (path.endsWith(SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX)) return true;
  if (!selectsFourZeroGrammar(selection)) return false;
  if (entry.type === SPEC_TREE_ENTRY_TYPE.NODE) {
    return entry.kind === SPEC_TREE_CONFIG.PRODUCT.KIND && path.endsWith(SPEC_TREE_GRAMMAR.PRODUCT_SUFFIX);
  }
  if (!path.endsWith(SPEC_TREE_GRAMMAR.PRODUCT_SUFFIX)) return false;
  return !selectsThreeXGrammar(selection) || kind === SPEC_TREE_CONFIG.PRODUCT.KIND;
}

/** The identity of every product spec and node spec under the spec-tree root. */
export async function readNodeSpecIdentities(
  productDir: string,
  selection: SpecTreeGrammarSelection,
  files?: FileTree,
): Promise<readonly NodeSpecIdentity[]> {
  const source = createFilesystemSpecTreeSource({
    productDir,
    selection,
    ...(files === undefined ? {} : { files }),
  });
  const identities: NodeSpecIdentity[] = [];
  for await (const entry of source.entries()) {
    const isSpec = entry.type === SPEC_TREE_ENTRY_TYPE.NODE || entry.type === SPEC_TREE_ENTRY_TYPE.PRODUCT;
    const path = entry.ref?.path;
    if (!isSpec || path === undefined || source.readText === undefined || entry.ref === undefined) continue;
    let text: string;
    try {
      text = await source.readText(entry.ref);
    } catch {
      continue;
    }
    const { id, kind } = declaredFrontMatter(text, path);
    identities.push({
      path,
      canonical: requiresCanonicalId(entry, path, kind, selection),
      id,
    });
  }
  return identities;
}

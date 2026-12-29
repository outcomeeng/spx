import { posix } from "node:path";

import MarkdownIt from "markdown-it";

import {
  compareSpecContextOrdinal,
  readSpecTreeDeclaredRootKind,
  recognizeSpecTreeFilesystemEntry,
  resolveSpecTreePathOwnership,
  selectsThreeXGrammar,
  SPEC_TREE_ASSERTIONS_HEADING,
  SPEC_TREE_ENTRY_TYPE,
  SPEC_TREE_EVIDENCE_KEY_KIND,
  SPEC_TREE_EVIDENCE_LINK_TEXT,
  SPEC_TREE_EVIDENCE_TARGET,
  SPEC_TREE_FILESYSTEM_RECORD_TYPE,
  SPEC_TREE_LINK_KIND,
  SPEC_TREE_PATH_OWNERSHIP_RESULT_KIND,
  SPEC_TREE_ROOT_PREFIX,
  SPEC_TREE_VERIFICATION_TYPE,
  type SpecTreeGrammarSelection,
  specTreeLinkGrammar,
  type SpecTreeNode,
  type SpecTreeSnapshot,
  type SpecTreeSourceEntry,
} from "@/lib/spec-tree";

import { encodeReleasePromptData } from "./prompt-data";
import type { ReleaseData } from "./release-data";

const TEST_LINK_PATTERN = new RegExp(String.raw`\[${SPEC_TREE_EVIDENCE_LINK_TEXT.TEST}\]\(([^)]+)\)`, "gu");
const INLINE_CODE_PATTERN = /`([^`]+)`/gu;
const FENCE_OPEN_PATTERN = /^ {0,3}(`{3,}|~{3,})/u;
const FENCE_CLOSE_PATTERN = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u;
const HEADING_LEVEL_TWO_PREFIX = "## ";
const AUDIT_TAG = "[audit";
const MARKDOWN_LINK_OPEN_TOKEN = "link_open";
const MARKDOWN_LINK_HREF_ATTRIBUTE = "href";

export const RELEASE_CONTEXT_KIND = {
  PRODUCT: "product",
  DECISION: "decision",
  SPECIFICATION: "specification",
} as const;

export interface ReleaseContextDocument {
  readonly kind: (typeof RELEASE_CONTEXT_KIND)[keyof typeof RELEASE_CONTEXT_KIND];
  readonly path: string;
  readonly content: string;
}

export type ReleaseProductContext = readonly ReleaseContextDocument[];

export interface ReleaseEndpointPathOwnership {
  readonly path: string;
  readonly classifiedAsSource: boolean;
  readonly candidateNodeIds: readonly string[];
  readonly governingNodeId?: string;
  /** The product root governs the path: a root decision claims it and no node candidate exists. */
  readonly governedByProduct?: boolean;
}

export interface ReleaseOwnershipContextSelection {
  readonly nodeIds: readonly string[];
  readonly unresolvedPaths: readonly string[];
}

export interface ReleaseSourceInput {
  readonly releaseData: ReleaseData;
  readonly productContext?: ReleaseProductContext;
}

export type ReleaseContextReader = (
  productDir: string,
  releaseData: ReleaseData,
) => Promise<ReleaseProductContext>;

export const RELEASE_SOURCE_DATA_BLOCK_OPEN = "<release-source>";
export const RELEASE_SOURCE_DATA_BLOCK_CLOSE = "</release-source>";

export function selectReleaseOwnershipContext(
  changedPaths: readonly string[],
  endpointOwnership: readonly ReleaseEndpointPathOwnership[],
): ReleaseOwnershipContextSelection {
  const nodeIds = new Set<string>();
  const unresolvedPaths: string[] = [];
  for (const path of changedPaths) {
    const endpointResults = endpointOwnership.filter((result) => result.path === path);
    if (!endpointResults.some((result) => result.classifiedAsSource)) continue;
    const resolved = endpointResults.filter((result) =>
      result.candidateNodeIds.length > 0 || result.governedByProduct === true
    );
    if (resolved.length === 0) {
      unresolvedPaths.push(path);
      continue;
    }
    for (const result of resolved) {
      for (const candidateNodeId of result.candidateNodeIds) nodeIds.add(candidateNodeId);
      if (result.governingNodeId !== undefined) nodeIds.add(result.governingNodeId);
    }
  }
  return { nodeIds: [...nodeIds], unresolvedPaths };
}

export function formatReleaseSourceInput(input: ReleaseSourceInput): string {
  return [
    RELEASE_SOURCE_DATA_BLOCK_OPEN,
    encodeReleasePromptData({ productContext: input.productContext ?? [], releaseData: input.releaseData }),
    RELEASE_SOURCE_DATA_BLOCK_CLOSE,
  ].join("\n");
}

/** A declaration document read from one release endpoint, paired with the node that owns it. */
export interface ReleaseEndpointDeclaration {
  readonly path: string;
  readonly ownerNodeId: string;
  readonly content: string;
}

/**
 * Spec-tree source entries for the committed paths of one release endpoint, in ordinal order,
 * classified by the grammar selection the endpoint's own committed methodology declaration derives.
 */
export async function* committedSpecTreeEntries(
  paths: readonly string[],
  selection: SpecTreeGrammarSelection,
  readCommittedText: (path: string) => Promise<string>,
): AsyncIterable<SpecTreeSourceEntry> {
  const files = paths
    .filter((path) => path.startsWith(SPEC_TREE_ROOT_PREFIX))
    .map((path) => path.slice(SPEC_TREE_ROOT_PREFIX.length));
  const directories = new Set<string>();
  for (const file of files) {
    let directory = posix.dirname(file);
    while (directory !== ".") {
      directories.add(directory);
      directory = posix.dirname(directory);
    }
  }
  yield* walkCommittedDirectory("", undefined, directories, new Set(files), selection, readCommittedText);
}

async function* walkCommittedDirectory(
  directory: string,
  parentId: string | undefined,
  directories: ReadonlySet<string>,
  files: ReadonlySet<string>,
  selection: SpecTreeGrammarSelection,
  readCommittedText: (path: string) => Promise<string>,
): AsyncIterable<SpecTreeSourceEntry> {
  const children = [
    ...[...directories].filter((path) => parentDirectory(path) === directory).map((path) => ({
      path,
      directory: true,
    })),
    ...[...files].filter((path) => parentDirectory(path) === directory).map((path) => ({ path, directory: false })),
  ].sort((left, right) => compareSpecContextOrdinal(posix.basename(left.path), posix.basename(right.path)));

  for (const child of children) {
    const sourceEntry = await recognizeCommittedChild(child, parentId, selection, readCommittedText);
    if (sourceEntry !== null) yield sourceEntry;
    if (child.directory && (sourceEntry === null || sourceEntry.type === SPEC_TREE_ENTRY_TYPE.NODE)) {
      yield* walkCommittedDirectory(
        child.path,
        sourceEntry?.type === SPEC_TREE_ENTRY_TYPE.NODE ? sourceEntry.id : parentId,
        directories,
        files,
        selection,
        readCommittedText,
      );
    }
  }
}

async function recognizeCommittedChild(
  child: { readonly path: string; readonly directory: boolean },
  parentId: string | undefined,
  selection: SpecTreeGrammarSelection,
  readCommittedText: (path: string) => Promise<string>,
): Promise<SpecTreeSourceEntry | null> {
  const declaredKind = child.directory ? undefined : await readSpecTreeDeclaredRootKind({
    relativePath: child.path,
    selection,
    readText: () => readCommittedText(`${SPEC_TREE_ROOT_PREFIX}${child.path}`),
  });
  return recognizeSpecTreeFilesystemEntry({
    type: child.directory ? SPEC_TREE_FILESYSTEM_RECORD_TYPE.DIRECTORY : SPEC_TREE_FILESYSTEM_RECORD_TYPE.FILE,
    relativePath: child.path,
    ...(parentId === undefined ? {} : { parentId }),
    ...(declaredKind === undefined ? {} : { declaredKind }),
  }, { schemaVersions: selection.known, selectedVersions: selection.selected });
}

function parentDirectory(path: string): string {
  const directory = posix.dirname(path);
  return directory === "." ? "" : directory;
}

/**
 * Reduces claimed identities for one source path into that endpoint's ownership record. A claim
 * carrying the product's own identity comes from a root decision and, with no node candidate,
 * attributes the path to the product root instead of leaving it unresolved.
 */
export function reduceEndpointClaims(
  snapshot: SpecTreeSnapshot,
  path: string,
  claimedNodeIds: readonly string[],
): ReleaseEndpointPathOwnership {
  const ownership = resolveSpecTreePathOwnership(snapshot, path, claimedNodeIds);
  if (ownership.kind === SPEC_TREE_PATH_OWNERSHIP_RESULT_KIND.UNRESOLVED) {
    const rootClaim = snapshot.product !== null && claimedNodeIds.includes(snapshot.product.id);
    return { path, classifiedAsSource: true, candidateNodeIds: [], ...(rootClaim ? { governedByProduct: true } : {}) };
  }
  const governingNodeId = snapshot.allNodes.some(({ id }) => id === ownership.governingOwner.id)
    ? ownership.governingOwner.id
    : undefined;
  return {
    path,
    classifiedAsSource: true,
    candidateNodeIds: ownership.candidates.map(({ id }) => id),
    ...(governingNodeId === undefined ? {} : { governingNodeId }),
  };
}

type OwnerClaim = { readonly path: string; readonly ownerNodeId: string };

function snapshotLinkedTestClaims(snapshot: SpecTreeSnapshot): readonly OwnerClaim[] {
  return snapshot.allNodes.flatMap((node) => {
    const specificationPath = node.ref?.path;
    if (specificationPath === undefined) return [];
    const specDir = posix.dirname(specificationPath);
    return node.evidenceReferences.flatMap((reference): readonly OwnerClaim[] => {
      if (
        reference.verificationType !== SPEC_TREE_VERIFICATION_TYPE.TEST
        || reference.key.kind !== SPEC_TREE_EVIDENCE_KEY_KIND.PATH
        || reference.target !== SPEC_TREE_EVIDENCE_TARGET.RESOLVED
      ) {
        return [];
      }
      return [{ path: posix.normalize(posix.join(specDir, reference.key.path)), ownerNodeId: node.id }];
    });
  });
}

function assertionLinesOutsideFences(content: string): readonly string[] {
  const result: string[] = [];
  let inAssertions = false;
  let fenceChar: string | undefined;
  let fenceLength = 0;
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (fenceChar !== undefined) {
      const closeFence = FENCE_CLOSE_PATTERN.exec(line);
      if (closeFence !== null && closeFence[1][0] === fenceChar && closeFence[1].length >= fenceLength) {
        fenceChar = undefined;
      }
      continue;
    }
    const openFence = FENCE_OPEN_PATTERN.exec(line);
    if (openFence !== null) {
      fenceChar = openFence[1][0];
      fenceLength = openFence[1].length;
      continue;
    }
    if (trimmed === SPEC_TREE_ASSERTIONS_HEADING) {
      inAssertions = true;
      continue;
    }
    if (trimmed.startsWith(HEADING_LEVEL_TWO_PREFIX)) {
      inAssertions = false;
      continue;
    }
    if (inAssertions) result.push(line.replace(INLINE_CODE_PATTERN, ""));
  }
  return result;
}

function threeXLinkedTestClaims(
  specifications: readonly ReleaseEndpointDeclaration[],
  selection: SpecTreeGrammarSelection,
): readonly OwnerClaim[] {
  const grammar = specTreeLinkGrammar(selection);
  return specifications.flatMap((specification) =>
    assertionLinesOutsideFences(specification.content).flatMap((line) =>
      [...line.matchAll(TEST_LINK_PATTERN)].flatMap((match): readonly OwnerClaim[] => {
        const link = grammar.parseSpecTreeLink(match[1]);
        if (link.kind !== SPEC_TREE_LINK_KIND.NODE_LOCAL) return [];
        const resolved = grammar.resolveSpecTreeLink(specification.path, link);
        return resolved === null ? [] : [{ path: resolved, ownerNodeId: specification.ownerNodeId }];
      })
    )
  );
}

function groupOwners(claims: readonly OwnerClaim[]): ReadonlyMap<string, readonly string[]> {
  const owners = new Map<string, Set<string>>();
  for (const { path, ownerNodeId } of claims) {
    const pathOwners = owners.get(path) ?? new Set<string>();
    pathOwners.add(ownerNodeId);
    owners.set(path, pathOwners);
  }
  return new Map([...owners].map(([path, pathOwners]) => [path, [...pathOwners]]));
}

/**
 * Maps each linked test path to the nodes whose specifications link it: every resolved test
 * reference the spec-tree snapshot carries under the endpoint's grammar, plus every node-local
 * 3.x test tag link under assertions when the endpoint's selection admits the 3.x grammar so
 * multi-tag lines keep every owner.
 */
export function linkedTestOwners(
  snapshot: SpecTreeSnapshot,
  specifications: readonly ReleaseEndpointDeclaration[],
  selection?: SpecTreeGrammarSelection,
): ReadonlyMap<string, readonly string[]> {
  const claims = [
    ...snapshotLinkedTestClaims(snapshot),
    ...(selection !== undefined && selectsThreeXGrammar(selection)
      ? threeXLinkedTestClaims(specifications, selection)
      : []),
  ];
  return groupOwners(claims);
}

/** Maps each changed path an audit declaration names in inline code to the nodes declaring it. */
export function auditDeclarationOwners(
  declarations: readonly ReleaseEndpointDeclaration[],
  changedPaths: readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const owners = new Map<string, Set<string>>();
  for (const declaration of declarations) {
    for (const line of declaration.content.split("\n")) {
      if (!line.includes(AUDIT_TAG)) continue;
      const references = new Set([...line.matchAll(INLINE_CODE_PATTERN)].map((match) => match[1]));
      for (const path of changedPaths) {
        if (!references.has(path)) continue;
        const pathOwners = owners.get(path) ?? new Set<string>();
        pathOwners.add(declaration.ownerNodeId);
        owners.set(path, pathOwners);
      }
    }
  }
  return new Map([...owners].map(([path, pathOwners]) => [path, [...pathOwners]]));
}

/**
 * Parses Markdown with link destinations kept exactly as written, so a citation resolves against
 * the literal path the author linked rather than its percent-encoded form.
 */
function createCitationMarkdownParser(): MarkdownIt {
  const parser = new MarkdownIt();
  parser.normalizeLink = (url) => url;
  return parser;
}

const CITATION_MARKDOWN_PARSER = createCitationMarkdownParser();

/**
 * Decision paths a document cites through Markdown links, in first-appearance order. A link binds
 * when its destination is tree-absolute from `spx/` or node-local to the citing document's
 * directory and names a decision file; a destination that climbs with `../`, starts at `/`, or
 * carries a URL scheme binds nothing, and a decision path written as text — bare or in an inline
 * code span — is no link.
 */
export function extractDecisionLinkCitations(
  documentPath: string,
  content: string,
  selection: SpecTreeGrammarSelection,
): readonly string[] {
  const grammar = specTreeLinkGrammar(selection);
  const citations = new Set<string>();
  for (const block of CITATION_MARKDOWN_PARSER.parse(content, {})) {
    for (const token of block.children ?? []) {
      if (token.type !== MARKDOWN_LINK_OPEN_TOKEN) continue;
      const href = token.attrGet(MARKDOWN_LINK_HREF_ATTRIBUTE);
      if (href === null) continue;
      const citedPath = grammar.resolveSpecTreeDecisionCitation(documentPath, href);
      if (citedPath !== null) citations.add(citedPath);
    }
  }
  return [...citations];
}

/** Nodes whose own directory holds a changed path. */
export function changedContextTargets(
  snapshot: SpecTreeSnapshot,
  changedPaths: readonly string[],
): readonly SpecTreeNode[] {
  return snapshot.allNodes.filter((node) => {
    const path = node.ref?.path;
    return path !== undefined && changedPaths.some((changed) => changed.startsWith(`${posix.dirname(path)}/`));
  });
}

export function uniqueNodes(nodes: readonly SpecTreeNode[]): readonly SpecTreeNode[] {
  const seen = new Set<string>();
  return nodes.filter((node) => {
    if (seen.has(node.id)) return false;
    seen.add(node.id);
    return true;
  });
}

export function hasSpecTree(snapshot: SpecTreeSnapshot): boolean {
  return snapshot.product !== null || snapshot.allNodes.length > 0 || snapshot.decisions.length > 0;
}

/** Orders context documents by kind — product, decisions, specifications — preserving insertion order within a kind. */
export function orderReleaseContextDocuments(documents: Iterable<ReleaseContextDocument>): ReleaseProductContext {
  const all = [...documents];
  return Object.values(RELEASE_CONTEXT_KIND).flatMap((kind) => all.filter((document) => document.kind === kind));
}

/**
 * Generators for release endpoints whose changed source files are owned through linked tests:
 * single and multi-tag 3.x test links, 4.0 row and Mapping heading test links, forbidden climbing
 * links, one test linked by two specs, and multi-file batched reachability scans.
 *
 * @module generators/release/ownership-forms
 */

import { posix } from "node:path";

import fc from "fast-check";

import { TEST_RELEVANT_SOURCE_ROOT_PREFIX } from "@/config/source-roots";
import type { ReleaseEndpointDeclaration } from "@/domains/release/product-context";
import type { ReleaseData } from "@/domains/release/release-data";
import {
  KIND_REGISTRY,
  renderSpecTreeRootFrontMatter,
  SPEC_TREE_ASSERTIONS_HEADING,
  SPEC_TREE_CONFIG,
  SPEC_TREE_EVIDENCE_KEY_KIND,
  SPEC_TREE_EVIDENCE_LINK_TEXT,
  SPEC_TREE_EVIDENCE_TARGET,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_METHODOLOGY_LINE,
  SPEC_TREE_NODE_STATE,
  SPEC_TREE_VERIFICATION_TYPE,
  type SpecTreeGrammarSelection,
  type SpecTreeMethodologyDeclaration,
  type SpecTreeNode,
  type SpecTreeSnapshot,
} from "@/lib/spec-tree";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { arbitraryRuleSlug } from "@testing/generators/spec-tree/evidence-references";
import { SPEC_TREE_TEST_GENERATOR, specTreeGrammarSelectionForLine } from "@testing/generators/spec-tree/spec-tree";

import {
  RELEASE_OWNERSHIP_FIXTURE_CONTENT,
  type ReleaseEndpointFile,
  releaseEndpointMethodologyDeclaration,
  type ReleaseEndpointSource,
  releaseOwnershipSourceContent,
  releaseOwnershipSourceImport,
} from "./product-context";
import { RELEASE_TEST_GENERATOR } from "./release";

interface EndpointGrammar {
  readonly label: string;
  readonly declaration: SpecTreeMethodologyDeclaration & { readonly version: string };
  readonly admitsThreeX: boolean;
  readonly admitsFourZero: boolean;
}

/** The three grammar selections an endpoint's declaration makes. */
const ENDPOINT_GRAMMARS: readonly EndpointGrammar[] = [
  {
    label: "3.2",
    declaration: { version: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO },
    admitsThreeX: true,
    admitsFourZero: false,
  },
  {
    label: "4.0",
    declaration: { version: SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO },
    admitsThreeX: false,
    admitsFourZero: true,
  },
  {
    label: "4.0 migrating from 3.2",
    declaration: {
      version: SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO,
      migratingFrom: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
    },
    admitsThreeX: true,
    admitsFourZero: true,
  },
];

/** A written test-link form: its lines, rendered from a drawn slug and the test paths it links. */
interface WrittenForm {
  readonly label: string;
  readonly fourZero: boolean;
  readonly lines: (slug: string, path: string, firstOtherPath: string, secondOtherPath: string) => readonly string[];
}

const TEST_TAG = `[${SPEC_TREE_EVIDENCE_LINK_TEXT.TEST}]`;
const SOURCE_EXTENSION = `.${SPEC_TREE_GRAMMAR.EVIDENCE.TAILS.TYPESCRIPT.at(-1)}`;

const TEST_LINK_FORMS: readonly WrittenForm[] = [
  {
    label: "a test tag",
    fourZero: false,
    lines: (_slug, path) => ["### Compliance", "", `- ALWAYS: behavior stays covered (${TEST_TAG}(${path}))`],
  },
  {
    label: "the middle test tag of a three-tag line",
    fourZero: false,
    lines: (_slug, path, firstOtherPath, secondOtherPath) => [
      "### Compliance",
      "",
      `- ALWAYS: behavior stays covered (${TEST_TAG}(${firstOtherPath}), ${TEST_TAG}(${path}), ${TEST_TAG}(${secondOtherPath}))`,
    ],
  },
  {
    label: "the slug of a row",
    fourZero: true,
    lines: (
      slug,
      path,
    ) => ["### Test.Compliance: behavior", "", `- [${slug}](${path}): ALWAYS: behavior stays covered.`],
  },
  {
    label: "the slug of a Mapping heading",
    fourZero: true,
    lines: (slug, path) => [`### Test.Mapping: [${slug}](${path})`, "", "Every input maps to its output."],
  },
];

/** One endpoint grammar with one written test-link form, and whether the grammar admits the form. */
export interface OwnershipFormCase {
  readonly label: string;
  readonly grammar: EndpointGrammar;
  readonly form: WrittenForm;
  readonly admitted: boolean;
}

export const TEST_LINK_FORM_CASES: readonly OwnershipFormCase[] = ENDPOINT_GRAMMARS.flatMap((grammar) =>
  TEST_LINK_FORMS.map((form) => ({
    label: `${form.label} at a ${grammar.label} endpoint`,
    grammar,
    form,
    admitted: form.fourZero ? grammar.admitsFourZero : grammar.admitsThreeX,
  }))
);

/** An endpoint whose one changed source file has at most one owner, written in the case's form. */
export interface OwnershipFormScenario {
  readonly endpoints: readonly ReleaseEndpointSource[];
  readonly releaseData: ReleaseData;
  readonly changedSourcePath: string;
  /** The node specifications the release context holds; `undefined` when no owner exists and the release fails. */
  readonly expectedSpecificationPaths: readonly string[] | undefined;
}

interface EndpointLayout {
  readonly productPath: string;
  readonly productText: string;
  readonly specificationPath: string;
  readonly nodeDirectory: string;
}

const NODE_INDEX = 20;
const LATER_NODE_INDEX = 30;
const LINE_BREAK = "\n";

function indexedName(index: number, slug: string, suffix: string): string {
  return `${index}${SPEC_TREE_GRAMMAR.ORDER.SEPARATOR}${slug}${suffix}`;
}

function endpointLayout(
  grammar: EndpointGrammar,
  names: { readonly product: string; readonly node: string; readonly rootId: string },
  index: number,
): EndpointLayout {
  const root = SPEC_TREE_CONFIG.ROOT_DIRECTORY;
  const suffix = grammar.admitsFourZero ? KIND_REGISTRY.capability.suffix : KIND_REGISTRY.enabler.suffix;
  const specSuffix = grammar.admitsFourZero
    ? SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX
    : SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX;
  const nodeDirectory = posix.join(root, indexedName(index, names.node, suffix));
  return {
    productPath: posix.join(
      root,
      grammar.admitsFourZero ? `${names.product}${specSuffix}` : `${names.product}${SPEC_TREE_CONFIG.PRODUCT.SUFFIX}`,
    ),
    productText: grammar.admitsFourZero
      ? `${renderSpecTreeRootFrontMatter({ id: names.rootId })}\n# ${names.product}\n`
      : `# ${names.product}\n`,
    specificationPath: posix.join(nodeDirectory, `${names.node}${specSuffix}`),
    nodeDirectory,
  };
}

function specificationText(slug: string, assertionLines: readonly string[]): string {
  return [
    `# ${slug}`,
    "",
    `PROVIDES ${slug}`,
    "SO THAT products",
    "CAN release it",
    "",
    SPEC_TREE_ASSERTIONS_HEADING,
    "",
    ...assertionLines,
    "",
  ].join(LINE_BREAK);
}

function testFileName(slug: string): string {
  const { MODES, LEVELS, TAILS, SEGMENT_SEPARATOR } = SPEC_TREE_GRAMMAR.EVIDENCE;
  return [slug, MODES[0], LEVELS[0], ...TAILS.TYPESCRIPT].join(SEGMENT_SEPARATOR);
}

function sourceFilePath(slug: string): string {
  return `${TEST_RELEVANT_SOURCE_ROOT_PREFIX.SOURCE}${slug}${SOURCE_EXTENSION}`;
}

function drawnNames() {
  return fc.record({
    slugs: fc.uniqueArray(arbitraryPathSegment(), { minLength: 7, maxLength: 7 }),
    ruleSlug: arbitraryRuleSlug(),
    rootId: SPEC_TREE_TEST_GENERATOR.sourceId(),
    releaseData: RELEASE_TEST_GENERATOR.releaseData(),
  });
}

function singleEndpointScenario(
  formCase: OwnershipFormCase,
  layout: EndpointLayout,
  names: {
    readonly product: string;
    readonly laterNode: string;
    readonly source: string;
    readonly rootId: string;
    readonly releaseData: ReleaseData;
  },
  owningFiles: readonly ReleaseEndpointFile[],
  ownerSpecificationPaths: readonly string[],
): OwnershipFormScenario {
  const { product, laterNode, source, rootId, releaseData } = names;
  const later = endpointLayout(formCase.grammar, { product, node: laterNode, rootId }, LATER_NODE_INDEX);
  const changedSourcePath = sourceFilePath(source);
  const { version, migratingFrom } = formCase.grammar.declaration;
  return {
    endpoints: [{
      ref: releaseData.releaseRef,
      files: [
        releaseEndpointMethodologyDeclaration(version, migratingFrom),
        { path: layout.productPath, content: layout.productText },
        { path: TYPESCRIPT_MARKER, content: RELEASE_OWNERSHIP_FIXTURE_CONTENT.TYPESCRIPT_CONFIG },
        { path: later.specificationPath, content: specificationText(laterNode, []) },
        { path: changedSourcePath, content: releaseOwnershipSourceContent(1) },
        ...owningFiles,
      ],
    }],
    releaseData: { ...releaseData, previousTag: null, changedPaths: [changedSourcePath] },
    changedSourcePath,
    expectedSpecificationPaths: formCase.admitted ? ownerSpecificationPaths : undefined,
  };
}

/** An endpoint whose changed file one linked test reaches, linked in the case's form alone. */
export function arbitraryTestLinkFormScenario(formCase: OwnershipFormCase): fc.Arbitrary<OwnershipFormScenario> {
  return drawnNames().map(({ slugs, ruleSlug, rootId, releaseData }) => {
    const [product, node, laterNode, source, test, firstOtherTest, secondOtherTest] = slugs;
    const layout = endpointLayout(formCase.grammar, { product, node, rootId }, NODE_INDEX);
    const testLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(test));
    const firstOtherLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(firstOtherTest));
    const secondOtherLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(secondOtherTest));
    const testPath = posix.join(layout.nodeDirectory, testLink);
    return singleEndpointScenario(
      formCase,
      layout,
      { product, laterNode, source, rootId, releaseData },
      [
        {
          path: layout.specificationPath,
          content: specificationText(node, formCase.form.lines(ruleSlug, testLink, firstOtherLink, secondOtherLink)),
        },
        { path: testPath, content: releaseOwnershipSourceImport(testPath, sourceFilePath(source)) },
        { path: posix.join(layout.nodeDirectory, firstOtherLink), content: releaseOwnershipSourceContent(0) },
        { path: posix.join(layout.nodeDirectory, secondOtherLink), content: releaseOwnershipSourceContent(0) },
      ],
      [layout.specificationPath],
    );
  });
}

/** An endpoint whose spec links a test only through a forbidden climbing path (`../`), claiming no owner. */
export function arbitraryClimbingTestLinkScenario(): fc.Arbitrary<OwnershipFormScenario> {
  const cases = TEST_LINK_FORM_CASES.filter(({ admitted }) => admitted);
  return fc.tuple(fc.constantFrom(...cases), drawnNames()).map(
    ([formCase, { slugs, ruleSlug, rootId, releaseData }]) => {
      const [product, node, otherNode, laterNode, source, test] = slugs;
      const layout = endpointLayout(formCase.grammar, { product, node, rootId }, NODE_INDEX);
      const other = endpointLayout(formCase.grammar, { product, node: otherNode, rootId }, NODE_INDEX);
      const testLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(test));
      const testPath = posix.join(other.nodeDirectory, testLink);
      const climbingHref = posix.relative(layout.nodeDirectory, testPath);
      return {
        ...singleEndpointScenario(
          { ...formCase, admitted: false },
          layout,
          { product, laterNode, source, rootId, releaseData },
          [
            {
              path: layout.specificationPath,
              content: specificationText(
                node,
                formCase.form.lines(ruleSlug, climbingHref, climbingHref, climbingHref),
              ),
            },
            { path: other.specificationPath, content: specificationText(otherNode, []) },
            { path: testPath, content: releaseOwnershipSourceImport(testPath, sourceFilePath(source)) },
          ],
          [layout.specificationPath],
        ),
        expectedSpecificationPaths: undefined,
      };
    },
  );
}

/** Two distinct nodes whose snapshot evidence references resolve to one shared test path. */
export interface SharedLinkedTestOwnersScenario {
  readonly snapshot: SpecTreeSnapshot;
  readonly specifications: readonly ReleaseEndpointDeclaration[];
  readonly selection: SpecTreeGrammarSelection;
  readonly sharedTestPath: string;
  readonly expectedOwnerNodeIds: readonly string[];
}

export function arbitrarySharedLinkedTestOwnersScenario(): fc.Arbitrary<SharedLinkedTestOwnersScenario> {
  return drawnNames().map(({ slugs }) => {
    const [firstNode, secondNode, test] = slugs;
    const nodeDir = posix.join(
      SPEC_TREE_CONFIG.ROOT_DIRECTORY,
      indexedName(NODE_INDEX, firstNode, KIND_REGISTRY.capability.suffix),
    );
    const relativeTestLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(test));
    const sharedTestPath = posix.join(nodeDir, relativeTestLink);
    const makeNode = (id: string, slug: string): SpecTreeNode => ({
      id,
      slug,
      kind: "capability",
      orderSegments: [NODE_INDEX],
      ref: { id, path: posix.join(nodeDir, `${slug}${SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX}`) },
      state: SPEC_TREE_NODE_STATE.SPECIFIED,
      decisions: [],
      children: [],
      evidenceReferences: [{
        verificationType: SPEC_TREE_VERIFICATION_TYPE.TEST,
        key: { kind: SPEC_TREE_EVIDENCE_KEY_KIND.PATH, path: relativeTestLink },
        target: SPEC_TREE_EVIDENCE_TARGET.RESOLVED,
      }],
    });
    const firstId = indexedName(NODE_INDEX, firstNode, KIND_REGISTRY.capability.suffix);
    const secondId = indexedName(NODE_INDEX, secondNode, KIND_REGISTRY.capability.suffix);
    const nodes = [makeNode(firstId, firstNode), makeNode(secondId, secondNode)];
    return {
      snapshot: {
        product: null,
        nodes,
        allNodes: nodes,
        decisions: [],
        superseded: [],
        residual: [],
        entries: [],
      },
      specifications: [],
      selection: specTreeGrammarSelectionForLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO),
      sharedTestPath,
      expectedOwnerNodeIds: [firstId, secondId],
    };
  });
}

function withEndpointFiles(
  scenario: OwnershipFormScenario,
  files: readonly ReleaseEndpointFile[],
): readonly ReleaseEndpointSource[] {
  return scenario.endpoints.map((endpoint) => ({ ...endpoint, files: [...endpoint.files, ...files] }));
}

/** A range with two changed files, of which a linked test reaches one and an unlinked test the other. */
export interface PartlyOwnedScenario {
  readonly endpoints: readonly ReleaseEndpointSource[];
  readonly releaseData: ReleaseData;
  readonly ownedSourcePath: string;
  readonly unownedSourcePath: string;
}

export function arbitraryPartlyOwnedScenario(): fc.Arbitrary<PartlyOwnedScenario> {
  return fc
    .tuple(
      fc.constantFrom(...TEST_LINK_FORM_CASES.filter(({ admitted }) => admitted)).chain(arbitraryTestLinkFormScenario),
      arbitraryPathSegment(),
      arbitraryPathSegment(),
    )
    .filter(([scenario, source]) => sourceFilePath(source) !== scenario.changedSourcePath)
    .map(([scenario, source, test]) => {
      const unownedSourcePath = sourceFilePath(source);
      const unlinkedTestPath = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(test));
      return {
        endpoints: withEndpointFiles(scenario, [
          { path: unownedSourcePath, content: releaseOwnershipSourceContent(1) },
          { path: unlinkedTestPath, content: releaseOwnershipSourceImport(unlinkedTestPath, unownedSourcePath) },
        ]),
        releaseData: { ...scenario.releaseData, changedPaths: [scenario.changedSourcePath, unownedSourcePath] },
        ownedSourcePath: scenario.changedSourcePath,
        unownedSourcePath,
      };
    });
}

/** A release range whose two endpoints each own every changed source file through a linked test. */
export interface SharedScanScenario {
  readonly endpoints: readonly ReleaseEndpointSource[];
  readonly releaseData: ReleaseData;
  /** The refs of the endpoints. */
  readonly refs: readonly string[];
}

const SHARED_SCAN_SOURCES = { MIN: 2, MAX: 5 } as const;

/** Several changed source files, each owned by its own node at a 4.0 endpoint and at a 3.2 one. */
export function arbitrarySharedScanScenario(): fc.Arbitrary<SharedScanScenario> {
  return fc
    .record({
      product: arbitraryPathSegment(),
      tag: arbitraryPathSegment().map((segment) => `release-${segment}`),
      slugs: fc.uniqueArray(arbitraryPathSegment(), {
        minLength: SHARED_SCAN_SOURCES.MIN,
        maxLength: SHARED_SCAN_SOURCES.MAX,
      }),
      ruleSlug: arbitraryRuleSlug(),
      rootId: SPEC_TREE_TEST_GENERATOR.sourceId(),
      releaseData: RELEASE_TEST_GENERATOR.releaseData(),
    })
    .filter(({ tag, releaseData }) => tag !== releaseData.releaseRef)
    .map(({ product, tag, slugs, ruleSlug, rootId, releaseData }) => {
      const [threeX, fourZero] = ENDPOINT_GRAMMARS;
      const [tagForm, , rowForm] = TEST_LINK_FORMS;
      const endpoint = (ref: string, grammar: EndpointGrammar, form: WrittenForm): ReleaseEndpointSource => {
        const layouts = slugs.map((node, index) =>
          endpointLayout(grammar, { product, node, rootId }, NODE_INDEX + index)
        );
        return {
          ref,
          files: [
            releaseEndpointMethodologyDeclaration(grammar.declaration.version, grammar.declaration.migratingFrom),
            { path: layouts[0].productPath, content: layouts[0].productText },
            { path: TYPESCRIPT_MARKER, content: RELEASE_OWNERSHIP_FIXTURE_CONTENT.TYPESCRIPT_CONFIG },
            ...layouts.flatMap((layout, index) => {
              const testLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(slugs[index]));
              const testPath = posix.join(layout.nodeDirectory, testLink);
              return [
                {
                  path: layout.specificationPath,
                  content: specificationText(slugs[index], form.lines(ruleSlug, testLink, testLink, testLink)),
                },
                { path: testPath, content: releaseOwnershipSourceImport(testPath, sourceFilePath(slugs[index])) },
                { path: sourceFilePath(slugs[index]), content: releaseOwnershipSourceContent(index) },
              ];
            }),
          ],
        };
      };
      return {
        endpoints: [endpoint(releaseData.releaseRef, fourZero, rowForm), endpoint(tag, threeX, tagForm)],
        releaseData: { ...releaseData, previousTag: tag, changedPaths: slugs.map(sourceFilePath) },
        refs: [releaseData.releaseRef, tag],
      };
    });
}

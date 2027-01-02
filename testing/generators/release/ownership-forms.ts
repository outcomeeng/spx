/**
 * Generators for release endpoints whose changed source files are owned through linked tests:
 * 3.x test tags (inside Assertions in every position of a three-tag line, and outside Assertions),
 * 4.0 row and Mapping heading test links (including after an earlier link in the same spec),
 * non-local links (climbing and tree-absolute) claiming nothing, two real nodes linking one shared
 * test through a plain directory, two owners in distinct branches (one deeper) through two
 * different tests, and multi-file batched reachability scans.
 *
 * @module generators/release/ownership-forms
 */

import { posix } from "node:path";

import fc from "fast-check";

import { TEST_RELEVANT_SOURCE_ROOT_PREFIX } from "@/config/source-roots";
import type { ReleaseData } from "@/domains/release/release-data";
import {
  KIND_REGISTRY,
  renderSpecTreeRootFrontMatter,
  SPEC_TREE_ASSERTIONS_HEADING,
  SPEC_TREE_CONFIG,
  SPEC_TREE_EVIDENCE_LINK_TEXT,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_METHODOLOGY_LINE,
  type SpecTreeMethodologyDeclaration,
} from "@/lib/spec-tree";
import { TYPESCRIPT_MARKER } from "@/validation/discovery/language-finder";
import { arbitraryPathSegment } from "@testing/generators/git-name/git-name";
import { arbitraryRuleSlug } from "@testing/generators/spec-tree/evidence-references";
import { SPEC_TREE_TEST_GENERATOR } from "@testing/generators/spec-tree/spec-tree";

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

const ENDPOINT_GRAMMAR = {
  THREE_TWO: {
    label: "3.2",
    declaration: { version: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO },
    admitsThreeX: true,
    admitsFourZero: false,
  },
  FOUR_ZERO: {
    label: "4.0",
    declaration: { version: SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO },
    admitsThreeX: false,
    admitsFourZero: true,
  },
  MIGRATING: {
    label: "4.0 migrating from 3.2",
    declaration: {
      version: SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO,
      migratingFrom: SPEC_TREE_METHODOLOGY_LINE.THREE_TWO,
    },
    admitsThreeX: true,
    admitsFourZero: true,
  },
} as const satisfies Record<string, EndpointGrammar>;

/** The three grammar selections an endpoint's declaration makes. */
export const ENDPOINT_GRAMMARS: readonly EndpointGrammar[] = Object.values(ENDPOINT_GRAMMAR);

/** A written test-link form: its lines, rendered from drawn slugs and the test paths it links. */
interface WrittenForm {
  readonly label: string;
  readonly fourZero: boolean;
  readonly sectionHeading?: string;
  readonly lines: (
    slug: string,
    otherSlug: string,
    path: string,
    firstOtherPath: string,
    secondOtherPath: string,
  ) => readonly string[];
}

const TEST_TAG = `[${SPEC_TREE_EVIDENCE_LINK_TEXT.TEST}]`;
const SOURCE_EXTENSION = `.${SPEC_TREE_GRAMMAR.EVIDENCE.TAILS.TYPESCRIPT.at(-1)}`;
const NON_ASSERTIONS_SECTION_HEADING = "## Verification";

const TEST_LINK_FORM = {
  THREE_X_TAG: {
    label: "a test tag",
    fourZero: false,
    lines: (
      _slug,
      _otherSlug,
      path,
    ) => ["### Compliance", "", `- ALWAYS: behavior stays covered (${TEST_TAG}(${path}))`],
  },
  THREE_X_TAG_OUTSIDE_ASSERTIONS: {
    label: "a test tag outside Assertions",
    fourZero: false,
    sectionHeading: NON_ASSERTIONS_SECTION_HEADING,
    lines: (
      _slug,
      _otherSlug,
      path,
    ) => [`- Behavior stays covered (${TEST_TAG}(${path}))`],
  },
  THREE_X_FIRST_OF_THREE: {
    label: "the first test tag of a three-tag line",
    fourZero: false,
    lines: (_slug, _otherSlug, path, firstOtherPath, secondOtherPath) => [
      "### Compliance",
      "",
      `- ALWAYS: behavior stays covered (${TEST_TAG}(${path}), ${TEST_TAG}(${firstOtherPath}), ${TEST_TAG}(${secondOtherPath}))`,
    ],
  },
  THREE_X_MIDDLE_OF_THREE: {
    label: "the middle test tag of a three-tag line",
    fourZero: false,
    lines: (_slug, _otherSlug, path, firstOtherPath, secondOtherPath) => [
      "### Compliance",
      "",
      `- ALWAYS: behavior stays covered (${TEST_TAG}(${firstOtherPath}), ${TEST_TAG}(${path}), ${TEST_TAG}(${secondOtherPath}))`,
    ],
  },
  THREE_X_THIRD_OF_THREE: {
    label: "the third test tag of a three-tag line",
    fourZero: false,
    lines: (_slug, _otherSlug, path, firstOtherPath, secondOtherPath) => [
      "### Compliance",
      "",
      `- ALWAYS: behavior stays covered (${TEST_TAG}(${firstOtherPath}), ${TEST_TAG}(${secondOtherPath}), ${TEST_TAG}(${path}))`,
    ],
  },
  FOUR_ZERO_ROW: {
    label: "the second slug of a row group",
    fourZero: true,
    lines: (slug, otherSlug, path, firstOtherPath) => [
      "### Test.Compliance: behavior",
      "",
      `- [${otherSlug}](${firstOtherPath}): ALWAYS: prior behavior stays covered.`,
      `- [${slug}](${path}): ALWAYS: behavior stays covered.`,
    ],
  },
  FOUR_ZERO_MAPPING_HEADING: {
    label: "the slug of a Mapping heading after an earlier link",
    fourZero: true,
    lines: (slug, otherSlug, path, firstOtherPath) => [
      "### Test.Compliance: prior",
      "",
      `- [${otherSlug}](${firstOtherPath}): ALWAYS: prior behavior stays covered.`,
      "",
      `### Test.Mapping: [${slug}](${path})`,
      "",
      "Every input maps to its output.",
    ],
  },
} as const satisfies Record<string, WrittenForm>;

const TEST_LINK_FORMS: readonly WrittenForm[] = Object.values(TEST_LINK_FORM);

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

/** Non-local href shapes that must never claim an owner under any admitted grammar. */
export const NON_LOCAL_TEST_LINK_KIND = {
  CLIMBING: "climbing",
  TREE_ABSOLUTE: "tree-absolute",
} as const;

export type NonLocalTestLinkKind = (typeof NON_LOCAL_TEST_LINK_KIND)[keyof typeof NON_LOCAL_TEST_LINK_KIND];

export interface NonLocalTestLinkCase {
  readonly label: string;
  readonly kind: NonLocalTestLinkKind;
  readonly formCase: OwnershipFormCase;
}

export const NON_LOCAL_TEST_LINK_CASES: readonly NonLocalTestLinkCase[] = Object.values(NON_LOCAL_TEST_LINK_KIND)
  .flatMap((kind) =>
    ENDPOINT_GRAMMARS.flatMap((grammar) => {
      const forms: readonly WrittenForm[] = [
        ...(grammar.admitsThreeX ? [TEST_LINK_FORM.THREE_X_TAG] : []),
        ...(grammar.admitsFourZero ? [TEST_LINK_FORM.FOUR_ZERO_ROW] : []),
      ];
      return forms.map((form) => ({
        label: `${kind} ${form.label} at a ${grammar.label} endpoint`,
        kind,
        formCase: { label: `${form.label} at a ${grammar.label} endpoint`, grammar, form, admitted: false },
      }));
    })
  );

/** An endpoint whose one changed source file is owned by zero, one, or more nodes, written in the scenario's form. */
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
const SECOND_BRANCH_INDEX = 25;
const LATER_NODE_INDEX = 30;
const LINE_BREAK = "\n";

function indexedName(index: number, slug: string, suffix: string): string {
  return `${index}${SPEC_TREE_GRAMMAR.ORDER.SEPARATOR}${slug}${suffix}`;
}

function nodeSuffix(grammar: EndpointGrammar): string {
  return grammar.admitsFourZero ? KIND_REGISTRY.capability.suffix : KIND_REGISTRY.enabler.suffix;
}

function specFileSuffix(grammar: EndpointGrammar): string {
  return grammar.admitsFourZero
    ? SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX
    : SPEC_TREE_GRAMMAR.SPEC_FILE.PRIOR_SUFFIX;
}

function endpointLayout(
  grammar: EndpointGrammar,
  names: { readonly product: string; readonly node: string; readonly rootId: string },
  index: number,
): EndpointLayout {
  const root = SPEC_TREE_CONFIG.ROOT_DIRECTORY;
  const suffix = nodeSuffix(grammar);
  const specSuffix = specFileSuffix(grammar);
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

function specificationText(
  slug: string,
  lines: readonly string[],
  sectionHeading: string = SPEC_TREE_ASSERTIONS_HEADING,
): string {
  const extraSection = sectionHeading === SPEC_TREE_ASSERTIONS_HEADING
    ? []
    : [sectionHeading, "", ...lines, ""];
  const assertionSection = sectionHeading === SPEC_TREE_ASSERTIONS_HEADING
    ? [SPEC_TREE_ASSERTIONS_HEADING, "", ...lines]
    : [SPEC_TREE_ASSERTIONS_HEADING];
  return [
    `# ${slug}`,
    "",
    `PROVIDES ${slug}`,
    "SO THAT products",
    "CAN release it",
    "",
    ...extraSection,
    ...assertionSection,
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
    slugs: fc.uniqueArray(arbitraryPathSegment(), { minLength: 8, maxLength: 8 }),
    ruleSlugs: fc.uniqueArray(arbitraryRuleSlug(), { minLength: 2, maxLength: 2 }),
    rootId: SPEC_TREE_TEST_GENERATOR.sourceId(),
    releaseData: RELEASE_TEST_GENERATOR.releaseData(),
  });
}

function singleEndpointScenario(
  grammar: EndpointGrammar,
  admitted: boolean,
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
  const later = endpointLayout(grammar, { product, node: laterNode, rootId }, LATER_NODE_INDEX);
  const changedSourcePath = sourceFilePath(source);
  const { version, migratingFrom } = grammar.declaration;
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
    expectedSpecificationPaths: admitted ? ownerSpecificationPaths : undefined,
  };
}

/** An endpoint whose changed file one linked test reaches, linked in the case's form alone. */
export function arbitraryTestLinkFormScenario(formCase: OwnershipFormCase): fc.Arbitrary<OwnershipFormScenario> {
  return drawnNames().map(({ slugs, ruleSlugs, rootId, releaseData }) => {
    const [product, node, laterNode, source, test, firstOtherTest, secondOtherTest] = slugs;
    const [ruleSlug, otherRuleSlug] = ruleSlugs;
    const layout = endpointLayout(formCase.grammar, { product, node, rootId }, NODE_INDEX);
    const testLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(test));
    const firstOtherLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(firstOtherTest));
    const secondOtherLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(secondOtherTest));
    const testPath = posix.join(layout.nodeDirectory, testLink);
    return singleEndpointScenario(
      formCase.grammar,
      formCase.admitted,
      layout,
      { product, laterNode, source, rootId, releaseData },
      [
        {
          path: layout.specificationPath,
          content: specificationText(
            node,
            formCase.form.lines(ruleSlug, otherRuleSlug, testLink, firstOtherLink, secondOtherLink),
            formCase.form.sectionHeading,
          ),
        },
        { path: testPath, content: releaseOwnershipSourceImport(testPath, sourceFilePath(source)) },
        { path: posix.join(layout.nodeDirectory, firstOtherLink), content: releaseOwnershipSourceContent(0) },
        { path: posix.join(layout.nodeDirectory, secondOtherLink), content: releaseOwnershipSourceContent(0) },
      ],
      [layout.specificationPath],
    );
  });
}

/** An endpoint whose spec links a test only through a forbidden non-local href (`../` or `spx/...`), claiming no owner. */
export function arbitraryNonLocalTestLinkScenario(
  testCase: NonLocalTestLinkCase,
): fc.Arbitrary<OwnershipFormScenario> {
  return drawnNames().map(({ slugs, ruleSlugs, rootId, releaseData }) => {
    const [product, node, otherNode, laterNode, source, test, decoyTest] = slugs;
    const [ruleSlug, otherRuleSlug] = ruleSlugs;
    const { formCase, kind } = testCase;
    const layout = endpointLayout(formCase.grammar, { product, node, rootId }, NODE_INDEX);
    const other = endpointLayout(formCase.grammar, { product, node: otherNode, rootId }, NODE_INDEX);
    const testLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(test));
    const decoyLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(decoyTest));
    const testPath = posix.join(other.nodeDirectory, testLink);
    const forbiddenHref = kind === NON_LOCAL_TEST_LINK_KIND.CLIMBING
      ? posix.relative(layout.nodeDirectory, testPath)
      : testPath;
    return singleEndpointScenario(
      formCase.grammar,
      false,
      layout,
      { product, laterNode, source, rootId, releaseData },
      [
        {
          path: layout.specificationPath,
          content: specificationText(
            node,
            formCase.form.lines(ruleSlug, otherRuleSlug, forbiddenHref, decoyLink, decoyLink),
          ),
        },
        { path: other.specificationPath, content: specificationText(otherNode, []) },
        { path: posix.join(layout.nodeDirectory, decoyLink), content: releaseOwnershipSourceContent(0) },
        { path: testPath, content: releaseOwnershipSourceImport(testPath, sourceFilePath(source)) },
      ],
      [layout.specificationPath],
    );
  });
}

/**
 * Two real nodes linking one shared test through a plain directory inside the outer node:
 * - `all-four-zero`: both outer and inner use 4.0 row links (outer is visited first, catching
 *   implementations that keep only the first owner and drop the inner node).
 * - `migrating-outer-three-x-inner-four-zero`: outer uses a 3.x tag and inner uses a 4.0 row link
 *   at a migrating endpoint (outer's 3.x claim runs after inner's 4.0 claim, catching
 *   implementations that overwrite with the last owner and drop the inner node).
 */
export const SHARED_TEST_TREE_CASE = {
  ALL_FOUR_ZERO: "both nodes in 4.0 form",
  MIGRATING_MIXED: "outer node in 3.x form and inner node in 4.0 form",
} as const;

export type SharedTestTreeCase = (typeof SHARED_TEST_TREE_CASE)[keyof typeof SHARED_TEST_TREE_CASE];

export function arbitrarySharedTestTreeScenario(treeCase: SharedTestTreeCase): fc.Arbitrary<OwnershipFormScenario> {
  const grammar = treeCase === SHARED_TEST_TREE_CASE.ALL_FOUR_ZERO
    ? ENDPOINT_GRAMMAR.FOUR_ZERO
    : ENDPOINT_GRAMMAR.MIGRATING;
  return drawnNames().map(({ slugs, ruleSlugs, rootId, releaseData }) => {
    const [product, outerNode, plainDir, innerNode, laterNode, source, test] = slugs;
    const [outerRuleSlug, innerRuleSlug] = ruleSlugs;
    const outerLayout = endpointLayout(grammar, { product, node: outerNode, rootId }, NODE_INDEX);
    const innerDirName = indexedName(NODE_INDEX, innerNode, KIND_REGISTRY.capability.suffix);
    const innerDirectory = posix.join(outerLayout.nodeDirectory, plainDir, innerDirName);
    const innerSpecPath = posix.join(
      innerDirectory,
      `${innerNode}${SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX}`,
    );
    const innerTestLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(test));
    const outerTestLink = posix.join(plainDir, innerDirName, innerTestLink);
    const sharedTestPath = posix.join(innerDirectory, innerTestLink);
    const outerAssertionLines = treeCase === SHARED_TEST_TREE_CASE.ALL_FOUR_ZERO
      ? ["### Test.Compliance: outer", "", `- [${outerRuleSlug}](${outerTestLink}): ALWAYS: outer covers it.`]
      : ["### Compliance", "", `- ALWAYS: outer covers it (${TEST_TAG}(${outerTestLink}))`];
    const innerAssertionLines = [
      "### Test.Compliance: inner",
      "",
      `- [${innerRuleSlug}](${innerTestLink}): ALWAYS: inner covers it.`,
    ];
    return singleEndpointScenario(
      grammar,
      true,
      outerLayout,
      { product, laterNode, source, rootId, releaseData },
      [
        { path: outerLayout.specificationPath, content: specificationText(outerNode, outerAssertionLines) },
        { path: innerSpecPath, content: specificationText(innerNode, innerAssertionLines) },
        { path: sharedTestPath, content: releaseOwnershipSourceImport(sharedTestPath, sourceFilePath(source)) },
      ],
      [outerLayout.specificationPath, innerSpecPath],
    );
  });
}

function singleLinkAssertionLines(useFourZero: boolean, ruleSlug: string, testLink: string): readonly string[] {
  return useFourZero
    ? ["### Test.Compliance: behavior", "", `- [${ruleSlug}](${testLink}): ALWAYS: behavior stays covered.`]
    : ["### Compliance", "", `- ALWAYS: behavior stays covered (${TEST_TAG}(${testLink}))`];
}

/**
 * One changed source file owned by two nodes in distinct branches through two separate tests,
 * where the first owner lies one level deeper than the second (`20-branch/20-deep` and `25-sibling`)
 * so neither owner's release context subsumes the other.
 */
export function arbitraryDistinctBranchOwnersScenario(grammar: EndpointGrammar): fc.Arbitrary<OwnershipFormScenario> {
  return drawnNames().map(({ slugs, ruleSlugs, rootId, releaseData }) => {
    const [product, branchNode, deepOwner, siblingOwner, laterNode, source, deepTest, siblingTest] = slugs;
    const [deepRuleSlug, siblingRuleSlug] = ruleSlugs;
    const branchLayout = endpointLayout(grammar, { product, node: branchNode, rootId }, NODE_INDEX);
    const deepDirectory = posix.join(
      branchLayout.nodeDirectory,
      indexedName(NODE_INDEX, deepOwner, nodeSuffix(grammar)),
    );
    const deepSpecPath = posix.join(deepDirectory, `${deepOwner}${specFileSuffix(grammar)}`);
    const siblingLayout = endpointLayout(grammar, { product, node: siblingOwner, rootId }, SECOND_BRANCH_INDEX);
    const deepTestLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(deepTest));
    const siblingTestLink = posix.join(SPEC_TREE_GRAMMAR.EVIDENCE.DIRECTORY_NAME, testFileName(siblingTest));
    const deepTestPath = posix.join(deepDirectory, deepTestLink);
    const siblingTestPath = posix.join(siblingLayout.nodeDirectory, siblingTestLink);
    const changedSourcePath = sourceFilePath(source);
    const deepUsesFourZero = grammar.admitsFourZero && !grammar.admitsThreeX;
    const siblingUsesFourZero = grammar.admitsFourZero;
    return singleEndpointScenario(
      grammar,
      true,
      branchLayout,
      { product, laterNode, source, rootId, releaseData },
      [
        { path: branchLayout.specificationPath, content: specificationText(branchNode, []) },
        {
          path: deepSpecPath,
          content: specificationText(deepOwner, singleLinkAssertionLines(deepUsesFourZero, deepRuleSlug, deepTestLink)),
        },
        {
          path: siblingLayout.specificationPath,
          content: specificationText(
            siblingOwner,
            singleLinkAssertionLines(siblingUsesFourZero, siblingRuleSlug, siblingTestLink),
          ),
        },
        { path: deepTestPath, content: releaseOwnershipSourceImport(deepTestPath, changedSourcePath) },
        { path: siblingTestPath, content: releaseOwnershipSourceImport(siblingTestPath, changedSourcePath) },
      ],
      [branchLayout.specificationPath, deepSpecPath, siblingLayout.specificationPath],
    );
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
      ruleSlugs: fc.uniqueArray(arbitraryRuleSlug(), { minLength: 2, maxLength: 2 }),
      rootId: SPEC_TREE_TEST_GENERATOR.sourceId(),
      releaseData: RELEASE_TEST_GENERATOR.releaseData(),
    })
    .filter(({ tag, releaseData }) => tag !== releaseData.releaseRef)
    .map(({ product, tag, slugs, ruleSlugs, rootId, releaseData }) => {
      const threeX = ENDPOINT_GRAMMAR.THREE_TWO;
      const fourZero = ENDPOINT_GRAMMAR.FOUR_ZERO;
      const tagForm = TEST_LINK_FORM.THREE_X_TAG;
      const rowForm = TEST_LINK_FORM.FOUR_ZERO_ROW;
      const [ruleSlug, otherRuleSlug] = ruleSlugs;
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
                  content: specificationText(
                    slugs[index],
                    form.lines(ruleSlug, otherRuleSlug, testLink, testLink, testLink),
                  ),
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

/**
 * File names placed directly in a node directory of each kind, with whether the name is the spec file the
 * filename grammar's spec states for that directory.
 *
 * The spec-file suffix of each kind is stated here by its category, so no expectation is read from the
 * naming-schema versions the library judges by.
 *
 * @module generators/spec-tree/node-spec-file-name
 */

import * as fc from "fast-check";

import { KIND_REGISTRY, NODE_KINDS, OUTPUT_KINDS, SPEC_TREE_CONFIG } from "@/lib/spec-tree";
import {
  orderedDirectoryName,
  sampleSpecTreeTestValue,
  SPEC_TREE_TEST_GENERATOR,
} from "@testing/generators/spec-tree/spec-tree";

const PRIOR_SPEC_SUFFIX = ".md";
const CANONICAL_SPEC_SUFFIX = ".spec.md";
const PRODUCT_VISION_SUFFIX = ".product.md";

/** One file name in a node directory and whether it names the directory's spec file. */
export type NodeSpecFileNameCase = {
  readonly title: string;
  readonly directoryName: string;
  readonly fileName: string;
  readonly isSpecFile: boolean;
};

type NodeSpecForm = {
  readonly suffix: string;
  readonly specSuffix: string;
  /** Spec suffixes no version gives a directory with this node suffix. */
  readonly foreignSpecSuffixes: readonly string[];
};

const NODE_SPEC_FORMS: readonly NodeSpecForm[] = [
  ...NODE_KINDS.map((kind) => ({
    suffix: KIND_REGISTRY[kind].suffix,
    specSuffix: PRIOR_SPEC_SUFFIX,
    foreignSpecSuffixes: [CANONICAL_SPEC_SUFFIX, PRODUCT_VISION_SUFFIX],
  })),
  ...OUTPUT_KINDS.map((kind) => ({
    suffix: KIND_REGISTRY[kind].suffix,
    specSuffix: CANONICAL_SPEC_SUFFIX,
    // The first version accepts `.capability` too and names its spec files `{slug}.md`.
    foreignSpecSuffixes: kind === "capability" ? [PRODUCT_VISION_SUFFIX] : [PRIOR_SPEC_SUFFIX, PRODUCT_VISION_SUFFIX],
  })),
  {
    suffix: SPEC_TREE_CONFIG.PRODUCT.NODE_SUFFIX,
    specSuffix: PRODUCT_VISION_SUFFIX,
    foreignSpecSuffixes: [PRIOR_SPEC_SUFFIX],
  },
];

/** Per node directory suffix: its spec file, the spec file of another slug, and its slug with each foreign spec suffix. */
export function nodeSpecFileNameCases(): readonly NodeSpecFileNameCase[] {
  return NODE_SPEC_FORMS.flatMap(({ suffix, specSuffix, foreignSpecSuffixes }, drawIndex) => {
    const [slug, otherSlug] = sampleSpecTreeTestValue(
      fc.uniqueArray(SPEC_TREE_TEST_GENERATOR.sourceSlug(), { minLength: 2, maxLength: 2 }),
      drawIndex,
    );
    const order = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.filesystemOrder(), drawIndex);
    const directoryName = `${order}-${slug}${suffix}`;
    const fileCase = (fileName: string, isSpecFile: boolean): NodeSpecFileNameCase => ({
      title: `${fileName} in ${directoryName}`,
      directoryName,
      fileName,
      isSpecFile,
    });
    return [
      fileCase(`${slug}${specSuffix}`, true),
      fileCase(`${otherSlug}${specSuffix}`, false),
      ...foreignSpecSuffixes.map((foreign) => fileCase(`${slug}${foreign}`, false)),
    ];
  });
}

/** A directory name that carries no node suffix, beside a file named as its spec would be. */
export function nonNodeSpecFileNameCase(): NodeSpecFileNameCase {
  const directoryName = orderedDirectoryName(KIND_REGISTRY.adr.suffix);
  const slug = directoryName.slice(directoryName.indexOf("-") + 1, -KIND_REGISTRY.adr.suffix.length);
  const fileName = `${slug}${CANONICAL_SPEC_SUFFIX}`;
  return { title: `${fileName} in ${directoryName}`, directoryName, fileName, isSpecFile: false };
}

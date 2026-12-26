import { describe, expect, it } from "vitest";

import {
  KIND_REGISTRY,
  recognizeSpecTreeFilesystemEntry,
  selectSpecTreeGrammar,
  SPEC_TREE_ENTRY_TYPE,
  SPEC_TREE_FILESYSTEM_RECORD_TYPE,
  SPEC_TREE_KNOWN_NAMING_SCHEMA_VERSIONS,
  SPEC_TREE_METHODOLOGY_LINE,
} from "@/lib/spec-tree";
import {
  declarationSelectionCases,
  majorComponent,
  namedNamingSchemaVersions,
} from "@testing/generators/spec-tree/grammar-selection";
import { orderedDirectoryName } from "@testing/generators/spec-tree/spec-tree";

describe("methodology declaration to valid naming-schema versions", () => {
  it.each(declarationSelectionCases())("selects the versions $selectedVersions for $label", (testCase) => {
    const selection = selectSpecTreeGrammar(testCase.declaration);

    expect(new Set(selection.selected.map(({ version }) => version))).toEqual(new Set(testCase.selectedVersions));
  });

  it("names on each version the methodology lines it serves: none for the first, the 3.x lines for the 3.x version, the 4.0 line for the 4.0 version", () => {
    const { first, threeX, fourZero } = namedNamingSchemaVersions();
    const { THREE_ZERO, THREE_ONE, THREE_TWO, FOUR_ZERO } = SPEC_TREE_METHODOLOGY_LINE;

    expect(new Map(SPEC_TREE_KNOWN_NAMING_SCHEMA_VERSIONS.map(({ version, lines }) => [version, new Set(lines)])))
      .toEqual(
        new Map([
          [first, new Set()],
          [threeX, new Set([THREE_ZERO, THREE_ONE, THREE_TWO])],
          [fourZero, new Set([FOUR_ZERO])],
        ]),
      );
  });

  it.each(declarationSelectionCases())(
    "reads a .capability node directory under $label as valid on the 4.0 line and superseded on a 3.x line",
    (testCase) => {
      const selection = selectSpecTreeGrammar(testCase.declaration);

      const entry = recognizeSpecTreeFilesystemEntry(
        {
          type: SPEC_TREE_FILESYSTEM_RECORD_TYPE.DIRECTORY,
          relativePath: orderedDirectoryName(KIND_REGISTRY.capability.suffix),
        },
        { schemaVersions: selection.known, selectedVersions: selection.selected },
      );

      const declaresFourZero = majorComponent(testCase.declaration.version)
        === majorComponent(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO);
      expect(entry?.type).toBe(declaresFourZero ? SPEC_TREE_ENTRY_TYPE.NODE : SPEC_TREE_ENTRY_TYPE.SUPERSEDED);
    },
  );
});

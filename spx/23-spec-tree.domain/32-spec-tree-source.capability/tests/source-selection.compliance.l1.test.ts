import { describe, expect, it } from "vitest";

import {
  createFilesystemSpecTreeSource,
  SPEC_TREE_FILES_WITHOUT_SELECTION_ERROR,
  SPEC_TREE_METHODOLOGY_LINE,
  type SpecTreeMethodologyLine,
} from "@/lib/spec-tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { arbitraryVersionOnLine } from "@testing/generators/spec-tree/grammar-selection";
import { arbitraryFileTreeWriteScenario } from "@testing/generators/test-environment/in-memory-file-tree";
import {
  GRAMMAR_SELECTION_DECLARATION_FIELD,
  GRAMMAR_SELECTION_FIXTURE,
  withGrammarSelectionEnv,
} from "@testing/harnesses/spec-tree/grammar-selection";
import { createInMemoryFileTree } from "@testing/harnesses/test-environment/in-memory-file-tree";

describe("declared grammar selection", () => {
  it("classifies the names of one tree by the grammar its declaration selects", async () => {
    const readUnder = (line: SpecTreeMethodologyLine) =>
      withGrammarSelectionEnv(
        GRAMMAR_SELECTION_FIXTURE.FOUR_LINE,
        { [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: sampleGeneratedValue(arbitraryVersionOnLine(line)) },
        (env) => env.read(),
      );

    const underFourZero = await readUnder(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO);
    const underThreeTwo = await readUnder(SPEC_TREE_METHODOLOGY_LINE.THREE_TWO);

    const validUnderFourZero = underFourZero.allNodes.map(({ id }) => id);
    const supersededUnderFourZero = underFourZero.superseded.map(({ id }) => id);
    expect(validUnderFourZero.length).toBeGreaterThan(0);
    expect(supersededUnderFourZero.length).toBeGreaterThan(0);
    expect(underThreeTwo.allNodes.map(({ id }) => id)).toEqual(supersededUnderFourZero);
    expect(underThreeTwo.residual.map(({ id }) => id)).toEqual(validUnderFourZero);
    expect(underFourZero.residual).toEqual([]);
  });

  it("refuses an injected file tree that comes with no grammar selection and no resolver", () => {
    const { root } = sampleGeneratedValue(arbitraryFileTreeWriteScenario());
    expect(() => createFilesystemSpecTreeSource({ productDir: root, files: createInMemoryFileTree() })).toThrow(
      SPEC_TREE_FILES_WITHOUT_SELECTION_ERROR,
    );
  });
});

import { describe, expect, it } from "vitest";

import { acceptsNodeLocalNote, isSpecTreeNodeSpecFileName, recognizeSpecTreeFilesystemEntry } from "@/lib/spec-tree";
import { specFileFormCases } from "@testing/generators/spec-tree/filename-grammar";
import { nodeLocalNoteCases } from "@testing/generators/spec-tree/grammar-tokens";
import { nodeSpecFileNameCases, nonNodeSpecFileNameCase } from "@testing/generators/spec-tree/node-spec-file-name";
import { SPEC_TREE_CASE_TITLE } from "@testing/generators/spec-tree/spec-tree";
import { recognitionOptionsForLine } from "@testing/harnesses/spec-tree/filename-grammar";

describe("the naming-schema versions' accepted filesystem forms", () => {
  it.each(specFileFormCases())("recognizes: $title", (testCase) => {
    const entry = recognizeSpecTreeFilesystemEntry(testCase.record, recognitionOptionsForLine(testCase.line));

    expect(entry).toMatchObject(testCase.expected);
  });

  it.each([...nodeSpecFileNameCases(), nonNodeSpecFileNameCase()])(
    "tells whether a file is the spec of its node directory: $title",
    ({ directoryName, fileName, isSpecFile }) => {
      expect(isSpecTreeNodeSpecFileName(directoryName, fileName)).toBe(isSpecFile);
    },
  );
});

describe("the node-local notes of a naming-schema version", () => {
  it.each(nodeLocalNoteCases())(SPEC_TREE_CASE_TITLE, (testCase) => {
    for (const version of recognitionOptionsForLine(testCase.line).selectedVersions) {
      expect(acceptsNodeLocalNote(version, testCase.name)).toBe(testCase.accepted);
    }
  });
});

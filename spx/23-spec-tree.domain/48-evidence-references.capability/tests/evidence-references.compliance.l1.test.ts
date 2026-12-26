import { describe, expect, it } from "vitest";

import { SPEC_TREE_EVIDENCE_KEY_KIND, SPEC_TREE_VERIFICATION_TYPE } from "@/lib/spec-tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitraryAdmittedTagTailScenario,
  arbitraryBracketedProseScenario,
  arbitraryCodeSpanScenario,
  arbitraryDuplicateAuditSlugScenario,
  arbitraryPathlessLinkScenario,
  arbitraryRepeatedSlugAcrossSpecsScenario,
  arbitraryTaggedRowScenario,
  arbitraryTagPositionScenario,
  arbitraryTwoTagLineScenario,
  arbitraryUnadmittedTagTailScenario,
  arbitraryUnkeyedAuditScenario,
  KEYED_AUDIT_FORMS,
} from "@testing/generators/spec-tree/evidence-references";
import { readEvidenceSpecsFromFilesystem } from "@testing/harnesses/spec-tree/evidence-references";

describe("unkeyed audit references", () => {
  it("reads a pathless audit tag and a legacy review tag as unkeyed audit references", async () => {
    const scenario = sampleGeneratedValue(arbitraryUnkeyedAuditScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

    const references = snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences ?? [];
    expect(references).toEqual(scenario.expected);
    expect(references.length).toBeGreaterThan(1);
    for (const reference of references) {
      expect(reference).toEqual({
        verificationType: SPEC_TREE_VERIFICATION_TYPE.AUDIT,
        key: { kind: SPEC_TREE_EVIDENCE_KEY_KIND.UNKEYED },
      });
    }
  });
});

describe("tag position", () => {
  it("reads bracketed audit and review words in prose as no reference, leaving only the tags at the line ends", async () => {
    const scenario = sampleGeneratedValue(arbitraryBracketedProseScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

    const references = snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences ?? [];
    expect(references).toEqual(scenario.expected);
  });
});

describe("link tag without a path", () => {
  it("reads a link whose target holds no path as no reference, and the real tag that follows it as the reference of its line", async () => {
    const scenario = sampleGeneratedValue(arbitraryPathlessLinkScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

    const references = snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences ?? [];
    expect(scenario.expected.length).toBeGreaterThan(0);
    expect(references).toEqual(scenario.expected);
  });
});

describe("tag-like text inside a code span", () => {
  it("reads tag-like text of every tag form inside a code span as no reference, whether it ends the line or precedes a real tag", async () => {
    const scenario = sampleGeneratedValue(arbitraryCodeSpanScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

    const references = snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences ?? [];
    expect(scenario.expected.length).toBeGreaterThan(0);
    expect(references).toEqual(scenario.expected);
  });
});

describe("tag position outside a code span", () => {
  it("reads a link tag or a slugged audit tag followed by prose, and a bare pathless audit or review tag at the line end, as references", async () => {
    const scenario = sampleGeneratedValue(arbitraryTagPositionScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

    const references = snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences ?? [];
    expect(references).toEqual(scenario.expected);
  });
});

describe("tail after a pathless tag", () => {
  it("reads a pathless audit or legacy review tag followed by nothing, a closing parenthesis, a sentence-final period, or both, each with trailing whitespace, as an unkeyed audit reference", async () => {
    const scenario = sampleGeneratedValue(arbitraryAdmittedTagTailScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

    const references = snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences ?? [];
    expect(scenario.expected.length).toBeGreaterThan(0);
    expect(references).toEqual(scenario.expected);
  });

  it("reads a pathless audit or legacy review tag followed by any other tail as no reference", async () => {
    const scenario = sampleGeneratedValue(arbitraryUnadmittedTagTailScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

    const references = snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences ?? [];
    expect(scenario.expected).toEqual([]);
    expect(references).toEqual(scenario.expected);
  });
});

describe("one evidence tag per assertion line", () => {
  it("keeps the first tag of an assertion line carrying two real evidence tags and reads successfully", async () => {
    const scenario = sampleGeneratedValue(arbitraryTwoTagLineScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

    const references = snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences ?? [];
    expect(references).toEqual(scenario.expected);
  });
});

describe("one reference for a tagged row", () => {
  it("reads the tag alone from a row whose leading slug would declare evidence too, under a declaration that selects both grammars", async () => {
    const scenario = sampleGeneratedValue(arbitraryTaggedRowScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

    const references = snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences ?? [];
    expect(scenario.expected.length).toBeGreaterThan(0);
    expect(references).toEqual(scenario.expected);
  });
});

describe("audit rule slug uniqueness", () => {
  it.each(KEYED_AUDIT_FORMS)(
    "fails the read naming the spec and the slug when an %s tag repeats a slug",
    async (form) => {
      const scenario = sampleGeneratedValue(arbitraryDuplicateAuditSlugScenario(form));

      const outcome = await readEvidenceSpecsFromFilesystem([scenario]).then(
        (snapshot) => snapshot,
        (error: unknown) => error,
      );

      expect(outcome).toBeInstanceOf(Error);
      expect((outcome as Error).message).toContain(scenario.specPath);
      expect((outcome as Error).message).toContain(scenario.slug);
    },
  );

  it("reads successfully when the same slug appears in different specs, each holding it once", async () => {
    const scenario = sampleGeneratedValue(arbitraryRepeatedSlugAcrossSpecsScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem(scenario.specs);

    expect(
      scenario.specs.map(({ entry }) =>
        snapshot.allNodes
          .find(({ slug }) => slug === entry.slug)
          ?.evidenceReferences.filter(({ key }) =>
            key.kind === SPEC_TREE_EVIDENCE_KEY_KIND.SLUG && key.slug === scenario.slug
          ).length
      ),
    ).toEqual(scenario.specs.map(() => 1));
  });
});

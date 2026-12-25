import { describe, expect, it } from "vitest";

import {
  readSpecAuditTagSlugs,
  readSpecTreeAuditRules,
  selectSpecTreeGrammar,
  SPEC_TREE_EVIDENCE_KEY_KIND,
  SPEC_TREE_VERIFICATION_TYPE,
} from "@/lib/spec-tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitraryAuditRuleScenario,
  AUDIT_RULE_EXTENT_CASES,
  AUDIT_RULE_FORM_CASES,
  AUDIT_RULE_GRAMMARS,
  AUDIT_RULE_TEXT_CASES,
} from "@testing/generators/spec-tree/audit-rules";
import {
  arbitraryAdmittedTagTailScenario,
  arbitraryBracketedProseScenario,
  arbitraryCodeSpanScenario,
  arbitraryDuplicateAuditSlugScenario,
  arbitraryLinkedTestScenario,
  arbitraryLinkedTestTargetScenario,
  arbitraryRepeatedSlugAcrossSpecsScenario,
  arbitraryTagPlaceScenario,
  arbitraryTagPositionScenario,
  arbitraryTwoTagLineScenario,
  arbitraryUnadmittedTagTailScenario,
  arbitraryUnkeyedAuditScenario,
  LINKED_TEST_GRAMMAR_CASES,
  LINKED_TEST_TARGET_CASES,
} from "@testing/generators/spec-tree/evidence-references";
import { assertProperty, PROPERTY_LEVEL, PROPERTY_SIZE } from "@testing/harnesses/property/property";
import {
  readEvidenceSpecsFromFilesystem,
  readEvidenceSpecsFromMemory,
} from "@testing/harnesses/spec-tree/evidence-references";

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

describe("audit rule slug uniqueness", () => {
  it("fails the read naming the spec and the slug when one spec holds two audit tags with one slug", async () => {
    const scenario = sampleGeneratedValue(arbitraryDuplicateAuditSlugScenario());

    const outcome = await readEvidenceSpecsFromFilesystem([scenario]).then(
      (snapshot) => snapshot,
      (error: unknown) => error,
    );

    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toContain(scenario.specPath);
    expect((outcome as Error).message).toContain(scenario.slug);
  });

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

describe("tests a node spec links", () => {
  it.each(LINKED_TEST_GRAMMAR_CASES.map((grammar) => [grammar.label, grammar] as const))(
    "carries every linked test in order of appearance and once, under a declaration that selects %s",
    async (_label, grammar) => {
      await assertProperty(
        arbitraryLinkedTestScenario(grammar),
        async (scenario) => {
          const snapshot = await readEvidenceSpecsFromMemory([scenario], grammar.declaration);

          expect(snapshot.allNodes.map(({ linkedTests }) => linkedTests)).toEqual([scenario.linkedTests]);
        },
        { level: PROPERTY_LEVEL.L1 },
      );
    },
  );

  it.each(LINKED_TEST_GRAMMAR_CASES.map((grammar) => [grammar.label, grammar] as const))(
    "leaves the evidence references at one for each line, under a declaration that selects %s",
    async (_label, grammar) => {
      await assertProperty(
        arbitraryLinkedTestScenario(grammar),
        async (scenario) => {
          const snapshot = await readEvidenceSpecsFromMemory([scenario], grammar.declaration);

          expect(snapshot.allNodes.map(({ evidenceReferences }) => evidenceReferences)).toEqual([scenario.expected]);
        },
        { level: PROPERTY_LEVEL.L1 },
      );
    },
  );
});

describe("place of a real tag", () => {
  it("reads a tag on a nested list item, and none in a fenced code block, a paragraph, an asterisk item, or another section", async () => {
    await assertProperty(
      arbitraryTagPlaceScenario(),
      async (scenario) => {
        const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

        expect(snapshot.allNodes.map(({ evidenceReferences }) => evidenceReferences)).toEqual([scenario.expected]);
        expect(snapshot.allNodes.map(({ linkedTests }) => linkedTests)).toEqual([scenario.linkedTests]);
        expect(
          scenario.files.filter(({ path }) => path === scenario.specPath).map(({ contents }) =>
            readSpecAuditTagSlugs(contents)
          ),
        ).toEqual([
          scenario.expected.flatMap(({ key }) => key.kind === SPEC_TREE_EVIDENCE_KEY_KIND.SLUG ? [key.slug] : []),
        ]);
      },
      { level: PROPERTY_LEVEL.L1, size: PROPERTY_SIZE.SMALL },
    );
  });
});

describe("path of a linked test", () => {
  it.each(LINKED_TEST_TARGET_CASES.map((targetCase) => [targetCase.label, targetCase] as const))(
    "reads the target of a tag and of a slug by one rule, with no file there: %s",
    async (_label, targetCase) => {
      const scenario = sampleGeneratedValue(arbitraryLinkedTestTargetScenario(targetCase));

      const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

      expect(snapshot.allNodes.map(({ linkedTests }) => linkedTests)).toEqual([
        targetCase.path === undefined ? [] : [targetCase.path],
      ]);
    },
  );
});

describe.each(AUDIT_RULE_GRAMMARS.map((grammar) => [grammar.label, grammar] as const))(
  "audit rules under a declaration that selects %s",
  (_grammarLabel, grammar) => {
    it.each(AUDIT_RULE_EXTENT_CASES.map((ruleCase) => [ruleCase.label, ruleCase] as const))(
      "takes the extent of a rule: %s",
      (_label, ruleCase) => {
        const { text, expected } = sampleGeneratedValue(arbitraryAuditRuleScenario(ruleCase, grammar));

        expect(readSpecTreeAuditRules(text, selectSpecTreeGrammar(grammar.declaration))).toEqual(expected);
      },
    );

    it.each(AUDIT_RULE_FORM_CASES.map((ruleCase) => [ruleCase.label, ruleCase] as const))(
      "takes a rule by its form: %s",
      (_label, ruleCase) => {
        const { text, expected } = sampleGeneratedValue(arbitraryAuditRuleScenario(ruleCase, grammar));

        expect(readSpecTreeAuditRules(text, selectSpecTreeGrammar(grammar.declaration))).toEqual(expected);
      },
    );

    it.each(AUDIT_RULE_TEXT_CASES.map((ruleCase) => [ruleCase.label, ruleCase] as const))(
      "returns the text of the rules: %s",
      (_label, ruleCase) => {
        const { text, expected } = sampleGeneratedValue(arbitraryAuditRuleScenario(ruleCase, grammar));

        expect(readSpecTreeAuditRules(text, selectSpecTreeGrammar(grammar.declaration))).toEqual(expected);
      },
    );
  },
);

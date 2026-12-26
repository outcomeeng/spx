import { describe, expect, it } from "vitest";

import { readSpecAuditTagSlugs, SPEC_TREE_EVIDENCE_KEY_KIND, SPEC_TREE_EVIDENCE_TARGET } from "@/lib/spec-tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitraryDeclaredGrammarLinkScenario,
  arbitraryLinkTargetScenario,
  arbitraryTagFormScenario,
  declaredGrammarLinkCases,
  EVIDENCE_TAG_FORMS,
} from "@testing/generators/spec-tree/evidence-references";
import {
  FOUR_ZERO_ONLY_DECLARATION,
  LEADING_SLUG_CASES,
  ROW_REFERENCE_CASES,
} from "@testing/generators/spec-tree/leading-slug";
import {
  readDeclaredGrammarLinkScenario,
  readEvidenceSpecsFromFilesystem,
  readEvidenceSpecsFromMemory,
  readEvidenceSpecsWithUnreadableSpec,
  readEvidenceSpecsWithUnreadableTargets,
} from "@testing/harnesses/spec-tree/evidence-references";
import { readCaseLeadingSlug, readRowCaseReferences } from "@testing/harnesses/spec-tree/leading-slug";

describe("evidence reference of each tag form", () => {
  it.each(EVIDENCE_TAG_FORMS)(
    "maps an assertion tagged in the %s form to one reference of its verification type and key",
    async (form) => {
      const scenario = sampleGeneratedValue(arbitraryTagFormScenario(form));

      const snapshot = await readEvidenceSpecsFromMemory([scenario]);

      const references = snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences;
      expect(scenario.expected).toHaveLength(1);
      expect(references).toEqual(scenario.expected);
    },
  );
});

describe("rule slugs of a spec's audit tags", () => {
  it.each(EVIDENCE_TAG_FORMS)("lists the slug that keys the reference of the %s form, and no other key", (form) => {
    const scenario = sampleGeneratedValue(arbitraryTagFormScenario(form));
    const specText = scenario.files.find(({ path }) => path === scenario.specPath)?.contents ?? "";

    expect(readSpecAuditTagSlugs(specText)).toEqual(
      scenario.expected.flatMap(({ key }) => key.kind === SPEC_TREE_EVIDENCE_KEY_KIND.SLUG ? [key.slug] : []),
    );
  });
});

describe("evidence reference of each tag form under a declaration that selects the 4.0 grammar alone", () => {
  it.each(EVIDENCE_TAG_FORMS)("maps an assertion tagged in the %s form to no reference", async (form) => {
    const scenario = sampleGeneratedValue(arbitraryTagFormScenario(form));

    const snapshot = await readEvidenceSpecsFromMemory([scenario], FOUR_ZERO_ONLY_DECLARATION);

    expect(snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences).toEqual([]);
  });
});

describe("leading slug of each line form", () => {
  it.each(LEADING_SLUG_CASES.map((slugCase) => [slugCase.label, slugCase] as const))(
    "maps the %s line to the token it opens, or none",
    (_label, slugCase) => {
      const leading = readCaseLeadingSlug(slugCase);

      expect(leading === undefined ? undefined : { kind: leading.kind, token: leading.token }).toEqual(
        slugCase.expected,
      );
    },
  );
});

describe("evidence reference of each 4.0 row and heading", () => {
  it.each(ROW_REFERENCE_CASES.map((rowCase) => [rowCase.label, rowCase] as const))(
    "maps the %s case to at most one evidence reference",
    async (_label, rowCase) => {
      const references = await readRowCaseReferences(rowCase);

      expect(references).toEqual(rowCase.expected === undefined ? [] : [rowCase.expected]);
    },
  );
});

describe("evidence link target resolution", () => {
  it("maps a link to a read target to a resolved reference and a link to an absent target to a dangling reference", async () => {
    const scenario = sampleGeneratedValue(arbitraryLinkTargetScenario());

    const snapshot = await readEvidenceSpecsFromFilesystem([scenario]);

    expect(snapshot.allNodes.find(({ slug }) => slug === scenario.entry.slug)?.evidenceReferences).toEqual(
      scenario.links.map(({ verificationType, path, present }) => ({
        verificationType,
        key: { kind: SPEC_TREE_EVIDENCE_KEY_KIND.PATH, path },
        target: present ? SPEC_TREE_EVIDENCE_TARGET.RESOLVED : SPEC_TREE_EVIDENCE_TARGET.DANGLING,
      })),
    );
  });

  it("keeps a read failure that is not a missing file as a read failure", async () => {
    const scenario = sampleGeneratedValue(arbitraryLinkTargetScenario());
    const presentLink = scenario.links.find(({ present }) => present);

    const outcome = await readEvidenceSpecsWithUnreadableTargets([scenario]).then(
      (snapshot) => snapshot,
      (error: unknown) => error,
    );

    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toContain(presentLink?.path ?? "");
  });

  it("keeps a read failure on a node's own spec that is not a missing file as a read failure", async () => {
    const scenario = sampleGeneratedValue(arbitraryLinkTargetScenario());

    const outcome = await readEvidenceSpecsWithUnreadableSpec([scenario]).then(
      (snapshot) => snapshot,
      (error: unknown) => error,
    );

    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toContain(scenario.specPath);
  });
});

describe("evidence link target resolution under each declared methodology", () => {
  it.each(declaredGrammarLinkCases().map((linkCase) => [linkCase.label, linkCase] as const))(
    "classifies the directory of a link by the declared grammar: %s",
    async (_label, linkCase) => {
      const scenario = sampleGeneratedValue(arbitraryDeclaredGrammarLinkScenario(linkCase));

      const snapshot = await readDeclaredGrammarLinkScenario(scenario);

      const node = snapshot.allNodes.find(({ slug }) => slug === scenario.slug);
      expect(node?.evidenceReferences).toEqual([scenario.expected]);
    },
  );
});

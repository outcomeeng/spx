import { describe, expect, it } from "vitest";

import {
  isSpecTreeNodeSpecFileName,
  KIND_REGISTRY,
  projectSpecContextDocument,
  selectSpecContextDocuments,
  SPEC_CONTEXT_ENTRY_TYPE,
  SPEC_TREE_CONFIG,
  SPEC_TREE_GRAMMAR,
  SPEC_TREE_METHODOLOGY_LINE,
  specContextAcceptedPaths,
} from "@/lib/spec-tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import {
  arbitraryOutputKindFixture,
  arbitraryUnsupportedVersion,
  arbitraryVersionOnLine,
  grammarSelectionLines,
} from "@testing/generators/spec-tree/grammar-selection";
import { SPEC_TREE_TEST_GENERATOR, specTreeFixtureNodeDirectoryName } from "@testing/generators/spec-tree/spec-tree";
import {
  GRAMMAR_SELECTION_DECLARATION_FIELD,
  GRAMMAR_SELECTION_FIXTURE,
  readFixtureUnderDeclaredLine,
  withGrammarSelectionEnv,
} from "@testing/harnesses/spec-tree/grammar-selection";

describe("declaration-selected grammar", () => {
  it("reads a tree in the 4.0 grammar when the declared version is on the 4.0 line", async () => {
    await withGrammarSelectionEnv(
      GRAMMAR_SELECTION_FIXTURE.FOUR_LINE,
      {
        [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: sampleGeneratedValue(
          arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO),
        ),
      },
      async (env) => {
        const snapshot = await env.read();

        expect(await env.rootFilePaths()).toEqual([
          [SPEC_TREE_CONFIG.ROOT_DIRECTORY, snapshot.product?.id].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
        ]);
        expect(snapshot.allNodes.map(({ id }) => id)).toEqual([
          `10-ledger${KIND_REGISTRY.substrate.suffix}`,
          `20-routing${KIND_REGISTRY.domain.suffix}`,
          `30-console${KIND_REGISTRY.surface.suffix}`,
        ]);
        expect(snapshot.superseded.map(({ id }) => id)).toEqual([
          `40-archive${KIND_REGISTRY.enabler.suffix}`,
          `50-metrics${KIND_REGISTRY.outcome.suffix}`,
        ]);
        expect(snapshot.residual.map(({ id }) => id)).toEqual([]);
      },
    );
  });

  it("reads a tree in the 3.x grammar when the declared version is on the 3.2 line", async () => {
    await withGrammarSelectionEnv(
      GRAMMAR_SELECTION_FIXTURE.THREE_LINE,
      {
        [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: sampleGeneratedValue(
          arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.THREE_TWO),
        ),
      },
      async (env) => {
        const snapshot = await env.read();

        expect(await env.rootFilePaths()).toEqual([
          [SPEC_TREE_CONFIG.ROOT_DIRECTORY, snapshot.product?.id].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
        ]);
        expect(snapshot.allNodes.map(({ id }) => id)).toEqual([
          `10-forge${KIND_REGISTRY.enabler.suffix}`,
          `20-relay${KIND_REGISTRY.outcome.suffix}`,
        ]);
        expect(snapshot.superseded.map(({ id }) => id)).toEqual([]);
        expect(snapshot.residual.map(({ id }) => id)).toEqual([
          `30-panel${KIND_REGISTRY.surface.suffix}`,
          `40-vault${KIND_REGISTRY.substrate.suffix}`,
        ]);
      },
    );
  });

  it("reads both grammars into one tree when a 3.2 migration source accompanies a 4.0 target", async () => {
    await withGrammarSelectionEnv(
      GRAMMAR_SELECTION_FIXTURE.MIGRATING,
      {
        [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: sampleGeneratedValue(
          arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO),
        ),
        [GRAMMAR_SELECTION_DECLARATION_FIELD.MIGRATING_FROM]: sampleGeneratedValue(
          arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.THREE_TWO),
        ),
      },
      async (env) => {
        const snapshot = await env.read();

        expect(await env.rootFilePaths()).toEqual([
          [SPEC_TREE_CONFIG.ROOT_DIRECTORY, snapshot.product?.id].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
        ]);
        expect(snapshot.allNodes.map(({ id }) => id)).toEqual([
          `10-anvil${KIND_REGISTRY.substrate.suffix}`,
          `20-beacon${KIND_REGISTRY.domain.suffix}`,
          `30-cockpit${KIND_REGISTRY.enabler.suffix}`,
          `40-depot${KIND_REGISTRY.outcome.suffix}`,
        ]);
        expect(snapshot.superseded.map(({ id }) => id)).toEqual([]);
        expect(snapshot.residual.map(({ id }) => id)).toEqual([]);
      },
    );
  });

  it("fails the read naming an unsupported declared version and the lines SPX reads", async () => {
    const version = sampleGeneratedValue(arbitraryUnsupportedVersion());

    await withGrammarSelectionEnv(
      GRAMMAR_SELECTION_FIXTURE.FOUR_LINE,
      { [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: version },
      async (env) => {
        const failure = await env.read().then(() => undefined, (error: unknown) => error);

        expect(failure).toBeInstanceOf(Error);
        expect((failure as Error).message).toContain(version);
        for (const line of grammarSelectionLines()) {
          expect((failure as Error).message).toContain(line);
        }
      },
    );
  });

  it("fails the read naming an unsupported migration source and the lines SPX reads", async () => {
    const migratingFrom = sampleGeneratedValue(arbitraryUnsupportedVersion());

    await withGrammarSelectionEnv(
      GRAMMAR_SELECTION_FIXTURE.MIGRATING,
      {
        [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: sampleGeneratedValue(
          arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO),
        ),
        [GRAMMAR_SELECTION_DECLARATION_FIELD.MIGRATING_FROM]: migratingFrom,
      },
      async (env) => {
        const failure = await env.read().then(() => undefined, (error: unknown) => error);

        expect(failure).toBeInstanceOf(Error);
        expect((failure as Error).message).toContain(migratingFrom);
        for (const line of grammarSelectionLines()) {
          expect((failure as Error).message).toContain(line);
        }
      },
    );
  });

  it("fails the read naming each root spec when the tree holds more than one", async () => {
    await withGrammarSelectionEnv(
      GRAMMAR_SELECTION_FIXTURE.TWO_ROOTS,
      {
        [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: sampleGeneratedValue(
          arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO),
        ),
        [GRAMMAR_SELECTION_DECLARATION_FIELD.MIGRATING_FROM]: sampleGeneratedValue(
          arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.THREE_TWO),
        ),
      },
      async (env) => {
        const failure = await env.read().then(() => undefined, (error: unknown) => error);

        expect(failure).toBeInstanceOf(Error);
        for (const path of await env.rootFilePaths()) {
          expect((failure as Error).message).toContain(path);
        }
      },
    );
  });

  it("fails the read naming each root product file when a 4.0 tree holds more than one", async () => {
    const fourZeroVersion = sampleGeneratedValue(arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO));
    for (
      const fixture of [
        GRAMMAR_SELECTION_FIXTURE.TWO_ROOTS_FOUR_ZERO_MIXED,
        GRAMMAR_SELECTION_FIXTURE.TWO_ROOTS_FOUR_ZERO_PRODUCTS,
        GRAMMAR_SELECTION_FIXTURE.TWO_ROOTS_FOUR_ZERO_COMPAT,
      ]
    ) {
      await withGrammarSelectionEnv(
        fixture,
        { [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: fourZeroVersion },
        async (env) => {
          const failure = await env.read().then(() => undefined, (error: unknown) => error);

          expect(failure).toBeInstanceOf(Error);
          for (const path of await env.rootFilePaths()) {
            expect((failure as Error).message).toContain(path);
          }
        },
      );
    }
  });

  it("fails the read naming a 4.0 root product file whose front matter omits kind: product, while admitting it during 3.x migration", async () => {
    const fourZeroVersion = sampleGeneratedValue(arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO));
    for (
      const fixture of [
        GRAMMAR_SELECTION_FIXTURE.ROOT_WITHOUT_KIND,
        GRAMMAR_SELECTION_FIXTURE.ROOT_PRODUCT_WITHOUT_KIND,
      ]
    ) {
      await withGrammarSelectionEnv(
        fixture,
        { [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: fourZeroVersion },
        async (env) => {
          const failure = await env.read().then(() => undefined, (error: unknown) => error);

          expect(failure).toBeInstanceOf(Error);
          for (const path of await env.rootFilePaths()) {
            expect((failure as Error).message).toContain(path);
          }
        },
      );
    }

    await withGrammarSelectionEnv(
      GRAMMAR_SELECTION_FIXTURE.ROOT_PRODUCT_WITHOUT_KIND,
      {
        [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: fourZeroVersion,
        [GRAMMAR_SELECTION_DECLARATION_FIELD.MIGRATING_FROM]: sampleGeneratedValue(
          arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.THREE_TWO),
        ),
      },
      async (env) => {
        const snapshot = await env.read();

        expect(await env.rootFilePaths()).toEqual([
          [SPEC_TREE_CONFIG.ROOT_DIRECTORY, snapshot.product?.id].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
        ]);
      },
    );
  });

  it("assembles 4.0 root and nested/portfolio .product Vision files with fallback to .spec.md for context queries", async () => {
    const fourZeroVersion = sampleGeneratedValue(arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO));
    await withGrammarSelectionEnv(
      GRAMMAR_SELECTION_FIXTURE.FOUR_LINE_PRODUCT_VISION,
      { [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: fourZeroVersion },
      async (env) => {
        const snapshot = await env.read();

        expect(snapshot.product?.ref?.path).toBe(
          [SPEC_TREE_CONFIG.ROOT_DIRECTORY, snapshot.product?.id].join(SPEC_TREE_GRAMMAR.PATH_SEPARATOR),
        );
        const productNodes = snapshot.allNodes.filter((node) => node.kind === SPEC_TREE_CONFIG.PRODUCT.KIND);
        expect(productNodes).toHaveLength(3);
        const resolvedPaths = productNodes.map((node) => node.ref?.path);
        for (const path of resolvedPaths) {
          expect(path).toBeDefined();
          expect(env.filePaths().has(path ?? "")).toBe(true);
          const [fileName = "", directoryName = ""] = (path ?? "").split(SPEC_TREE_GRAMMAR.PATH_SEPARATOR).reverse();
          expect(isSpecTreeNodeSpecFileName(directoryName, fileName)).toBe(true);
          expect(isSpecTreeNodeSpecFileName(directoryName, `other-${fileName}`)).toBe(false);
        }
        expect(resolvedPaths.some((path) => path?.endsWith(SPEC_TREE_GRAMMAR.PRODUCT_SUFFIX))).toBe(true);
        expect(resolvedPaths.some((path) => path?.endsWith(SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX))).toBe(true);

        const acceptedPaths = new Set(specContextAcceptedPaths(snapshot).map(({ path }) => path));
        expect(acceptedPaths.has(snapshot.product?.ref?.path ?? "")).toBe(true);
        for (const path of resolvedPaths) {
          expect(acceptedPaths.has(path ?? "")).toBe(true);
        }

        const selections = selectSpecContextDocuments(snapshot, [], env.filePaths(), KIND_REGISTRY);
        const projected = await Promise.all(
          selections.map(async (selection) =>
            projectSpecContextDocument(selection, await env.readFile(selection.path))
          ),
        );
        expect(projected.map((entry) => entry.type)).toEqual(
          selections.map(() => SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT),
        );
        for (const path of resolvedPaths) {
          expect(projected.some((entry) => entry.path === path)).toBe(true);
        }
      },
    );

    await withGrammarSelectionEnv(
      GRAMMAR_SELECTION_FIXTURE.FOUR_LINE_COMPAT_ROOT,
      { [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: fourZeroVersion },
      async (env) => {
        const snapshot = await env.read();

        expect(snapshot.product?.ref?.path?.endsWith(SPEC_TREE_GRAMMAR.SPEC_FILE.CANONICAL_SUFFIX)).toBe(true);
        const productNodes = snapshot.allNodes.filter((node) => node.kind === SPEC_TREE_CONFIG.PRODUCT.KIND);
        expect(productNodes).toHaveLength(2);
        for (const node of productNodes) {
          expect(node.ref?.path?.endsWith(SPEC_TREE_GRAMMAR.PRODUCT_SUFFIX)).toBe(true);
          expect(env.filePaths().has(node.ref?.path ?? "")).toBe(true);
        }
      },
    );
  });

  it("fails the read naming a 4.0 root spec whose front matter is not valid YAML", async () => {
    await withGrammarSelectionEnv(
      GRAMMAR_SELECTION_FIXTURE.MALFORMED_ROOT_FRONT_MATTER,
      {
        [GRAMMAR_SELECTION_DECLARATION_FIELD.VERSION]: sampleGeneratedValue(
          arbitraryVersionOnLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO),
        ),
      },
      async (env) => {
        const failure = await env.read().then(() => undefined, (error: unknown) => error);

        expect(failure).toBeInstanceOf(Error);
        for (const path of await env.rootFilePaths()) {
          expect((failure as Error).message).toContain(path);
        }
      },
    );
  });

  it("classifies one materialized tree with a 3.x node kind as valid under a 3.2 declaration and superseded under a 4.0 declaration", async () => {
    const fixture = sampleGeneratedValue(SPEC_TREE_TEST_GENERATOR.representativeFixture(KIND_REGISTRY));

    const underThreeTwo = await readFixtureUnderDeclaredLine(SPEC_TREE_METHODOLOGY_LINE.THREE_TWO, fixture);
    const underFourZero = await readFixtureUnderDeclaredLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO, fixture);
    const rootDirectory = specTreeFixtureNodeDirectoryName(KIND_REGISTRY, fixture.root);

    expect(underThreeTwo.allNodes.map(({ id }) => id)).toContain(rootDirectory);
    expect(underFourZero.allNodes.map(({ id }) => id)).not.toContain(rootDirectory);
    expect(underFourZero.superseded.map(({ id }) => id)).toContain(rootDirectory);
  });

  it("classifies one materialized tree with a 4.0 output node kind as invalid under a 3.2 declaration and valid under a 4.0 declaration", async () => {
    const fixture = sampleGeneratedValue(arbitraryOutputKindFixture(KIND_REGISTRY));

    const underThreeTwo = await readFixtureUnderDeclaredLine(SPEC_TREE_METHODOLOGY_LINE.THREE_TWO, fixture);
    const underFourZero = await readFixtureUnderDeclaredLine(SPEC_TREE_METHODOLOGY_LINE.FOUR_ZERO, fixture);
    const rootDirectory = specTreeFixtureNodeDirectoryName(KIND_REGISTRY, fixture.root);

    expect(underFourZero.allNodes.map(({ id }) => id)).toContain(rootDirectory);
    expect(underThreeTwo.allNodes.map(({ id }) => id)).not.toContain(rootDirectory);
    expect(underThreeTwo.residual.map(({ id }) => id)).toContain(rootDirectory);
  });
});

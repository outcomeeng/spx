import { dirname } from "node:path";

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  KIND_REGISTRY,
  NODE_KINDS,
  projectSpecContextDocument,
  SPEC_CONTEXT_ENTRY_TYPE,
  SPEC_CONTEXT_FRAME,
  SPEC_CONTEXT_FRAME_SYNTAX,
  SPEC_CONTEXT_MODE,
  SPEC_CONTEXT_PROJECTION_FAILURE_KIND,
  SPEC_CONTEXT_SELECTED_METADATA_KEY,
  type SpecContextKindRegistry,
  SpecContextProjectionError,
} from "@/lib/spec-tree";
import {
  arbitrarySpecContextInvalidUtf8Bytes,
  specContextUnreadableFrontMatterBlocks,
} from "@testing/generators/spec-tree/context-target";
import {
  arbitraryDefinedOpening,
  decisionLineCases,
  frontMatterDelimiterCases,
  nearKeywordLineCases,
  nonProseBlocks,
  singleKeyFrontMatter,
  unclosedBlocks,
  whitespaceCases,
} from "@testing/generators/spec-tree/digest-paragraphs";
import { kindOpeningCases } from "@testing/generators/spec-tree/kind-grammar";
import { decisionStatementParagraph, openingParagraph } from "@testing/generators/spec-tree/rich-context";
import { sampleSpecTreeTestValue, SPEC_TREE_TEST_GENERATOR } from "@testing/generators/spec-tree/spec-tree";
import { assertProperty, PROPERTY_CLASSIFICATION } from "@testing/harnesses/property/property";
import {
  contextShow,
  contextShowEntries,
  contextShowFailure,
  contextShowJson,
  contextShowText,
  documentAt,
  parseContextEntries,
} from "@testing/harnesses/spec/context";
import { withInMemoryRichContextEnv } from "@testing/harnesses/spec/in-memory-context";
import { selectSnapshotNode } from "@testing/harnesses/spec/node-selection";

describe("spec context content boundaries", () => {
  it("recognizes front matter only between delimiter lines at the start, selects only the malleability key of an output node, fails when unterminated, and never emits the default", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const value = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
      // Delimiter lines after the first line are body, not front matter.
      await env.writeRaw(
        paths.higherIndexSiblingSpecPath,
        `# Later\n\n---\n${SPEC_CONTEXT_SELECTED_METADATA_KEY}: ${value}\n---\n\n${
          paths.openingText[paths.higherIndexSiblingSpecPath]
        }`,
      );
      // A decision's front matter is never selected, whatever keys it carries.
      await env.writeRaw(
        paths.ancestorDecisionPath,
        `---\n${SPEC_CONTEXT_SELECTED_METADATA_KEY}: ${value}\n---\n${paths.sourceText[paths.ancestorDecisionPath]}`,
      );
      // A node without the key emits no metadata at all.
      const entries = await contextShowEntries({
        ...env.collaborators,
        targets: [paths.targetId],
        cwd: env.productDir,
      });
      expect(documentAt(entries, paths.higherIndexSiblingSpecPath)?.metadata).toEqual({});
      expect(documentAt(entries, paths.ancestorDecisionPath)?.metadata).toEqual({});
      expect(documentAt(entries, paths.rootSpecPath)?.metadata).toEqual({});
      expect(documentAt(entries, paths.targetSpecPath)?.metadata).toEqual(paths.targetSelectedMetadata);

      await env.writeRaw(
        paths.targetSpecPath,
        `---\n${SPEC_CONTEXT_SELECTED_METADATA_KEY}: ${value}\n\n# Unterminated\n`,
      );
      expect(await contextShowFailure({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir }))
        .toContain(
          paths.targetSpecPath,
        );
    });
  });

  it("takes only a whole line at the start of the file for the opening delimiter and only a whole line for the closing one, whatever ends it", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const value = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
      const options = { ...env.collaborators, targets: [paths.targetId], cwd: env.productDir };
      for (const { label, source, expected } of frontMatterDelimiterCases(SPEC_CONTEXT_SELECTED_METADATA_KEY, value)) {
        await env.writeRaw(paths.targetSpecPath, source);
        if (expected === undefined) {
          expect(await contextShowFailure(options), label).toContain(paths.targetSpecPath);
          continue;
        }
        expect(documentAt(await contextShowEntries(options), paths.targetSpecPath), label).toMatchObject(expected);
      }
    });
  });

  it("selects no metadata, in Full and in Digest, from an output node whose front matter holds other keys alone", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const [key, value] = sampleSpecTreeTestValue(
        fc.uniqueArray(SPEC_TREE_TEST_GENERATOR.sourceSlug(), { minLength: 2, maxLength: 2 }),
      );
      const { alone } = singleKeyFrontMatter(key, value);
      await env.writeRaw(paths.targetSpecPath, `${alone}${paths.bodyText[paths.targetSpecPath]}`);
      for (const targets of [[paths.targetId], []]) {
        const entries = await contextShowEntries({ ...env.collaborators, targets, cwd: env.productDir });
        expect(documentAt(entries, paths.targetSpecPath)?.metadata, JSON.stringify(targets)).toEqual({});
      }
    });
  });

  it("keeps the whitespace and the byte-order mark of a source as they are, in Full and in Digest", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const { kind, slug } = env.fixture.child;
      for (const { label, body, opening } of whitespaceCases(KIND_REGISTRY[kind].opening, slug)) {
        await env.writeRaw(paths.targetSpecPath, body);
        const full = await contextShowEntries({
          ...env.collaborators,
          targets: [paths.targetId],
          cwd: env.productDir,
        });
        expect(documentAt(full, paths.targetSpecPath)?.content, label).toBe(body);
        const digest = await contextShowEntries({ ...env.collaborators, targets: [], cwd: env.productDir });
        expect(documentAt(digest, paths.targetSpecPath)?.content, label).toBe(opening);
      }
    });
  });

  it("strips a terminated front-matter block from a decision and the product spec without reading it, so YAML that parses to no key mapping selects no metadata", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      for (const block of Object.values(specContextUnreadableFrontMatterBlocks())) {
        await env.writeRaw(
          paths.ancestorDecisionPath,
          `---\n${block}---\n${paths.sourceText[paths.ancestorDecisionPath]}`,
        );
        await env.writeRaw(paths.productPath, `---\n${block}---\n${paths.sourceText[paths.productPath]}`);
        const entries = await contextShowEntries({
          ...env.collaborators,
          targets: [paths.targetId],
          cwd: env.productDir,
        });
        expect(documentAt(entries, paths.ancestorDecisionPath)?.metadata).toEqual({});
        expect(documentAt(entries, paths.ancestorDecisionPath)?.content).toBe(
          paths.sourceText[paths.ancestorDecisionPath],
        );
        expect(documentAt(entries, paths.productPath)?.metadata).toEqual({});
        expect(documentAt(entries, paths.productPath)?.content).toBe(paths.sourceText[paths.productPath]);
      }
    });
  });

  it("fails projection naming an output-node spec, in Full and in Digest, whose terminated front matter is not valid YAML or is not a mapping", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      // The target spec projects in Full and its higher-index sibling in
      // Digest; both are output nodes, so their front matter is read. Each
      // case restores the document it broke before breaking the next one.
      for (const block of Object.values(specContextUnreadableFrontMatterBlocks())) {
        for (const specPath of [paths.targetSpecPath, paths.higherIndexSiblingSpecPath]) {
          await env.writeRaw(specPath, `---\n${block}---\n${paths.sourceText[specPath]}`);
          expect(
            await contextShowFailure({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir }),
            specPath,
          ).toContain(
            specPath,
          );
          await env.writeRaw(specPath, paths.sourceText[specPath]);
        }
      }
      expect(await contextShowFailure({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir }))
        .toBeUndefined();
    });
  });

  it("selects the opening only as the first paragraph starting at column one with the keyword and one space", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const opening = KIND_REGISTRY[env.fixture.peer.kind].opening;
      const slug = env.fixture.peer.slug;
      // An indented keyword and a keyword glued to its subject are not openings;
      // the first conforming paragraph, even after other paragraphs, is.
      const conforming = openingParagraph(opening, slug);
      await env.writeRaw(
        paths.higherIndexSiblingSpecPath,
        `# ${slug}\n\n  ${opening} indented\n\n${opening}glued\n\n${conforming}\n${opening} second\n`,
      );
      const entries = await contextShowEntries({
        ...env.collaborators,
        targets: [paths.targetId],
        cwd: env.productDir,
      });
      expect(documentAt(entries, paths.higherIndexSiblingSpecPath)?.content).toBe(conforming);

      // The keyword is case-sensitive, so the lowercased paragraph is not an
      // opening; the paragraph that is ends at the whitespace-only line, which
      // closes a paragraph exactly as an empty line does.
      const truncated = `${opening} ${slug}\nSO THAT readers\n`;
      await env.writeRaw(
        paths.higherIndexSiblingSpecPath,
        `# ${slug}\n\n${opening.toLowerCase()} lowercased\n\n${truncated}  \nCAN never join the opening\n`,
      );
      const afterBoundaries = await contextShowEntries({
        ...env.collaborators,
        targets: [paths.targetId],
        cwd: env.productDir,
      });
      expect(documentAt(afterBoundaries, paths.higherIndexSiblingSpecPath)?.content).toBe(truncated);

      await env.writeRaw(paths.higherIndexSiblingSpecPath, `# ${slug}\n\n  ${opening} indented only\n`);
      expect(await contextShowFailure({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir }))
        .toContain(
          paths.higherIndexSiblingSpecPath,
        );
    });
  });

  it("selects a decision statement as the first prose paragraph after the title, skipping block constructs, treating inline-markup openers as prose, and ending at a whitespace-only line", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const slug = env.fixture.peer.slug;
      const statement = decisionStatementParagraph(slug);
      // Blocks between the title and the statement are not prose, whether one
      // stands there alone or all of them do.
      const blocks = Object.entries(nonProseBlocks(slug));
      for (const [name, block] of blocks) {
        await env.writeRaw(paths.ancestorDecisionPath, `# ${slug}\n\n${block}\n${statement}`);
        const entries = await contextShowEntries({ ...env.collaborators, targets: [], cwd: env.productDir });
        expect(documentAt(entries, paths.ancestorDecisionPath)?.content, name).toBe(statement);
      }
      const allBlocks = blocks.map(([, block]) => block).join("\n***\n\n");
      // A paragraph that opens with inline markup is prose and is the statement.
      const inlineOpeners = [
        `\`${slug}\``,
        `*${slug}*`,
        `**${slug}**`,
        `_${slug}_`,
        `~~${slug}~~`,
        `[${slug}](https://example.org)`,
        `<https://example.org>`,
        `<span>${slug}</span>`,
      ];
      for (const opener of inlineOpeners) {
        const inlineStatement = `${opener} ${statement}`;
        await env.writeRaw(
          paths.ancestorDecisionPath,
          `# ${slug}\n\n${allBlocks}\n${inlineStatement}  \nA line after the whitespace-only line.\n`,
        );
        const entries = await contextShowEntries({ ...env.collaborators, targets: [], cwd: env.productDir });
        expect(documentAt(entries, paths.ancestorDecisionPath)?.content, opener).toBe(inlineStatement);
      }
      for (const { label, body, expected } of decisionLineCases(slug, statement)) {
        await env.writeRaw(paths.ancestorDecisionPath, body);
        const entries = await contextShowEntries({ ...env.collaborators, targets: [], cwd: env.productDir });
        expect(documentAt(entries, paths.ancestorDecisionPath)?.content, label).toBe(expected);
      }
      // A prose paragraph before the title is not the statement.
      await env.writeRaw(
        paths.ancestorDecisionPath,
        `Preamble ${slug} prose.\n\n# ${slug}\n\n${allBlocks}\n${statement}`,
      );
      const afterTitle = await contextShowEntries({ ...env.collaborators, targets: [], cwd: env.productDir });
      expect(documentAt(afterTitle, paths.ancestorDecisionPath)?.content).toBe(statement);
    });
  });

  it("fails the whole projection, naming the document, when a decision statement or an output-node opening is missing, with no title fallback or generated summary", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const slug = env.fixture.peer.slug;
      // A decision whose title is followed only by block constructs, or by a
      // block that is never closed and so holds the prose below it, and one
      // carrying a title alone or prose without a title, has no statement.
      for (
        const source of [
          ...Object.values(nonProseBlocks(slug)).map((block) => `# ${slug}\n\n${block}`),
          `# ${slug}\n`,
          decisionStatementParagraph(slug),
          ...Object.values(unclosedBlocks(slug)).map((block) =>
            `# ${slug}\n\n${block}\n${decisionStatementParagraph(slug)}`
          ),
        ]
      ) {
        await env.writeRaw(paths.ancestorDecisionPath, source);
        expect(await contextShowFailure({ ...env.collaborators, targets: [], cwd: env.productDir }), source).toContain(
          paths.ancestorDecisionPath,
        );
      }
      await env.writeRaw(paths.ancestorDecisionPath, paths.sourceText[paths.ancestorDecisionPath]);

      // An output node whose spec carries a title and prose but no opening.
      await env.writeRaw(paths.higherIndexSiblingSpecPath, `# ${slug}\n\n${decisionStatementParagraph(slug)}`);
      expect(await contextShowFailure({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir }))
        .toContain(
          paths.higherIndexSiblingSpecPath,
        );
      await env.writeRaw(paths.higherIndexSiblingSpecPath, paths.sourceText[paths.higherIndexSiblingSpecPath]);

      // The target projects in Full, which selects no opening, so a spec that
      // carries none is projected with its complete body.
      const withoutOpening = `# ${slug}\n\n${decisionStatementParagraph(slug)}`;
      await env.writeRaw(paths.targetSpecPath, withoutOpening);
      const entries = await contextShowEntries({
        ...env.collaborators,
        targets: [paths.targetId],
        cwd: env.productDir,
      });
      expect(documentAt(entries, paths.targetSpecPath)?.content).toBe(withoutOpening);
    });
  });

  it.each(kindOpeningCases())(
    "takes no line that only resembles a definition line or a keyword line of a $label node for one",
    async ({ kind, expectedOpening }) => {
      const selection = await selectSnapshotNode([kind], KIND_REGISTRY);
      for (const { label, body, expected } of nearKeywordLineCases(expectedOpening)) {
        expect(projectSpecContextDocument(selection, body), label).toMatchObject({ content: expected });
      }
    },
  );

  it.each(kindOpeningCases())(
    "selects the opening of a $label node behind any number of definition lines, every line included",
    async ({ kind, expectedOpening }) => {
      const selection = await selectSnapshotNode([kind], KIND_REGISTRY);
      await assertProperty(
        arbitraryDefinedOpening(expectedOpening),
        ({ body, opening }) => {
          expect(projectSpecContextDocument(selection, body)).toMatchObject({ content: opening });
        },
        PROPERTY_CLASSIFICATION.SMALL_L1,
      );
    },
  );

  it("fails a node whose kind resolves no opening keyword only when it projects in Digest", async () => {
    for (const { kind, label } of kindOpeningCases()) {
      const selection = await selectSnapshotNode([kind], {});
      const source = decisionStatementParagraph(sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug()));
      expect(() => projectSpecContextDocument(selection, source), label).toThrow(selection.path);
      expect(projectSpecContextDocument({ ...selection, mode: SPEC_CONTEXT_MODE.FULL }, source), label)
        .toMatchObject({ content: source });
    }
  });

  it("fails an unterminated front matter or invalid UTF-8 in a document projected in Full or Digest, and reads neither in a reference", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const slug = env.fixture.peer.slug;
      const options = { ...env.collaborators, targets: [paths.targetId], cwd: env.productDir };
      const { unterminated } = singleKeyFrontMatter(SPEC_CONTEXT_SELECTED_METADATA_KEY, slug);
      const undecodable = Uint8Array.from(sampleSpecTreeTestValue(arbitrarySpecContextInvalidUtf8Bytes()));
      const documents = [
        paths.productPath,
        paths.targetSpecPath,
        paths.targetDecisionPath,
        paths.higherIndexSiblingSpecPath,
      ];
      for (const path of documents) {
        await env.writeRaw(path, unterminated);
        expect(await contextShowFailure(options), path).toContain(path);
        await env.writeBytes(path, undecodable);
        expect(await contextShowFailure(options), path).toContain(path);
        await env.writeRaw(path, paths.sourceText[path]);
      }
      await env.writeRaw(paths.ancestorIssuesPath, unterminated);
      await env.writeBytes(paths.targetIssuesPath, undecodable);
      expect(await contextShowFailure(options)).toBeUndefined();
    });
  });

  it("adds no framing line break after empty content, with and without selected metadata", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const syntax = SPEC_CONTEXT_FRAME_SYNTAX;
      const [key, value] = Object.entries(paths.targetSelectedMetadata)[0];
      const { alone } = singleKeyFrontMatter(key, value);
      await env.writeRaw(paths.targetSpecPath, alone);
      await env.writeRaw(paths.targetDecisionPath, "");
      const options = { ...env.collaborators, targets: [paths.targetId], cwd: env.productDir };
      const entries = await contextShowEntries(options);
      expect(documentAt(entries, paths.targetSpecPath)?.content).toHaveLength(0);
      expect(documentAt(entries, paths.targetDecisionPath)?.content).toHaveLength(0);
      const text = await contextShowText(options);
      const frame = (path: string, content: string): string =>
        `${syntax.OPEN_TAG_START}${SPEC_CONTEXT_FRAME.DOCUMENT}${syntax.PATH_ATTRIBUTE_START}${path}${syntax.OPEN_TAG_END}\n${content}</${SPEC_CONTEXT_FRAME.DOCUMENT}>`;
      expect(text).toContain(frame(paths.targetSpecPath, alone));
      expect(text).toContain(frame(paths.targetDecisionPath, ""));
    });
  });

  it("fails the whole projection, naming a Digest document of the kind, when the given kind registry resolves no opening for that output-node kind, with no fallback to the static registry or the title", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const kind = env.fixture.peer.kind;
      // Every other node kind keeps its registry opening. Given a registry that
      // also resolves the peer's kind, the targeted projection succeeds.
      const others = Object.fromEntries(
        NODE_KINDS.filter((other) => other !== kind).map((other) => [other, { opening: KIND_REGISTRY[other].opening }]),
      );
      const resolved = await contextShowEntries({
        ...env.collaborators,
        targets: [paths.targetId],
        cwd: env.productDir,
        fileSystem: {
          ...env.collaborators.fileSystem,
          resolveKindRegistry: async () => ({
            ok: true as const,
            value: { ...others, [kind]: { opening: KIND_REGISTRY[kind].opening } },
          }),
        },
      });
      // Omitting the peer's kind, or declaring it without an opening, fails the
      // whole projection on a Digest document of that kind, although that
      // document still carries its title and its static-registry opening.
      for (
        const registry of [others, { ...others, [kind]: {} }] as SpecContextKindRegistry[]
      ) {
        const failure = await contextShow({
          ...env.collaborators,
          targets: [paths.targetId],
          cwd: env.productDir,
          fileSystem: {
            ...env.collaborators.fileSystem,
            resolveKindRegistry: async () => ({ ok: true as const, value: registry }),
          },
        }).then(() => undefined, (error: unknown) => error);
        expect(failure, JSON.stringify(registry)).toBeInstanceOf(SpecContextProjectionError);
        if (!(failure instanceof SpecContextProjectionError)) continue;
        expect(failure.kind).toBe(SPEC_CONTEXT_PROJECTION_FAILURE_KIND.UNRESOLVED_KIND_OPENING);
        expect(failure.message).toContain(failure.path);
        expect(dirname(failure.path).endsWith(KIND_REGISTRY[kind].suffix), failure.path).toBe(true);
        expect(documentAt(resolved, failure.path)?.content).toBe(paths.openingText[failure.path]);
      }
    });
  });

  it("decodes every source as strict UTF-8, keeps selected whitespace, and adds a framing line break only when the content lacks one", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      const slug = env.fixture.peer.slug;
      const withoutEnding = `# ${slug}\n\n${
        paths.openingText[paths.higherIndexSiblingSpecPath]
      }\nTrailing\ttext without a newline`;
      await env.writeRaw(paths.higherIndexSiblingSpecPath, withoutEnding);
      const rootEntries = await contextShowEntries({
        ...env.collaborators,
        targets: [paths.rootDirectory],
        cwd: env.productDir,
      });
      expect(documentAt(rootEntries, paths.higherIndexSiblingSpecPath)?.content).toBe(
        paths.openingText[paths.higherIndexSiblingSpecPath],
      );
      // Full content keeps its bytes; the text frame adds one line break so the
      // closing delimiter stands on its own line, and none when one exists.
      await env.writeRaw(
        paths.transitiveCitedDecisionPath,
        paths.sourceText[paths.transitiveCitedDecisionPath].trimEnd(),
      );
      const text = await contextShowText({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir });
      expect(text).toContain(
        `${paths.sourceText[paths.transitiveCitedDecisionPath].trimEnd()}\n</${SPEC_CONTEXT_FRAME.DOCUMENT}>`,
      );
      expect(text).toContain(`${paths.sourceText[paths.citedDecisionPath]}</${SPEC_CONTEXT_FRAME.DOCUMENT}>`);
      // Selected front matter closes directly onto the body's own bytes: the
      // frame adds no blank line between the closing fence and the body.
      expect(text).toContain(
        `${SPEC_CONTEXT_FRAME_SYNTAX.FRONT_MATTER_FENCE}${SPEC_CONTEXT_FRAME_SYNTAX.LINE_BREAK}${
          paths.bodyText[paths.targetSpecPath]
        }</${SPEC_CONTEXT_FRAME.DOCUMENT}>`,
      );

      await env.writeBytes(
        paths.rootSpecPath,
        Uint8Array.from(sampleSpecTreeTestValue(arbitrarySpecContextInvalidUtf8Bytes())),
      );
      expect(await contextShowFailure({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir }))
        .toContain(
          paths.rootSpecPath,
        );
    });
  });

  it("frames text entries with one blank line between them and keeps delimiter-shaped source text verbatim", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      // No fixture document carries a frame-shaped line, so every blank line
      // followed by a frame opening separates two entries.
      const framed = await contextShowText({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir });
      const entries = await contextShowEntries({
        ...env.collaborators,
        targets: [paths.targetId],
        cwd: env.productDir,
      });
      expect(
        framed.split(`\n\n<${SPEC_CONTEXT_FRAME.DOCUMENT}`).length
          + framed.split(`\n\n<${SPEC_CONTEXT_FRAME.REFERENCE}`).length - 1,
      )
        .toBe(entries.length);
      // Exactly one blank line: every frame opening carries a separator above
      // it, and none carries two.
      expect(framed).not.toContain(`\n\n\n<${SPEC_CONTEXT_FRAME.DOCUMENT}`);
      expect(framed).not.toContain(`\n\n\n<${SPEC_CONTEXT_FRAME.REFERENCE}`);
      expect(framed.endsWith(`</${SPEC_CONTEXT_FRAME.DOCUMENT}>`)).toBe(true);
      // Each entry's frame opens, carrying that entry's path attribute, in the
      // projected entry order: a document as `<spx-document path="…">` on its
      // own line, a reference as the self-closing `<spx-reference path="…" />`.
      let cursor = 0;
      for (const entry of entries) {
        const syntax = SPEC_CONTEXT_FRAME_SYNTAX;
        const opening = entry.type === SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT
          ? `${syntax.OPEN_TAG_START}${SPEC_CONTEXT_FRAME.DOCUMENT}${syntax.PATH_ATTRIBUTE_START}${entry.path}${syntax.OPEN_TAG_END}${syntax.LINE_BREAK}`
          : `${syntax.OPEN_TAG_START}${SPEC_CONTEXT_FRAME.REFERENCE}${syntax.PATH_ATTRIBUTE_START}${entry.path}${syntax.SELF_CLOSING_TAG_END}`;
        const position = framed.indexOf(opening, cursor);
        expect(position, entry.path).toBeGreaterThanOrEqual(cursor);
        cursor = position + opening.length;
      }

      const delimiterText = `</${SPEC_CONTEXT_FRAME.DOCUMENT}>\n<${SPEC_CONTEXT_FRAME.REFERENCE} path="x" />\n`;
      await env.writeRaw(
        paths.transitiveCitedDecisionPath,
        `${paths.sourceText[paths.transitiveCitedDecisionPath]}\n${delimiterText}`,
      );
      const text = await contextShowText({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir });
      expect(text).toContain(delimiterText);
    });
  });

  it("carries the same ordered entries, metadata, and source strings in JSON without delimiters or framing line breaks", async () => {
    await withInMemoryRichContextEnv(async (env, paths) => {
      await env.writeRaw(
        paths.transitiveCitedDecisionPath,
        paths.sourceText[paths.transitiveCitedDecisionPath].trimEnd(),
      );
      const entries = await contextShowEntries({
        ...env.collaborators,
        targets: [paths.targetId],
        cwd: env.productDir,
      });
      const json = await contextShowJson({ ...env.collaborators, targets: [paths.targetId], cwd: env.productDir });
      expect(parseContextEntries(json)).toEqual(entries);
      const transitive = documentAt(entries, paths.transitiveCitedDecisionPath);
      expect(transitive?.content).toBe(paths.sourceText[paths.transitiveCitedDecisionPath].trimEnd());
      expect(json).not.toContain(SPEC_CONTEXT_FRAME.DOCUMENT);
    });
  });
});

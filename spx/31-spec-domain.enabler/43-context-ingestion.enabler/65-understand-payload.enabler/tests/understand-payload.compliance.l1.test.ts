import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { METHODOLOGY_CONFIG_FIELDS } from "@/config/methodology";
import {
  formatMethodologyVersionName,
  FOUNDATION_MANIFEST_RELATIVE_PATH,
  SOURCE_RECORD_RELATIVE_PATH,
} from "@/lib/methodology";
import { SPEC_CONTEXT_ENTRY_TYPE } from "@/lib/spec-tree";
import * as fc from "fast-check";

import { generatedMethodologyIdentity, generatedMigratingMethodology } from "@testing/generators/config/descriptors";
import {
  arbitraryMarkdownBody,
  generatedSourceRecordProviding,
  methodologyFoundationDocumentPath,
  supportsRangeContaining,
  supportsRangeExcluding,
} from "@testing/generators/methodology/plugin";
import { arbitraryFixtureAuthoredLine, arbitraryMethodologyVersion } from "@testing/generators/methodology/tree";
import { sampleGeneratedValue } from "@testing/generators/sample";
import { sampleSpecTreeTestValue, SPEC_TREE_TEST_GENERATOR } from "@testing/generators/spec-tree/spec-tree";
import { listFilePaths } from "@testing/harnesses/file-tree-walk";
import {
  contextShowEntries,
  contextShowFailure,
  documentAt,
  methodologyTreeConfig,
  writeMethodologyTree,
} from "@testing/harnesses/spec/context";
import { withInMemoryContextEnv, withInMemoryRichContextEnv } from "@testing/harnesses/spec/in-memory-context";

describe("spec context understand payload provider match", () => {
  it("fails naming both declarations when the recorded provides selects another line, fails naming the migration source when no range holds it or the record declares none, and serves the tree when both agree, the provides in either accepted form", async () => {
    const { section: migrating, target: declared, source: migrationSource } = generatedMigratingMethodology(
      arbitraryFixtureAuthoredLine(),
    );
    const version = declared.text;
    const migratingFrom = migrating[METHODOLOGY_CONFIG_FIELDS.MIGRATING_FROM] as string;
    // The generator constructs each version's line beside its text, so the
    // other-line draw and the same-line other-form provides below are chosen
    // by an oracle the production line parse never touches.
    const other = sampleGeneratedValue(
      arbitraryMethodologyVersion(arbitraryFixtureAuthoredLine()).filter((candidate) =>
        candidate.line !== declared.line
      ),
    );
    await withInMemoryContextEnv(methodologyTreeConfig(migrating), async (env) => {
      await env.materialize();
      const snapshot = await env.readFilesystemSnapshot();
      const target = snapshot.allNodes[0];

      const providesOther = await writeMethodologyTree(env, {
        version: declared,
        sourceRecord: generatedSourceRecordProviding(other.text),
      });
      const mismatch = await contextShowFailure({
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: providesOther.treeRoot,
      });
      expect(mismatch).toContain(formatMethodologyVersionName(declared.line));
      expect(mismatch).toContain(formatMethodologyVersionName(other.line));

      const excluding = supportsRangeExcluding(migratingFrom);
      const outsideSupports = await writeMethodologyTree(env, {
        version: declared,
        sourceRecord: generatedSourceRecordProviding(version, excluding),
      });
      const outside = await contextShowFailure({
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: outsideSupports.treeRoot,
      });
      expect(outside).toContain(formatMethodologyVersionName(migrationSource.line));
      expect(outside).toContain(excluding);

      const noSupports = await writeMethodologyTree(env, {
        version: declared,
        sourceRecord: generatedSourceRecordProviding(version),
      });
      const unverifiable = await contextShowFailure({
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: noSupports.treeRoot,
      });
      expect(unverifiable).toContain(formatMethodologyVersionName(migrationSource.line));

      const agreeing = await writeMethodologyTree(env, {
        version: declared,
        sourceRecord: generatedSourceRecordProviding(version, supportsRangeContaining(migratingFrom)),
      });
      const entries = await contextShowEntries({
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: agreeing.treeRoot,
      });
      expect(entries[0]).toMatchObject({
        path: methodologyFoundationDocumentPath(agreeing),
        content: agreeing.coreText,
      });

      const sameLineOtherForm = await writeMethodologyTree(env, {
        version: declared,
        sourceRecord: generatedSourceRecordProviding(declared.line, supportsRangeContaining(migratingFrom)),
      });
      const servedAcrossForms = await contextShowEntries({
        ...env.collaborators,
        targets: [target.id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: sameLineOtherForm.treeRoot,
      });
      expect(servedAcrossForms[0]).toMatchObject({
        path: methodologyFoundationDocumentPath(sameLineOtherForm),
        content: sameLineOtherForm.coreText,
      });
    });
  });
});

describe("spec context understand payload sourcing", () => {
  it("serves the manifest-named core and keeps the manifest, source record, and catalog resources out of show", async () => {
    const identity = generatedMethodologyIdentity(arbitraryFixtureAuthoredLine());
    await withInMemoryContextEnv(methodologyTreeConfig(identity.section), async (env) => {
      await env.materialize();
      // The tree carries the source record, so the absence below is the
      // projection leaving it out rather than the file never existing.
      const fixture = await writeMethodologyTree(env, {
        coreText: sampleGeneratedValue(arbitraryMarkdownBody()),
        version: identity.version,
        sourceRecord: generatedSourceRecordProviding(identity.version.text),
      });
      const snapshot = await env.readFilesystemSnapshot();
      const served = await contextShowEntries({
        ...env.collaborators,
        targets: [snapshot.allNodes[0].id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: fixture.treeRoot,
      });
      expect(served[0]).toEqual({
        type: SPEC_CONTEXT_ENTRY_TYPE.DOCUMENT,
        path: methodologyFoundationDocumentPath(fixture),
        metadata: {},
        content: fixture.coreText,
      });
      for (
        const internal of [FOUNDATION_MANIFEST_RELATIVE_PATH, SOURCE_RECORD_RELATIVE_PATH, ...fixture.catalogPaths]
      ) {
        expect(served.some((entry) => entry.path.endsWith(internal)), internal).toBe(false);
      }
    });
  });

  it("resolves every core-relative catalog resource against the framed bundle path to the shipped resource", async () => {
    const identity = generatedMethodologyIdentity(arbitraryFixtureAuthoredLine());
    await withInMemoryContextEnv(methodologyTreeConfig(identity.section), async (env) => {
      await env.materialize();
      const fixture = await writeMethodologyTree(env, { version: identity.version });
      const snapshot = await env.readFilesystemSnapshot();
      const served = await contextShowEntries({
        ...env.collaborators,
        targets: [snapshot.allNodes[0].id],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: fixture.treeRoot,
      });
      const framedPath = served[0]?.path ?? "";
      // The frame names the core under its bundle; stripping the core value
      // leaves the bundle path a workflow resolves a catalog resource against.
      expect(framedPath.endsWith(fixture.corePath)).toBe(true);
      const bundlePath = framedPath.slice(0, framedPath.length - fixture.corePath.length);
      for (const catalogPath of fixture.catalogPaths) {
        expect(await env.files.readText(join(fixture.packageRoot, bundlePath, catalogPath)), catalogPath).toBe(
          fixture.catalogTexts[catalogPath],
        );
      }
    });
  });

  it("persists no context state between show invocations and projects each invocation from the tracked and shipped content present when it runs", async () => {
    const [firstCore, laterCore] = sampleGeneratedValue(
      fc.tuple(arbitraryMarkdownBody(), arbitraryMarkdownBody()).filter(([first, later]) => first !== later),
    );
    await withInMemoryRichContextEnv(async (env, paths) => {
      const fixture = await writeMethodologyTree(env, { coreText: firstCore });
      const options = {
        ...env.collaborators,
        targets: [paths.targetId],
        cwd: env.productDir,
        methodology: true,
        methodologyTreeRoot: fixture.treeRoot,
      };
      // The shipped tree stands under the product directory, so one listing
      // covers every location an invocation could leave state in.
      const before = await listFilePaths(env.files, env.productDir);
      const first = await contextShowEntries(options);
      expect(await listFilePaths(env.files, env.productDir)).toEqual(before);
      expect(first[0]).toMatchObject({ path: methodologyFoundationDocumentPath(fixture), content: firstCore });
      // A later invocation over changed shipped and tracked content projects
      // the content as it stands, so nothing the first run produced survives
      // into the second.
      const marker = sampleSpecTreeTestValue(SPEC_TREE_TEST_GENERATOR.sourceSlug());
      await env.files.writeText(join(fixture.treeDir, fixture.corePath), laterCore);
      await env.writeRaw(paths.targetSpecPath, `${paths.sourceText[paths.targetSpecPath]}\n${marker}\n`);
      const later = await contextShowEntries(options);
      expect(later[0]).toMatchObject({ path: methodologyFoundationDocumentPath(fixture), content: laterCore });
      expect(documentAt(first, paths.targetSpecPath)?.content).not.toContain(marker);
      expect(documentAt(later, paths.targetSpecPath)?.content).toContain(marker);
    });
  });
});
